// functions/src/learnerAnalytics.ts
//
// Pure aggregation for the consolidated Prep & Practice learner-analytics
// endpoint (GET /prep/learner-progress).
//
// The endpoint closes three loops in one view:
//   - prep progress (prep_progress/{uid}: topics visited/completed/quizzes)
//   - assessment results (studentAssessments: graded/completed attempts)
//   - assignment completion (assignments × submissions)
//
// Everything here is Firestore-free and unit-testable. The route in
// routes/prep.ts loads the raw documents and calls these functions; nothing
// in this file performs a read.

import {
  emptyUsageTotals,
  averageQuizScore,
  type UsageTotals,
} from './prepUsage'

// ─── Input shapes ───────────────────────────────────────────────────────────

export interface LearnerRosterStudent {
  id: string
  uid: string
  name: string
  branch: string
  batch: string
  division: string
  semester: number
}

export interface LearnerAssessmentRow {
  studentId: string
  testId: string
  status: string // graded | completed | submitted | missed | upcoming | available
  percentage: number | null
}

export interface LearnerSubmission {
  id: string
  assignmentId: string
  studentId: string
  status: string // pending | submitted | late | missing | graded
  submittedAt: number | null
}

export interface AssignmentTarget {
  id: string
  targetType: 'cohort' | 'specific'
  cohort: { branch: string; batch: string; division: string; semester: number }
  studentIds: string[]
}

// ─── Output shapes ──────────────────────────────────────────────────────────

export interface RowPrep {
  topicsVisited: number
  topicsCompleted: number
  quizzesAttempted: number
  quizScoreSum: number
  quizScoreCount: number
  lastVisitedAt: string | null
  /** null → the learner's prep doc was not read (cap/no linked account). */
  read: boolean
}

export interface RowAssessments {
  testsAttempted: number
  graded: number
  /** Sum of percentage across graded rows; divide by graded for the mean. */
  pctSum: number
}

export interface RowAssignments {
  expected: number
  submitted: number
  late: number
  graded: number
}

export interface LearnerProgressRow {
  uid: string
  name: string
  branch: string
  batch: string
  prep: RowPrep
  assessments: RowAssessments
  assignments: RowAssignments
}

export interface LearnerAnalyticsTotals {
  learners: number
  activeLearners: number
  topicsVisited: number
  topicsCompleted: number
  topicsCompletionPct: number | null
  quizzesAttempted: number
  avgQuizScore: number | null
  testsAttempted: number
  gradedTests: number
  avgTestPercentage: number | null
  assignmentsExpected: number
  assignmentsSubmitted: number
  assignmentsLate: number
  assignmentsGraded: number
  assignmentCompletionPct: number | null
  lastVisitedAt: string | null
}

export interface LearnerGroupRow {
  label: string
  learners: number
  activeLearners: number
  topicsVisited: number
  topicsCompleted: number
  quizzesAttempted: number
  avgQuizScore: number | null
  testsAttempted: number
  gradedTests: number
  avgTestPercentage: number | null
  assignmentsExpected: number
  assignmentsSubmitted: number
  assignmentCompletionPct: number | null
}

// ─── Pure helpers ───────────────────────────────────────────────────────────

export function round2(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null
  return Math.round(value * 100) / 100
}

export function pct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null
  return Math.round((numerator / denominator) * 1000) / 10
}

/** 'graded'/'completed'/'submitted' are real submitted attempts. */
function attemptStatus(status: string): boolean {
  return ['graded', 'completed', 'submitted'].includes(status)
}

/**
 * One (studentId, assignmentId) pair can carry several submissions (re-submit,
 * late). Keep exactly the best status once: graded > submitted > late.
 */
const STATUS_PRECEDENCE: Record<string, number> = {
  graded: 3,
  submitted: 2,
  late: 1,
}

export interface PairStatus {
  submitted: boolean
  late: boolean
  graded: boolean
}

export function collapseSubmissions(submissions: LearnerSubmission[]): Map<string, PairStatus> {
  const best = new Map<string, PairStatus>()
  const bestRank = new Map<string, number>()
  for (const submission of submissions) {
    const rank = STATUS_PRECEDENCE[submission.status] ?? 0
    if (rank === 0) continue
    const key = `${submission.studentId}|${submission.assignmentId}`
    if ((bestRank.get(key) ?? 0) >= rank) continue
    best.set(key, {
      submitted: true,
      late: rank === 1,
      graded: rank === 3,
    })
    bestRank.set(key, rank)
  }
  return best
}

