// src/modules/student/api/studentDataApi.ts
// ------------------------------------------------------------------
// Real Firestore data access for the student portal.
// Aligned to the collections actually written by faculty/admin:
//   - students
//   - attendanceRecords   (per-session per-student rows)
//   - studentAssessments  (student ↔ assessment link + result)
//   - assignments + submissions
//   - fees / payments
//   - weeklySchedules + classSessions
//   - notifications
// No mock / demo data lives here.
// ------------------------------------------------------------------
import {
  collection,
  query,
  where,
  getDocs,
  orderBy,
  limit,
  doc,
  getDoc,
  type QueryConstraint,
} from 'firebase/firestore';
import { readAllPages } from '@/shared/utils/firestorePagination';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/Firebase/config';
import { resolveStudentRecord } from '../services/studentRecordResolver';
import { scheduleMatchesStudentDocument } from '../utils/studentScheduleMatching';
import {
  attendanceFromSummary,
  usableSummary,
  type AttendanceSummaryDocLike,
  type AttendanceViewData,
} from '../utils/attendanceDigest';

export { attendanceFromSummary };
export type { AttendanceSummaryDocLike, AttendanceViewData };

// ─── Types returned to the UI (kept close to existing components) ──────

export interface StudentProfileData {
  id: string;
  name: string;
  email: string;
  phone?: string;
  avatar?: string;
  regNo: string;
  rollNumber?: string;
  branch: string;
  batch: string;
  semester: number;
  division: string;
  section: string;
  course?: string;
  mentor?: string;
  collegeId?: string;
  cgpa?: number;
  // Platform-access subscription (see shared/utils/accessWindow.ts)
  accessProductId?: string;
  accessProductName?: string;
  accessDurationMonths?: number;
  accessStart?: string;
  accessEnd?: string;
}

export interface StudentAttendanceRecord {
  id: string;
  date: string;
  subject: string;
  subjectCode?: string;
  status: 'present' | 'absent' | 'late' | 'leave' | 'onDuty' | 'medicalLeave' | string;
  checkInTime?: string;
  notes?: string;
  markedAt?: string;
}

export interface AttendanceSummaryData {
  percentage: number;
  requiredPercentage: number;
  totalClasses: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  monthlyBreakdown: { month: string; total: number; present: number; absent: number; percentage: number }[];
  records: StudentAttendanceRecord[];
}

export interface StudentAssignmentData {
  id: string;
  title: string;
  subject: string;
  subjectCode?: string;
  description?: string;
  dueDate: string;
  dueTime?: string;
  maxMarks?: number;
  status: 'pending' | 'submitted' | 'graded' | 'overdue' | 'late-submitted' | string;
  submissionType?: string;
  marksObtained?: number;
  feedback?: string;
  submittedAt?: string;
  createdAt?: string;
  /** Optional curriculum linkage (course → module badge). */
  courseId?: string;
  courseName?: string;
  moduleId?: string;
  moduleTitle?: string;
}

export interface StudentFeeData {
  totalFees: number;
  paidFees: number;
  pendingFees: number;
  totalPaid: number;
  totalBalance: number;
  totalOverdue: number;
}

export interface StudentClassSession {
  id: string;
  subject: string;
  subjectCode?: string;
  facultyName?: string;
  startTime: string;
  endTime?: string;
  room?: string;
  type?: string;
  date?: string;
  topic?: string;
  status?: string;
  division?: string;
  section?: string;
}

export interface StudentNotificationData {
  id: string;
  title: string;
  message: string;
  type: string;
  timestamp: string;
  /** ISO send time from the callable; `timestamp` mirrors it. */
  createdAt?: string;
  read: boolean;
  priority?: string;
  category?: string;
  sentByName?: string;
  pinned?: boolean;
  recipientCount?: number;
  /** Assignment linkage for the bell feed (badge + countdown). */
  deadline?: string | null;
  courseName?: string;
  moduleTitle?: string;
  assignmentId?: string;
}

export interface StudentGradeData {
  id: string;
  subject: string;
  code: string;
  credits?: number;
  internal?: number;
  external?: number;
  total?: number;
  grade: string;
  gradePoint?: number;
  semester: number;
}

// ─── Helpers ───────────────────────────────────────────────────────────

