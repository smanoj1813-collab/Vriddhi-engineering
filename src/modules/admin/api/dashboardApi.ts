// src/api/dashboardApi.ts
// Firestore API for dashboard data — ZERO composite indexes

import {
  collection, doc, getDocs, getDoc,
  query, where, limit, orderBy,
  getCountFromServer,
  type QueryConstraint,
} from 'firebase/firestore'
import { db } from '@/Firebase/config'
import { fetchAssessmentScores } from '@/shared/api/assessmentScores'
import { readAllPages } from '@/shared/utils/firestorePagination'

// Row reads used to stop at 500, which silently dropped every student after
// the 500th. The dashboard reads in pages now. The budget remains a console
// cost warning (not a fail-closed empty dashboard), because returning no rows
// for a large college is exactly the silent data loss this pass removed.
const MAX_READS = 5000
const DASHBOARD_PAGE_SIZE = 200
const DASHBOARD_MAX_PAGES = 25

function getCollegeId(): string {
  const id = localStorage.getItem('vriddhi_college_id')
  if (!id)
    throw new Error(
      'This sign-in carries no college to scope queries to. Sign out and back in so the ' +
        'token is refreshed; if it persists, an administrator must link this profile to a ' +
        'college (Access Control → Identity repair).'
    )
  return id
}

function collegeRef(path: string) {
  return collection(db, 'colleges', getCollegeId(), path)
}

function collegeDocRef(path: string) {
  return doc(db, 'colleges', getCollegeId(), path)
}

// ─── Types ──────────────────────────────────────────────

export interface Student {
  id: string
  name: string
  regNo: string
  course: 'BCom' | 'BA' | 'BSc'
  batch: string
  branch: string
  status: 'active' | 'inactive'
  createdAt: string
  mentor?: string
  division?: string
  email?: string
  phone?: string
  avatar?: string
  uid?: string
  /** Department tag used for HOD scoping (absent on legacy rows). */
  department?: string
}

export interface AttendanceRecord {
  id: string
  studentId: string
  studentName: string
  course: string
  batch: string
  date: string
  status: 'present' | 'absent' | 'late' | 'onDuty' | 'leave' | 'medicalLeave'
  markedBy: string
  markedById?: string
  subject?: string
  period?: string
}

export interface Assessment {
  id: string
  name: string
  course: string
  batch: string
  subject: string
  date: string
  totalMarks: number
  status: 'upcoming' | 'active' | 'completed'
  type?: string
  semester?: string
}

export interface AssessmentScore {
  id: string
  studentId: string
  assessmentId: string
  marksObtained: number
  percentage: number
  grade: string
  status: 'pass' | 'fail'
  subject?: string
}

export interface Activity {
  id: string
  action: string
  subject: string
  time: string
  timestamp: number
  icon?: string
  userId?: string
  userName?: string
}

export interface DashboardStats {
  totalStudents: number
  totalAssessments: number
  totalScores: number
  avgAttendance: number
  passRate: number
  activeAssessments: number
}

// ─── Read Budget Tracker ────────────────────────────────

let sessionReadCount = 0

function trackRead(count: number): boolean {
  sessionReadCount += count
  if (sessionReadCount > MAX_READS) {
    console.warn(`Read budget exceeded: ${sessionReadCount}/${MAX_READS}`)
    return false
  }
  return true
}

export function getReadCount(): number {
  return sessionReadCount
}

export function resetReadCount(): void {
  sessionReadCount = 0
}

// ─── Fetchers (NO orderBy + where combo) ──────────────

export async function fetchStudents(filters?: { course?: string; batch?: string }): Promise<Student[]> {
  const constraints: QueryConstraint[] = [where('collegeId', '==', getCollegeId()), where('status', '==', 'active')]

  if (filters?.course && filters.course !== 'all') {
    constraints.push(where('course', '==', filters.course))
  }
  if (filters?.batch && filters.batch !== 'all') {
    constraints.push(where('batch', '==', filters.batch))
  }

  // Cursor-paged: a college with 1,200 active students used to lose 700 of
  // them here, and every chart/count derived from this list was silently wrong.
  const result = await readAllPages<Student>({
    db,
    path: 'students',
    constraints,
    pageSize: DASHBOARD_PAGE_SIZE,
    maxPages: DASHBOARD_MAX_PAGES,
    map: (d) => ({ ...d.data(), id: d.id, name: String(d.data().name || ''), course: d.data().course || d.data().branch || d.data().department || 'Unassigned' }) as Student,
  })
  if (result.truncated) throw new Error('Dashboard data exceeds this view’s limit. Request a scoped report.')
  trackRead(result.rows.length)

  return result.rows.sort((a, b) => a.name.localeCompare(b.name))
}

