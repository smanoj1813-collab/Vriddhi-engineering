import { DATABASE_ID } from './config/firebase'
import { FieldPath, getFirestore } from 'firebase-admin/firestore'
import { isDeepStrictEqual } from 'node:util'
// functions/src/attendanceSummary.ts
//
// Item 3.1 of docs/HANDOFF_OPTIMISATION_2026-09-25.md.
//
// The problem: every student dashboard mount downloaded up to 500
// `attendanceRecords` (~600 reads) and added them up in the browser. That is
// ~85 % of a student's reads (≈₹28 K/yr at 5,000 students) AND it is silently
// wrong — a student with more than 500 records sees a percentage for a window,
// not for their history.
//
// The fix: one small document per student, maintained by a trigger:
//   attendanceSummaries/{studentId}
//     { collegeId, total, present, absent, late, leave, onDuty, medicalLeave,
//       bySubject, byMonth, recent[≤20], updatedAt, lastEventId, version }
//
// In-order creates are O(1). Edits, deletes, ambiguous ordering and ownership
// changes rebuild from a consistent source snapshot. A durable roster cursor
// makes missing summaries visible to the periodic verifier as well.

import { onDocumentWritten } from 'firebase-functions/v2/firestore'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { logger } from 'firebase-functions'
import * as admin from 'firebase-admin'

export const ATTENDANCE_RECORDS_COLLECTION = 'attendanceRecords'
export const ATTENDANCE_SUMMARIES_COLLECTION = 'attendanceSummaries'
/** The attendance page still renders the most recent rows; 20 covers the card. */
export const RECENT_RECORDS_LIMIT = 20
/** Students inspected per nightly reconcile tick. */
export const RECONCILE_BATCH = 200
/** Documents written per backfill batch. */
export const BACKFILL_WRITE_BATCH = 400

// ─── Types ──────────────────────────────────────────────────────────────────

export interface AttendanceCounts {
  total: number
  present: number
  absent: number
  late: number
  leave: number
  onDuty: number
  medicalLeave: number
  /** Any status we do not recognise still counts in `total` (see applyDelta). */
  other: number
}

export interface AttendanceMonthBucket {
  total: number
  present: number
  absent: number
}

export interface AttendanceRecentRow {
  id: string
  date: string
  subject: string
  subjectCode?: string
  status: string
  checkInTime?: string
  notes?: string
  markedAt?: string
}

export interface AttendanceSummaryDoc extends AttendanceCounts {
  collegeId: string | null
  studentId: string
  bySubject: Record<string, AttendanceCounts>
  byMonth: Record<string, AttendanceMonthBucket>
  recent: AttendanceRecentRow[]
  updatedAt: string
  /** Snapshot time of the last complete rebuild, and latest incremental create. */
  sourceReadMs?: number
  latestCreateMs?: number
  lastEventId?: string
  version: number
}

export interface AttendanceRowLike {
  id?: string
  collegeId?: unknown
  studentId?: unknown
  date?: unknown
  subject?: unknown
  subjectCode?: unknown
  status?: unknown
  checkInTime?: unknown
  timeIn?: unknown
  note?: unknown
  notes?: unknown
  markedAt?: unknown
}

const KNOWN_STATUSES = ['present', 'absent', 'late', 'leave', 'onDuty', 'medicalLeave'] as const
type KnownStatus = (typeof KNOWN_STATUSES)[number]

export function emptyCounts(): AttendanceCounts {
  return { total: 0, present: 0, absent: 0, late: 0, leave: 0, onDuty: 0, medicalLeave: 0, other: 0 }
}

/** Normalises a status string; unknown values are counted in `total` only. */
export function normaliseStatus(raw: unknown): KnownStatus | 'other' {
  const status = String(raw ?? '').trim()
  if ((KNOWN_STATUSES as readonly string[]).includes(status)) return status as KnownStatus
  // Legacy spellings seen in the wild.
  if (status === 'on-duty' || status === 'onduty') return 'onDuty'
  if (status === 'medical-leave' || status === 'medical') return 'medicalLeave'
  return 'other'
}

function monthKey(raw: unknown): string | null {
  const date = String(raw ?? '')
  return /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : null
}

function addCounts(target: AttendanceCounts, status: KnownStatus | 'other', sign: 1 | -1): void {
  target.total += sign
  target[status] += sign
}