/** Mirrors analyticsAssignmentTargetsStudent in assignmentAnalytics.ts. */
export function assignmentTargetsStudent(
  assignment: AssignmentTarget,
  student: { id: string; branch: string; batch: string; division: string; semester: number },
): boolean {
  if (assignment.targetType === 'specific') {
    return assignment.studentIds.includes(student.id)
  }
  const cohort = assignment.cohort
  if (!cohort.branch && !cohort.batch && !cohort.division && !cohort.semester) return false
  const fold = (value: unknown) => String(value ?? '').trim().toLowerCase()
  if (cohort.branch && fold(cohort.branch) !== fold(student.branch)) return false
  if (cohort.batch && fold(cohort.batch) !== fold(student.batch)) return false
  if (cohort.division && fold(cohort.division) !== fold(student.division)) return false
  if (cohort.semester && student.semester && cohort.semester !== student.semester) return false
  return true
}

/**
 * Per-student expected/submitted/late/graded assignment counts.
 * `expected` = assignments whose audience includes the student; `submitted`/
 * `late`/`graded` = best-status submission per (student, assignment) pair.
 */
export function assignmentTotalsByStudent(
  students: Array<{ id: string; branch: string; batch: string; division: string; semester: number }>,
  assignments: AssignmentTarget[],
  submissions: LearnerSubmission[],
): Map<string, RowAssignments> {
  const expected = new Map<string, number>()
  for (const assignment of assignments) {
    if (assignment.targetType === 'specific') {
      for (const id of assignment.studentIds) {
        expected.set(id, (expected.get(id) ?? 0) + 1)
      }
      continue
    }
    for (const student of students) {
      if (assignmentTargetsStudent(assignment, student)) {
        expected.set(student.id, (expected.get(student.id) ?? 0) + 1)
      }
    }
  }
  const best = collapseSubmissions(submissions)
  const byStudent = new Map<string, RowAssignments>()
  for (const [key, status] of best) {
    const [studentId] = key.split('|')
    const current = byStudent.get(studentId) ?? { expected: 0, submitted: 0, late: 0, graded: 0 }
    current.submitted += 1
    if (status.late) current.late += 1
    if (status.graded) current.graded += 1
    byStudent.set(studentId, current)
  }
  for (const [studentId, count] of expected) {
    const current = byStudent.get(studentId) ?? { expected: 0, submitted: 0, late: 0, graded: 0 }
    current.expected = count
    byStudent.set(studentId, current)
  }
  return byStudent
}

/** Keyed by studentId → { testsAttempted, graded, pctSum }. */
export function assessmentTotalsByStudent(
  rows: LearnerAssessmentRow[],
): Map<string, RowAssessments> {
  const tests = new Map<string, Set<string>>()
  const graded = new Map<string, number>()
  const pctSum = new Map<string, number>()
  for (const row of rows) {
    if (!attemptStatus(row.status)) continue
    const set = tests.get(row.studentId) ?? new Set<string>()
    set.add(row.testId)
    tests.set(row.studentId, set)
    if (row.status === 'graded') {
      graded.set(row.studentId, (graded.get(row.studentId) ?? 0) + 1)
      if (typeof row.percentage === 'number' && Number.isFinite(row.percentage)) {
        pctSum.set(row.studentId, (pctSum.get(row.studentId) ?? 0) + row.percentage)
      }
    }
  }
  const out = new Map<string, RowAssessments>()
  for (const [studentId, set] of tests) {
    const gradedCount = graded.get(studentId) ?? 0
    out.set(studentId, {
      testsAttempted: set.size,
      graded: gradedCount,
      pctSum: pctSum.get(studentId) ?? 0,
    })
  }
  return out
}

/** One per-student row, built from its prep doc + assessment rows + assignments. */
export function buildStudentRow(
  student: LearnerRosterStudent,
  prep: UsageTotals | null,
  assessments: RowAssessments | undefined,
  assignmentTotals: RowAssignments | undefined,
): LearnerProgressRow {
  const prepTotals = prep ?? emptyUsageTotals()
  return {
    uid: student.uid,
    name: student.name,
    branch: student.branch,
    batch: student.batch,
    prep: {
      topicsVisited: prepTotals.topicsVisited,
      topicsCompleted: prepTotals.topicsCompleted,
      quizzesAttempted: prepTotals.quizzesAttempted,
      quizScoreSum: prepTotals.quizScoreSum,
      quizScoreCount: prepTotals.quizScoreCount,
      lastVisitedAt: prepTotals.lastVisitedAt,
      read: prep !== null,
    },
    assessments: assessments ?? { testsAttempted: 0, graded: 0, pctSum: 0 },
    assignments: assignmentTotals ?? { expected: 0, submitted: 0, late: 0, graded: 0 },
  }
}