export async function fetchAttendanceRecords(
  filters?: { course?: string; batch?: string },
  days: number = 7
): Promise<AttendanceRecord[]> {
  const cutoffDate = new Date()
  cutoffDate.setDate(cutoffDate.getDate() - days)
  const cutoffStr = cutoffDate.toISOString().split('T')[0]

  const result = await readAllPages<AttendanceRecord>({
    db,
    path: 'attendanceRecords',
    constraints: [where('collegeId', '==', getCollegeId()), where('date', '>=', cutoffStr), orderBy('date', 'desc')],
    pageSize: DASHBOARD_PAGE_SIZE,
    maxPages: DASHBOARD_MAX_PAGES,
    map: (d) => ({ ...d.data(), id: d.id, course: d.data().course || d.data().branch || d.data().department || 'Unassigned' }) as AttendanceRecord,
  })
  if (result.truncated) throw new Error('Dashboard data exceeds this view’s limit. Request a scoped report.')
  trackRead(result.rows.length)

  let records = result.rows

  if (filters?.course && filters.course !== 'all') {
    records = records.filter(r => r.course === filters.course)
  }
  if (filters?.batch && filters.batch !== 'all') {
    records = records.filter(r => r.batch === filters.batch)
  }

  return records.sort((a, b) => b.date.localeCompare(a.date))
}

export async function fetchAssessments(): Promise<Assessment[]> {
  const result = await readAllPages<Assessment>({
    db, path: 'scheduledTests', constraints: [where('collegeId', '==', getCollegeId())],
    pageSize: DASHBOARD_PAGE_SIZE, maxPages: DASHBOARD_MAX_PAGES,
    map: (d) => {
      const row = d.data()
      const date = row.startDateTime?.toDate?.().toISOString() || String(row.startDateTime || '')
      const end = row.endDateTime?.toDate?.().getTime() ?? Date.parse(row.endDateTime || '')
      return {
        id: d.id, name: row.title || row.paperTitle || '', subject: row.subject || '',
        course: row.program || row.branch || '', batch: row.batch || '', date,
        totalMarks: Number(row.totalMarks || 0), semester: String(row.semester || ''),
        status: row.status === 'completed' || end < Date.now() ? 'completed'
          : Date.parse(date) > Date.now() ? 'upcoming' : 'active',
        type: row.status,
      }
    },
  })
  if (result.truncated) throw new Error('Incomplete assessment list. Request a scoped report.')
  trackRead(result.rows.length)
  return result.rows.filter(row => ['published', 'ongoing', 'completed'].includes(row.type || ''))
    .sort((a, b) => b.date.localeCompare(a.date))
}

export async function fetchScores(): Promise<AssessmentScore[]> {
  const scores = await fetchAssessmentScores(getCollegeId())
  trackRead(scores.length)
  return scores
}

export async function fetchActivities(): Promise<Activity[]> {
  const snap = await getDocs(query(collegeRef('activities'), limit(20)))
  trackRead(snap.size)

  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }) as Activity)
    .sort((a, b) => b.timestamp - a.timestamp)
}

export async function fetchAggregatedStats(): Promise<DashboardStats | null> {
  try {
    const statsDoc = await getDoc(collegeDocRef('stats/aggregated'))
    if (statsDoc.exists()) {
      trackRead(1)
      return statsDoc.data() as DashboardStats
    }
  } catch (e) {
    console.warn('No aggregated stats found, falling back to computed')
  }
  return null
}

// ─── Aggregations (item 3.2) ────────────────────────────
//
// The headline numbers used to be derived from rows that were capped at
// MAX_READS (500). Two things were wrong with that: above 500 students the
// figure was silently short, and every dashboard load downloaded up to
// 4 × 500 documents to count them. `count()` answers the same question in one
// read. The row fetches stay — the page still renders lists, charts and
// per-student filters from them — but they no longer decide the totals.
//
// Return type is Partial<DashboardStats> on purpose: a missing aggregate must
// leave the caller's existing value alone rather than zero it.

export async function fetchDashboardCounts(): Promise<Partial<DashboardStats>> {
  try {
    const [students, assessments, scores] = await Promise.all([
      getCountFromServer(query(collection(db, 'students'), where('collegeId', '==', getCollegeId()), where('status', '==', 'active'))),
      getCountFromServer(query(collection(db, 'scheduledTests'), where('collegeId', '==', getCollegeId()), where('status', 'in', ['published', 'ongoing', 'completed']))),
      getCountFromServer(query(collection(db, 'studentAssessments'), where('collegeId', '==', getCollegeId()), where('status', '==', 'graded'))),
    ])
    trackRead(1)
    return {
      totalStudents: students.data().count,
      totalAssessments: assessments.data().count,
      totalScores: scores.data().count,
    }
  } catch (error) {
    // Aggregations are eventually consistent and can be unavailable; the
    // dashboard keeps the row-derived numbers in that case.
    console.warn('Aggregation unavailable, using row-derived counts', error)
    return {}
  }
}