function addBucket(target: AttendanceMonthBucket, status: KnownStatus | 'other', sign: 1 | -1): void {
  target.total += sign
  if (status === 'present' || status === 'onDuty' || status === 'late') target.present += sign
  if (status === 'absent') target.absent += sign
}

/**
 * Applies one record change to a summary. `before = null` means create,
 * `after = null` means delete — the same function handles all three cases so the
 * trigger has no special paths.
 */
export function applyAttendanceDelta(
  summary: AttendanceSummaryDoc,
  before: AttendanceRowLike | null,
  after: AttendanceRowLike | null,
  opts: { eventId?: string; now?: string } = {},
): AttendanceSummaryDoc {
  const next: AttendanceSummaryDoc = {
    ...summary,
    bySubject: Object.fromEntries(
      Object.entries(summary.bySubject || {}).map(([key, value]) => [key, { ...value }]),
    ),
    byMonth: Object.fromEntries(
      Object.entries(summary.byMonth || {}).map(([key, value]) => [key, { ...value }]),
    ),
    recent: [...(summary.recent || [])],
  }
  if (before && before.studentId) next.studentId = String(before.studentId)
  if (after && after.studentId) next.studentId = String(after.studentId)
  const collegeId = (after?.collegeId ?? before?.collegeId) as string | undefined
  if (collegeId) next.collegeId = String(collegeId)

  const undo = (row: AttendanceRowLike): void => {
    const status = normaliseStatus(row.status)
    addCounts(next, status, -1)
    const subject = String(row.subject ?? '')
    if (subject && Object.prototype.hasOwnProperty.call(next.bySubject, subject)) {
      addCounts(next.bySubject[subject], status, -1)
      if (next.bySubject[subject].total <= 0) delete next.bySubject[subject]
    }
    const month = monthKey(row.date)
    if (month && next.byMonth[month]) {
      addBucket(next.byMonth[month], status, -1)
      if (next.byMonth[month].total <= 0) delete next.byMonth[month]
    }
    const id = String(row.id ?? '')
    if (id) next.recent = next.recent.filter((entry) => entry.id !== id)
  }

  if (before) undo(before)

  if (after) {
    const status = normaliseStatus(after.status)
    addCounts(next, status, 1)
    const subject = String(after.subject ?? '')
    if (subject) {
      if (!Object.prototype.hasOwnProperty.call(next.bySubject, subject)) {
        Object.defineProperty(next.bySubject, subject, { value: emptyCounts(), enumerable: true, configurable: true })
      }
      addCounts(next.bySubject[subject], status, 1)
    }
    const month = monthKey(after.date)
    if (month) {
      next.byMonth[month] = next.byMonth[month] || { total: 0, present: 0, absent: 0 }
      addBucket(next.byMonth[month], status, 1)
    }
    if (after.id) {
      next.recent = [
        rowToRecent(after as Required<Pick<AttendanceRowLike, 'id'>>),
        ...next.recent.filter((entry) => entry.id !== String(after.id)),
      ]
        .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
        .slice(0, RECENT_RECORDS_LIMIT)
    }
  }

  next.updatedAt = opts.now ?? new Date().toISOString()
  next.version = Math.max(1, Math.floor((summary.version || 0) + 1))
  if (opts.eventId) next.lastEventId = opts.eventId
  return next
}

export function rowToRecent(row: AttendanceRowLike & { id: string }): AttendanceRecentRow {
  return {
    id: row.id,
    date: String(row.date ?? ''),
    subject: String(row.subject ?? ''),
    ...(row.subjectCode ? { subjectCode: String(row.subjectCode) } : {}),
    status: String(row.status ?? ''),
    ...(row.checkInTime ?? row.timeIn ? { checkInTime: String(row.checkInTime ?? row.timeIn) } : {}),
    ...(row.note ?? row.notes ? { notes: String(row.note ?? row.notes) } : {}),
    ...(row.markedAt ? { markedAt: String(row.markedAt) } : {}),
  }
}

/** Rebuilds a summary from raw rows — used by the backfill and the reconcile pass. */
export function summariseAttendanceRows(
  rows: Array<AttendanceRowLike & { id: string }>,
  opts: { collegeId?: string | null; studentId: string; now?: string },
): AttendanceSummaryDoc {
  const base: AttendanceSummaryDoc = {
    ...emptyCounts(),
    collegeId: opts.collegeId ?? null,
    studentId: opts.studentId,
    bySubject: {},
    byMonth: {},
    recent: [],
    updatedAt: opts.now ?? new Date().toISOString(),
    version: 1,
  }
  let summary = base
  for (const row of rows) {
    summary = applyAttendanceDelta(summary, null, row, { now: summary.updatedAt })
  }
  // One bump for the whole rebuild instead of one per row.
  summary = { ...summary, version: 1, updatedAt: opts.now ?? new Date().toISOString() }
  return summary
}