function toIso(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'object' && 'toDate' in value) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return String(value);
}

function monthKey(dateStr: string): string {
  // Expect YYYY-MM-DD or ISO
  const d = new Date(dateStr.length >= 10 ? dateStr.slice(0, 10) + 'T12:00:00' : dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

async function safeQuery<T>(
  q: FirebaseFirestoreQuery,
  mapper: (d: FirebaseFirestoreDoc) => T
): Promise<T[]> {
  try {
    const snap = await getDocs(q);
    return snap.docs.map(mapper);
  } catch (err) {
    // Callers must distinguish an empty result from an unavailable or denied
    // backend. Log once for diagnostics, then preserve the failure for the UI.
    console.error('[studentDataApi] query failed:', err);
    throw err;
  }
}

// Minimal local types so we don't need to import firebase types across the file
type FirebaseFirestoreQuery = ReturnType<typeof query>;
type FirebaseFirestoreDoc = Awaited<ReturnType<typeof getDocs>>['docs'][number];

// ─── Profile ───────────────────────────────────────────────────────────

export async function fetchProfile(studentId: string, email?: string): Promise<StudentProfileData | null> {
  if (!studentId) return null;

  const mapDoc = (id: string, raw: Record<string, any>): StudentProfileData => {
    const data = raw as Record<string, any>;
    const branch = data.branch || data.department || '';
    return {
      id,
      name: data.name || 'Student',
      email: data.email || email || '',
      phone: data.phone || data.mobile,
      avatar: data.avatar || data.profilePhotoUrl,
      regNo: data.regNo || data.registrationNumber || data.rollNumber || data.usn || '',
      rollNumber: data.rollNumber || data.regNo || data.usn,
      branch,
      batch: data.batch || data.academicYear || '',
      semester: Number(data.semester) || 0,
      division: data.division || data.section || '',
      section: data.section || data.division || '',
      course: data.course || data.department || branch,
      mentor: data.mentor || data.mentorName,
      collegeId: data.collegeId,
      cgpa: typeof data.cgpa === 'number' ? data.cgpa : undefined,
      accessProductId: data.accessProductId,
      accessProductName: data.accessProductName,
      accessDurationMonths:
        typeof data.accessDurationMonths === 'number' ? data.accessDurationMonths : undefined,
      accessStart: data.accessStart,
      accessEnd: data.accessEnd,
    };
  };

  // Owned document reads only — see student/services/studentRecordResolver.ts.
  // A `where('userId','==',uid)` query is denied for a student by the rules
  // (a list request has no `resource`, so ownership cannot be proven), which is
  // why the profile used to come back empty for correctly provisioned students.
  const { record, permissionDenied, errors } = await resolveStudentRecord(studentId, email);
  if (record) return mapDoc(record.id, record.data);
  if (permissionDenied) {
    // Surface it: an empty result here means "no records", and students were
    // being told they had no profile when the truth was a rules mismatch.
    throw new Error(
      'Your student record could not be read because Firestore security rules denied access. ' +
      'Deploy the current rules and sign out and back in. Details: ' + errors.join(' | ')
    );
  }

  return null;
}

// ─── Attendance (from attendanceRecords) ───────────────────────────────

/**
 * Item 3.1: `attendanceSummaries/{studentId}` holds the totals (maintained by the
 * attendanceSummary Cloud Functions). Reading ONE document replaces the up-to-500
 * row query — and the number it produces covers the student's whole history
 * instead of the most recent 500 records.
 *
 * The raw query below is kept as the fallback: while the collection is empty
 * (before the backfill, or if the trigger was ever disabled) the app behaves
 * exactly as it does today. Same return shape, same percentages.
 */
async function fetchAttendanceSummaryDoc(studentId: string): Promise<AttendanceSummaryDocLike | null> {
  try {
    const snap = await getDoc(doc(db, 'attendanceSummaries', studentId));
    if (!snap.exists()) return null;
    return snap.data() as AttendanceSummaryDocLike;
  } catch (error) {
    // Rules not deployed / offline: fall back to the raw query rather than
    // showing an error on the student's dashboard.
    console.warn('[attendance] summary unavailable, using raw records', error);
    return null;
  }
}

export async function fetchAttendance(
  studentId: string,
  collegeId: string
): Promise<AttendanceSummaryData> {
  const empty: AttendanceSummaryData = {
    percentage: 0,
    requiredPercentage: 75,
    totalClasses: 0,
    present: 0,
    absent: 0,
    late: 0,
    excused: 0,
    monthlyBreakdown: [],
    records: [],
  };
  if (!studentId || !collegeId) return empty;

  const result = await readAllPages<StudentAttendanceRecord>({
    db,
    path: 'attendanceRecords',
    constraints: [
      where('collegeId', '==', collegeId),
      where('studentId', '==', studentId),
      orderBy('date', 'desc'),
    ],
    pageSize: 500,
    maxPages: 25,
    map: (d) => {
      const data = d.data() as Record<string, any>;
      return {
        id: d.id,
        date: data.date || '',
        subject: data.subject || '',
        subjectCode: data.subjectCode || '',
        status: data.status || '',
        checkInTime: data.checkInTime || data.timeIn,
        notes: data.note || data.notes || '',
        markedAt: toIso(data.markedAt),
      };
    },
  });
  if (result.truncated) throw new Error('Attendance history is incomplete. Request a verified summary from your college.');
  const records = result.rows;

  const present = records.filter((r) => r.status === 'present' || r.status === 'onDuty').length;
  const absent = records.filter((r) => r.status === 'absent').length;
  const late = records.filter((r) => r.status === 'late').length;
  const excused = records.filter((r) => r.status === 'leave' || r.status === 'medicalLeave').length;
  const total = records.length;

  // Monthly breakdown
  const monthMap = new Map<string, { total: number; present: number; absent: number }>();
  records.forEach((r) => {
    const key = monthKey(r.date);
    if (!key) return;
    const entry = monthMap.get(key) || { total: 0, present: 0, absent: 0 };
    entry.total += 1;
    if (r.status === 'present' || r.status === 'onDuty' || r.status === 'late') entry.present += 1;
    if (r.status === 'absent') entry.absent += 1;
    monthMap.set(key, entry);
  });
  const monthlyBreakdown = Array.from(monthMap.entries())
    .map(([month, v]) => ({
      month,
      total: v.total,
      present: v.present,
      absent: v.absent,
      percentage: v.total ? Math.round((v.present / v.total) * 100) : 0,
    }))
    .reverse();

  return {
    // Late attendance counts as attended consistently with the monthly view;
    // it remains a separate count for the status breakdown.
    percentage: total ? Math.round(((present + late) / total) * 100) : 0,
    requiredPercentage: 75,
    totalClasses: total,
    present,
    absent,
    late,
    excused,
    monthlyBreakdown,
    records,
  };
}

/**
 * Dashboard-facing read (item 3.1): the summary document when it exists, the raw
 * window otherwise. Kept as its own export so `fetchAttendance` — which the
 * AttendancePage uses to show individual records — is unchanged.
 *
 * Trade-off, deliberate and documented: `records` holds the most recent 20
 * entries here (the card needs a handful), not the full history. Anything that
 * lists records must keep using `fetchAttendance`.
 */
export async function fetchAttendanceDigest(
  studentId: string,
  collegeId: string,
): Promise<AttendanceSummaryData> {
  if (!studentId || !collegeId) {
    return {
      percentage: 0,
      requiredPercentage: 75,
      totalClasses: 0,
      present: 0,
      absent: 0,
      late: 0,
      excused: 0,
      monthlyBreakdown: [],
      records: [],
    };
  }
  const summary = await fetchAttendanceSummaryDoc(studentId);
  if (summary && usableSummary(summary, collegeId, studentId)) return attendanceFromSummary(summary);
  // Fallback: same numbers as today, computed from the raw window.
  return fetchAttendance(studentId, collegeId);
}

// ─── Assessments / Tests (studentAssessments) ──────────────────────────

export interface StudentTestCardData {
  id: string;
  assessmentId: string;
  /** scheduledTests doc id (Phase 2 authoritative link) */
  testId: string;
  title: string;
  subject: string;
  totalMarks: number;
  duration: number;
  startDateTime: string;
  endDateTime: string;
  status: 'upcoming' | 'available' | 'ongoing' | 'completed' | 'missed' | 'graded';
  studentStatus: string;
  canStart: boolean;
  canResume: boolean;
  marksObtained?: number;
  percentage?: number;
  grade?: string;
  timeSpent?: number;
  submittedAt?: string;
  totalQuestions?: number;
  needsManualGrading?: boolean;
  resultReleased?: boolean;
}

export async function fetchStudentTests(
  collegeId: string | undefined,
  studentId: string
): Promise<StudentTestCardData[]> {
  if (!collegeId || !studentId) return [];
  // Eligibility, target matching, attempt state and result visibility are
  // enforced by the callable. Client-supplied tenant/student IDs are never
  // used to select another student's records.
  const getMyStudentTests = httpsCallable<
    Record<string, never>,
    { tests: StudentTestCardData[] }
  >(functions, 'getMyStudentTests');
  const result = await getMyStudentTests({});
  return result.data.tests;
}

// ─── Assignments ───────────────────────────────────────────────────────

export async function fetchAssignments(studentId: string): Promise<StudentAssignmentData[]> {
  if (!studentId) return [];
  // The callable resolves the authenticated student's canonical domain ID and
  // filters cohort/specific targeting server-side. The browser cannot request
  // assignments for another student.
  const getMyAssignments = httpsCallable<
    Record<string, never>,
    { assignments: StudentAssignmentData[] }
  >(functions, 'getMyAssignments');
  const result = await getMyAssignments({});
  return result.data.assignments;
}

// ─── Fees ──────────────────────────────────────────────────────────────

export async function fetchFees(studentId: string, collegeId?: string): Promise<StudentFeeData> {
  const empty = {
    totalFees: 0, paidFees: 0, pendingFees: 0,
    totalPaid: 0, totalBalance: 0, totalOverdue: 0,
  };
  if (!studentId) return empty;

  // The canonical ledger is tenant-scoped under colleges/{collegeId}. Keep the
  // legacy top-level read below only for old deployments that have not migrated
  // their fee data yet; new invoices created by Fee Management are visible here.
  // A student's complete ledger must be read for accurate totals; the old
  // 50-row cap silently understated fees for students with many entries.
  const ledgerRows = collegeId
    ? await readAllPages<Record<string, any>>({
        db,
        path: `colleges/${collegeId}/feePayments`,
        constraints: [where('studentId', '==', studentId)],
        pageSize: 200,
        maxPages: 25,
        map: (d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }),
      }).then((result) => result.rows).catch(() => [])
    : [];
  const feeRows = ledgerRows.length > 0 ? ledgerRows : await readAllPages<Record<string, any>>({
    db,
    path: 'feeStructures',
    constraints: [where('studentId', '==', studentId)],
    pageSize: 200,
    maxPages: 25,
    map: (d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }),
  }).then((result) => result.rows).catch(() => []);

  if (feeRows.length > 0) {
    const totalFees = feeRows.reduce((sum, f) => sum + (Number(f.totalAmount) || Number(f.amount) || 0), 0);
    const paidFees = feeRows.reduce((sum, f) => sum + (Number(f.paidAmount) || 0), 0);
    const pendingFees = Math.max(0, totalFees - paidFees);
    const overdue = feeRows
      .filter((f) => f.status === 'overdue' || (f.dueDate && new Date(f.dueDate).getTime() < Date.now() && (Number(f.paidAmount) || 0) < (Number(f.totalAmount) || Number(f.amount) || 0)))
      .reduce((sum, f) => sum + Math.max(0, (Number(f.totalAmount) || Number(f.amount) || 0) - (Number(f.paidAmount) || 0)), 0);
    return {
      totalFees,
      paidFees,
      pendingFees,
      totalPaid: paidFees,
      totalBalance: pendingFees,
      totalOverdue: overdue,
    };
  }

  // Fallback: single fees/{studentId} document
  const feeDoc = await getDoc(doc(db, 'fees', studentId)).catch(() => null);
  if (feeDoc && feeDoc.exists()) {
    const data = feeDoc.data() as Record<string, any>;
    const totalFees = Number(data.totalFees) || 0;
    const paidFees = Number(data.paidFees) || 0;
    const pendingFees = Number(data.pendingFees) ?? totalFees - paidFees;
    return {
      totalFees,
      paidFees,
      pendingFees,
      totalPaid: paidFees,
      totalBalance: Number(data.totalBalance) ?? pendingFees,
      totalOverdue: Number(data.totalOverdue) || 0,
    };
  }

  return empty;
}