// ─── Computed Helpers (Client-side only) ────────────────

export function getStudentCount(students: Student[], filters?: { course?: string; batch?: string }): number {
  let filtered = students.filter(s => s.status === 'active')
  if (filters?.course && filters.course !== 'all') {
    filtered = filtered.filter(s => s.course === filters.course)
  }
  if (filters?.batch && filters.batch !== 'all') {
    filtered = filtered.filter(s => s.batch === filters.batch)
  }
  return filtered.length
}

export function getAttendanceRate(records: AttendanceRecord[], filters?: { course?: string; batch?: string }): number {
  let filtered = records
  if (filters?.course && filters.course !== 'all') {
    filtered = filtered.filter(r => r.course === filters.course)
  }
  if (filters?.batch && filters.batch !== 'all') {
    filtered = filtered.filter(r => r.batch === filters.batch)
  }

  if (filtered.length === 0) return 0
  const present = filtered.filter(r => ['present', 'late', 'onDuty'].includes(r.status)).length
  return Math.round((present / filtered.length) * 1000) / 10
}

export function getWeeklyAttendanceByDay(records: AttendanceRecord[]): { day: string; present: number; absent: number; total: number }[] {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const dayMap: Record<string, string> = {}

  const today = new Date()
  for (let i = 0; i < 7; i++) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    const dayName = days[d.getDay() === 0 ? 6 : d.getDay() - 1]
    dayMap[d.toISOString().split('T')[0]] = dayName
  }

  return days.map(day => {
    const dayRecords = records.filter(r => dayMap[r.date] === day)
    const present = dayRecords.filter(r => ['present', 'late', 'onDuty'].includes(r.status)).length
    const absent = dayRecords.filter(r => !['present', 'late', 'onDuty'].includes(r.status)).length
    return { day, present, absent, total: present + absent }
  })
}

export function getBranchAttendanceTotals(records: AttendanceRecord[]): Record<string, { totalPresent: number; totalAbsent: number; totalStudents: number }> {
  const totals: Record<string, { totalPresent: number; totalAbsent: number; totalStudents: number }> = {}

  records.forEach(record => {
    if (!totals[record.course]) {
      totals[record.course] = { totalPresent: 0, totalAbsent: 0, totalStudents: 0 }
    }
    if (['present', 'late', 'onDuty'].includes(record.status)) {
      totals[record.course].totalPresent++
    } else {
      totals[record.course].totalAbsent++
    }
    totals[record.course].totalStudents++
  })

  return totals
}

export function getPerformanceTrend(scores: AssessmentScore[], assessments: Assessment[]): { month: string; avg: number }[] {
  const monthlyScores: Record<string, number[]> = {}

  scores.forEach(score => {
    const assessment = assessments.find(a => a.id === score.assessmentId)
    if (assessment) {
      const month = new Date(assessment.date).toLocaleString('en-US', { month: 'short' })
      if (!monthlyScores[month]) monthlyScores[month] = []
      monthlyScores[month].push(score.percentage)
    }
  })

  return Object.entries(monthlyScores).map(([month, scores]) => ({
    month,
    avg: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
  }))
}

export function getTopPerformers(
  students: Student[],
  scores: AssessmentScore[],
  assessments: Assessment[],
  limitCount: number = 5
) {
  const studentAvgs = students.map(student => {
    const studentScores = scores.filter(s => s.studentId === student.id)
    const avg = studentScores.length > 0
      ? Math.round(studentScores.reduce((a, b) => a + b.percentage, 0) / studentScores.length * 10) / 10
      : 0

    return {
      name: student.name,
      regNo: student.regNo,
      course: student.course,
      avg,
      assessmentsTaken: studentScores.length,
      totalAssessments: assessments.filter(a =>
        a.course === student.course && a.batch === student.batch
      ).length
    }
  })

  return studentAvgs
    .filter(s => s.assessmentsTaken >= 1)
    .sort((a, b) => b.avg - a.avg)
    .slice(0, limitCount)
    .map((s, i) => ({ ...s, rank: i + 1 }))
}

export function getActiveAssessmentsCount(assessments: Assessment[]): number {
  return assessments.filter(a => a.status === 'active' || a.status === 'upcoming').length
}

export function getPassRate(scores: AssessmentScore[]): number {
  if (scores.length === 0) return 0
  const passed = scores.filter(s => s.status === 'pass').length
  return Math.round((passed / scores.length) * 1000) / 10
}