/**
 * The percentage the student app shows today: attended = present + onDuty +
 * late, over every recorded session. Kept identical to the client's existing
 * formula so switching the student to the summary cannot move their number for
 * the sessions inside the window (clause: "never compute the policy number
 * differently in two screens").
 */
export function attendancePercentage(
  counts: Pick<AttendanceCounts, 'present' | 'onDuty' | 'late' | 'total'>,
): number {
  if (!counts.total) return 0
  return Math.round(((counts.present + counts.onDuty + counts.late) / counts.total) * 100)
}

/** The count-only overload is for a cheap preliminary comparison, never
 * evidence of freshness. Reconciliation always compares a complete snapshot. */
export function summaryDrifted(current: Partial<AttendanceSummaryDoc>, live: AttendanceSummaryDoc | number): boolean {
  if (typeof live === 'number') return (current.total ?? 0) !== live
  return current.collegeId !== live.collegeId || current.studentId !== live.studentId
    || (Object.keys(emptyCounts()) as Array<keyof AttendanceCounts>).some((key) => current[key] !== live[key])
    || !isDeepStrictEqual(current.bySubject, live.bySubject)
    || !isDeepStrictEqual(current.byMonth, live.byMonth)
    || !isDeepStrictEqual(current.recent, live.recent)
}

// ─── Trigger ────────────────────────────────────────────────────────────────

function summaryRef(studentId: string) {
  return getFirestore(admin.app(), DATABASE_ID).collection(ATTENDANCE_SUMMARIES_COLLECTION).doc(studentId)
}

/** Read the roster and the raw rows under one transaction. A concurrent
 * record change either participates in the same snapshot or is delivered
 * after the watermark. Never adopt a tenant supplied by an attendance row. */
export async function rebuildSummaryForStudent(
  studentId: string,
  event?: { id: string; create?: AttendanceRowLike; createdMs?: number },
  expectedCollege?: string,
): Promise<{ total: number; rebuilt: boolean }> {
  const db = getFirestore(admin.app(), DATABASE_ID)
  const ref = summaryRef(studentId)
  return db.runTransaction(async (tx) => {
    const [profile, stored] = await Promise.all([tx.get(db.collection('students').doc(studentId)), tx.get(ref)])
    const collegeId = profile.data()?.collegeId
    if (!collegeId || (expectedCollege && collegeId !== expectedCollege)) return { total: 0, rebuilt: false }
    const current = stored.data() as AttendanceSummaryDoc | undefined
    if (event && current && current.collegeId === collegeId && current.studentId === studentId) {
      if (current.lastEventId === event.id) return { total: current.total, rebuilt: false }
      // Never subtract an event's "before" from a possibly newer snapshot.
      // Only a create strictly newer than both watermarks can be added safely.
      const created = event.createdMs
      if (event.create && event.create.collegeId === collegeId && created && current.sourceReadMs) {
        if (created < current.sourceReadMs) return { total: current.total, rebuilt: false }
        if (created > Math.max(current.sourceReadMs, current.latestCreateMs || 0)) {
          const next = applyAttendanceDelta(current, null, event.create, { eventId: event.id })
          tx.set(ref, { ...next, latestCreateMs: created })
          return { total: next.total, rebuilt: false }
        }
      }
    }

    // Order by ID, not date: undated legacy rows still count towards totals.
    const base = db.collection(ATTENDANCE_RECORDS_COLLECTION)
      .where('studentId', '==', studentId).where('collegeId', '==', collegeId)
      .orderBy(FieldPath.documentId()).limit(500)
    let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined
    let next = summariseAttendanceRows([], { collegeId, studentId })
    for (;;) {
      const page = await tx.get(cursor ? base.startAfter(cursor) : base)
      for (const doc of page.docs) {
        next = applyAttendanceDelta(next, null, { ...doc.data(), id: doc.id }, { now: next.updatedAt })
      }
      if (page.size < 500) break
      cursor = page.docs[page.size - 1]
    }
    // Compare the actual buckets and recent entries, not just a count. An
    // absent → present correction has no effect on the number of records.
    const changed = !current || summaryDrifted(current, next)
    tx.set(ref, {
      ...next,
      sourceReadMs: profile.readTime?.toMillis() ?? 0,
      version: (current?.version || 0) + (changed ? 1 : 0),
      ...(event ? { lastEventId: event.id } : {}),
    })
    return { total: next.total, rebuilt: changed }
  })
}