// ─── Today's Schedule (weeklySchedules + classSessions) ────────────────

export async function fetchTodaySchedule(
  student: {
    collegeId: string;
    branch: string;
    batch: string;
    semester: number;
    division: string;
    section: string;
  },
  dateStr: string
): Promise<StudentClassSession[]> {
  if (!student.collegeId || !student.branch || !student.batch) return [];

  const dayOfWeek = new Date(`${dateStr}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();

  // Tenant scope is mandatory; the shared matcher applies normalised branch,
  // batch, semester and merged division/section rules client-side. The read
  // itself is cursor-paged so a large college cannot silently lose a cohort
  // past the old 1,000-row ceiling. Branch is a safe server-side narrowing:
  // the canonical matcher still makes the final decision.
  const weeklyConstraints: QueryConstraint[] = [where('collegeId', '==', student.collegeId)];
  if (student.branch) weeklyConstraints.push(where('branch', '==', student.branch));
  const weeklyResult = await readAllPages<any>({
    db,
    path: 'weeklySchedules',
    constraints: weeklyConstraints,
    pageSize: 200,
    maxPages: 25,
    map: (d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }),
  });
  const weekly = weeklyResult.rows;

  const matchesCohort = (row: Record<string, unknown>) =>
    scheduleMatchesStudentDocument(row, student, student);

  const recurring: StudentClassSession[] = weekly
    .filter((row) => matchesCohort(row) && String(row.dayOfWeek || '').toLowerCase() === dayOfWeek)
    .map((row) => ({
      id: row.id,
      subject: row.subject || '',
      subjectCode: row.subjectCode,
      facultyName: row.facultyName,
      startTime: row.startTime || '',
      endTime: row.endTime,
      room: row.room,
      type: row.type,
      date: dateStr,
      topic: row.topic,
      status: row.status || 'scheduled',
      division: String(row.division ?? ''),
      section: String(row.section ?? ''),
    }));

  // Daily overrides
  const dailyResult = await readAllPages<any>({
    db,
    path: 'classSessions',
    constraints: [
      where('collegeId', '==', student.collegeId),
      where('date', '==', dateStr),
    ],
    pageSize: 200,
    maxPages: 25,
    map: (d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }),
  });
  const daily = dailyResult.rows;
  const matchedDaily = daily.filter((row) => matchesCohort(row));
  const legacySlotKey = (row: any) =>
    `${row.subjectCode || row.subject || ''}|${row.startTime || ''}`;
  // Cancelled rows are KEPT (status: 'cancelled') rather than dropped: the
  // recurring slot below is suppressed for any daily row, so dropping the
  // cancellation made the class silently vanish from the student's day
  // instead of telling them it was called off.
  const overrides = matchedDaily
    .map((row) => ({
      id: row.id,
      subject: row.subject || '',
      subjectCode: row.subjectCode,
      facultyName: row.facultyName,
      startTime: row.startTime || '',
      endTime: row.endTime,
      room: row.room,
      type: row.type,
      date: row.date,
      // Class sessions record the ACTUAL topics under `topicsCovered`
      // (title strings written by completeClassSession); `topicsPlanned` is the
      // older planner field and `topic` the pre-curriculum free-text one. The
      // admin readers already fall back in this order (scheduleApi.ts) — the
      // student timetable was skipping straight past the covered list, so the
      // curriculum topics never reached the portal.
      topic:
        (row.topicsCovered?.length ? row.topicsCovered : row.topicsPlanned || [])
          .map((t: unknown) => (typeof t === 'string' ? t : ((t as { title?: string })?.title ?? '')))
          .filter(Boolean)
          .join(', ') || row.topic,
      status: row.status || 'scheduled',
      division: String(row.division ?? ''),
      section: String(row.section ?? ''),
    }));

  // Daily rows supersede the recurring slot even when the daily row is a
  // cancellation. A linked weeklyScheduleId is preferred; legacy rows fall
  // back to subject/start-time matching.
  const linkedScheduleIds = new Set(
    matchedDaily.map((row) => String(row.weeklyScheduleId || '')).filter(Boolean)
  );
  const legacyOverrideKeys = new Set(
    matchedDaily.filter((row) => !row.weeklyScheduleId).map(legacySlotKey)
  );
  return [
    ...overrides,
    ...recurring.filter((row) =>
      !linkedScheduleIds.has(row.id) && !legacyOverrideKeys.has(legacySlotKey(row))
    ),
  ].sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));
}

// ─── Notifications ─────────────────────────────────────────────────────

/**
 * Announcements addressed to the signed-in student.
 *
 * This used to query `notifications where studentId == <me>`, but the faculty
 * composer never wrote a `studentId` — it wrote `target`/`batchFilter` for a
 * cohort — so this feed was permanently empty and the sidebar badge never
 * moved off zero. Targeting is a decision about who a message reaches, so the
 * `getMyNotifications` callable now makes it against the student's real
 * batch/branch profile and returns per-recipient read state with it.
 */
export async function fetchNotifications(_studentId: string): Promise<StudentNotificationData[]> {
  const getMyNotifications = httpsCallable<
    Record<string, never>,
    { notifications: StudentNotificationData[]; unreadCount: number }
  >(functions, 'getMyNotifications');
  const result = await getMyNotifications({});
  return result.data.notifications.map((n) => ({
    id: n.id,
    title: n.title || '',
    message: n.message || '',
    type: n.type || 'info',
    timestamp: n.createdAt || n.timestamp || '',
    read: Boolean(n.read),
    priority: n.priority,
    category: n.category || undefined,
    deadline: n.deadline || undefined,
    courseName: n.courseName || undefined,
    moduleTitle: n.moduleTitle || undefined,
    assignmentId: n.assignmentId || undefined,
  }));
}

// ─── Official grades ──────────────────────────────────────────────────

export async function fetchGrades(collegeId: string | undefined, studentId: string): Promise<StudentGradeData[]> {
  if (!collegeId || !studentId) return [];

  // Official transcript rows are separate from test attempts. The portal must
  // never invent credits, internal/external splits, grades, or grade points
  // from assessment percentages.
  const result = await readAllPages<StudentGradeData>({
    db,
    path: 'gradeRecords',
    constraints: [
      where('collegeId', '==', collegeId),
      where('studentId', '==', studentId),
      where('status', '==', 'published'),
      orderBy('semester', 'desc'),
    ],
    pageSize: 200,
    maxPages: 25,
    map: (d) => {
      const grade = d.data() as Record<string, any>;
      return {
        id: d.id,
        subject: String(grade.subject || grade.courseName || ''),
        code: String(grade.code || grade.courseCode || ''),
        credits: typeof grade.credits === 'number' ? grade.credits : undefined,
        internal: typeof grade.internal === 'number' ? grade.internal : undefined,
        external: typeof grade.external === 'number' ? grade.external : undefined,
        total: typeof grade.total === 'number' ? grade.total : undefined,
        grade: String(grade.grade || ''),
        gradePoint: typeof grade.gradePoint === 'number' ? grade.gradePoint : undefined,
        semester: Number(grade.semester) || 0,
      };
    },
  });
  if (result.truncated) throw new Error('Incomplete transcript. Contact your registrar for a complete record.');
  return result.rows;
}

// ─── Notifications: mark read ─────────────────────────────────────────
//
// Read state is per recipient. These used to set `read: true` on the shared
// announcement document, so one student clearing their badge cleared it for
// every other student in the college. The callables write a marker under
// `notifications/{id}/reads/{uid}` and keep `readCount` accurate.

export async function markNotificationRead(notificationId: string): Promise<void> {
  if (!notificationId) return;
  try {
    const markMyNotificationRead = httpsCallable<{ announcementId: string }, { read: boolean }>(
      functions,
      'markMyNotificationRead'
    );
    await markMyNotificationRead({ announcementId: notificationId });
  } catch (err) {
    console.error('[markNotificationRead] failed:', err);
  }
}

export async function markAllNotificationsRead(_studentId: string): Promise<number> {
  try {
    const markAllMyNotificationsRead = httpsCallable<Record<string, never>, { marked: number }>(
      functions,
      'markAllMyNotificationsRead'
    );
    const result = await markAllMyNotificationsRead({});
    return Number(result.data.marked) || 0;
  } catch (err) {
    console.error('[markAllNotificationsRead] failed:', err);
    return 0;
  }
}