// ─── Aggregation ────────────────────────────────────────────────────────────

/** Per-row derived display values (kept thin; formulas live here so the UI stays dumb). */
export function rowDisplay(row: LearnerProgressRow) {
  return {
    avgQuiz: averageQuizScore({ quizScoreSum: row.prep.quizScoreSum, quizScoreCount: row.prep.quizScoreCount }),
    avgTestPct: row.assessments.graded > 0 ? Math.round((row.assessments.pctSum / row.assessments.graded) * 100) / 100 : null,
    assignmentCompletionPct: pct(row.assignments.submitted, row.assignments.expected),
    isActive:
      row.prep.topicsVisited > 0 ||
      row.assessments.testsAttempted > 0 ||
      row.assignments.submitted > 0,
  }
}

/** Collapse several rows into hierarchical totals. */
export function mergeRowsTotals(rows: LearnerProgressRow[]): LearnerAnalyticsTotals {
  const out: LearnerAnalyticsTotals = {
    learners: rows.length,
    activeLearners: 0,
    topicsVisited: 0,
    topicsCompleted: 0,
    topicsCompletionPct: null,
    quizzesAttempted: 0,
    avgQuizScore: null,
    testsAttempted: 0,
    gradedTests: 0,
    avgTestPercentage: null,
    assignmentsExpected: 0,
    assignmentsSubmitted: 0,
    assignmentsLate: 0,
    assignmentsGraded: 0,
    assignmentCompletionPct: null,
    lastVisitedAt: null,
  }
  let quizScoreSum = 0
  let quizScoreCount = 0
  let pctSum = 0
  let lastVisitedAt: string | null = null
  for (const row of rows) {
    out.topicsVisited += row.prep.topicsVisited
    out.topicsCompleted += row.prep.topicsCompleted
    out.quizzesAttempted += row.prep.quizzesAttempted
    quizScoreSum += row.prep.quizScoreSum
    quizScoreCount += row.prep.quizScoreCount
    out.testsAttempted += row.assessments.testsAttempted
    out.gradedTests += row.assessments.graded
    pctSum += row.assessments.pctSum
    out.assignmentsExpected += row.assignments.expected
    out.assignmentsSubmitted += row.assignments.submitted
    out.assignmentsLate += row.assignments.late
    out.assignmentsGraded += row.assignments.graded
    if (rowDisplay(row).isActive) out.activeLearners += 1
    if (row.prep.lastVisitedAt && (!lastVisitedAt || row.prep.lastVisitedAt > lastVisitedAt)) {
      lastVisitedAt = row.prep.lastVisitedAt
    }
  }
  out.avgQuizScore =
    quizScoreCount > 0 ? Math.round((quizScoreSum / quizScoreCount) * 100) / 100 : null
  out.avgTestPercentage = out.gradedTests > 0 ? Math.round((pctSum / out.gradedTests) * 100) / 100 : null
  out.topicsCompletionPct = pct(out.topicsCompleted, out.topicsVisited)
  out.assignmentCompletionPct = pct(out.assignmentsSubmitted, out.assignmentsExpected)
  out.lastVisitedAt = lastVisitedAt
  return out
}

/** Group rows by label (branch/batch), sorted by learners desc. */
export function groupRowsByLabel(rows: LearnerProgressRow[], keyFn: (row: LearnerProgressRow) => string): LearnerGroupRow[] {
  const buckets = new Map<string, LearnerProgressRow[]>()
  for (const row of rows) {
    const key = keyFn(row).trim() || '(not set)'
    const list = buckets.get(key) ?? []
    list.push(row)
    buckets.set(key, list)
  }
  const out: LearnerGroupRow[] = []
  for (const [label, list] of buckets) {
    const totals = mergeRowsTotals(list)
    out.push({
      label,
      learners: totals.learners,
      activeLearners: totals.activeLearners,
      topicsVisited: totals.topicsVisited,
      topicsCompleted: totals.topicsCompleted,
      quizzesAttempted: totals.quizzesAttempted,
      avgQuizScore: totals.avgQuizScore,
      testsAttempted: totals.testsAttempted,
      gradedTests: totals.gradedTests,
      avgTestPercentage: totals.avgTestPercentage,
      assignmentsExpected: totals.assignmentsExpected,
      assignmentsSubmitted: totals.assignmentsSubmitted,
      assignmentCompletionPct: totals.assignmentCompletionPct,
    })
  }
  return out.sort((a, b) => b.learners - a.learners || a.label.localeCompare(b.label))
}