export const onAttendanceRecordWrite = onDocumentWritten(
  {
    database: DATABASE_ID,
    document: `${ATTENDANCE_RECORDS_COLLECTION}/{recordId}`,
    region: 'asia-south1', memory: '256MiB', timeoutSeconds: 120, retry: true,
  },
  async (event) => {
    const before = event.data?.before?.exists ? event.data.before.data() as AttendanceRowLike : undefined
    const after = event.data?.after?.exists ? event.data.after.data() as AttendanceRowLike : undefined
    const affected = new Set([before?.studentId, after?.studentId])
    for (const id of affected) {
      if (typeof id !== 'string' || !id || id.includes('/')) continue
      const create = !before && after ? { ...after, id: event.params.recordId } : undefined
      await rebuildSummaryForStudent(id, { id: event.id, create, createdMs: event.data?.after.updateTime?.toMillis() })
    }
  },
)

// A small pool avoids hundreds of simultaneous transactions during import.
async function reconcilePage(students: FirebaseFirestore.QueryDocumentSnapshot[]) {
  const results: Array<{ studentId: string; total: number; rebuilt: boolean }> = []
  for (let i = 0; i < students.length; i += 8) {
    results.push(...await Promise.all(students.slice(i, i + 8).map(async (student) => ({
      studentId: student.id,
      ...await rebuildSummaryForStudent(student.id, undefined, student.data().collegeId),
    }))))
  }
  return results
}

export const reconcileAttendanceSummaries = onSchedule(
  {
    region: 'asia-south1', schedule: 'every day 02:30', timeZone: 'Asia/Kolkata',
    memory: '512MiB', timeoutSeconds: 300, maxInstances: 1,
  },
  async () => {
    const db = getFirestore(admin.app(), DATABASE_ID)
    const progress = db.doc('_maintenance/attendanceReconcile')
    const cursor = (await progress.get()).data()?.afterId
    const query = db.collection('students').orderBy(FieldPath.documentId()).limit(RECONCILE_BATCH + 1)
    const page = await (cursor ? query.startAfter(cursor) : query).get()
    const students = page.docs.slice(0, RECONCILE_BATCH)
    const results = await reconcilePage(students)
    // Only advance after the page commits. A crash repeats an idempotent page.
    const afterId = page.size > RECONCILE_BATCH ? students[students.length - 1].id : null
    await progress.set({ afterId, checkedAt: admin.firestore.FieldValue.serverTimestamp() })
    logger.info('[AttendanceSummary] reconcile finished', {
      checked: results.length, repaired: results.filter((row) => row.rebuilt).length, complete: !afterId,
    })
  },
)

/** One explicit, resumable page per admin request; never silently truncate. */
export const backfillAttendanceSummaries = onCall(
  { region: 'asia-south1', memory: '512MiB', timeoutSeconds: 300, maxInstances: 1 },
  async (request) => {
    if (request.auth?.token?.role !== 'superadmin') {
      throw new HttpsError('permission-denied', 'This operation is restricted to the platform superadmin.')
    }
    const collegeId = String(request.data?.collegeId || '').trim()
    const cursor = String(request.data?.afterId || '')
    if (!collegeId || collegeId.includes('/') || cursor.includes('/')) {
      throw new HttpsError('invalid-argument', 'A valid college and cursor are required')
    }
    const db = getFirestore(admin.app(), DATABASE_ID)
    const query = db.collection('students').where('collegeId', '==', collegeId)
      .orderBy(FieldPath.documentId()).limit(BACKFILL_WRITE_BATCH + 1)
    const page = await (cursor ? query.startAfter(cursor) : query).get()
    const students = page.docs.slice(0, BACKFILL_WRITE_BATCH)
    const results = await reconcilePage(students)
    const nextCursor = page.size > BACKFILL_WRITE_BATCH ? students[students.length - 1].id : null
    return { success: true, collegeId, students: results.length, summaries: results, nextCursor, hasMore: !!nextCursor }
  },
)
