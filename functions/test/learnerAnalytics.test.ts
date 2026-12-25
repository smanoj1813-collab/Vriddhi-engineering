// functions/test/learnerAnalytics.test.ts
//
// Unit tests for the pure aggregation behind the consolidated learner-progress
// endpoint (GET /prep/learner-progress): submission-pair collapse, cohort
// targeting, per-student assignment/assessment totals, group rows and the
// college/department-level merge.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  assignmentTargetsStudent,
  assignmentTotalsByStudent,
  assessmentTotalsByStudent,
  buildStudentRow,
  collapseSubmissions,
  groupRowsByLabel,
  mergeRowsTotals,
  pct,
  round2,
  rowDisplay,
  type AssignmentTarget,
  type LearnerAssessmentRow,
  type LearnerSubmission,
} from '../src/learnerAnalytics'
import { summarizeProgressEntry } from '../src/prepUsage'

describe('collapseSubmissions', () => {
  it('keeps only the best status per (student, assignment) pair', () => {
    const submissions: LearnerSubmission[] = [
      { id: 'a', assignmentId: 'asm-1', studentId: 's1', status: 'submitted', submittedAt: 1 },
      { id: 'b', assignmentId: 'asm-1', studentId: 's1', status: 'late', submittedAt: 2 },
      { id: 'c', assignmentId: 'asm-1', studentId: 's1', status: 'graded', submittedAt: 3 },
    ]
    const best = collapseSubmissions(submissions)
    assert.equal(best.size, 1)
    const pair = best.get('s1|asm-1')
    assert.deepEqual(pair, { submitted: true, late: false, graded: true })
  })

  it('ignores pending/missing submissions', () => {
    const best = collapseSubmissions([
      { id: 'a', assignmentId: 'asm-1', studentId: 's1', status: 'pending', submittedAt: 1 },
      { id: 'b', assignmentId: 'asm-1', studentId: 's1', status: 'missing', submittedAt: 1 },
    ])
    assert.equal(best.size, 0)
  })

  it('treats a late-only pair as submitted-late', () => {
    const best = collapseSubmissions([
      { id: 'a', assignmentId: 'asm-1', studentId: 's1', status: 'late', submittedAt: 1 },
    ])
    assert.deepEqual(best.get('s1|asm-1'), { submitted: true, late: true, graded: false })
  })
})

describe('assignmentTargetsStudent', () => {
  const assignment: AssignmentTarget = {
    id: 'asm-1',
    targetType: 'cohort',
    cohort: { branch: 'CSE', batch: '2024', division: 'A', semester: 3 },
    studentIds: [],
  }

  it('matches cohort targeting case-insensitively (branch, batch, division, semester)', () => {
    assert.equal(assignmentTargetsStudent(assignment, { id: 's1', branch: 'cse', batch: '2024', division: 'a', semester: 3 }), true)
  })

  it('rejects a mismatch on any cohort dimension', () => {
    assert.equal(assignmentTargetsStudent(assignment, { id: 's1', branch: 'ECE', batch: '2024', division: 'A', semester: 3 }), false)
    assert.equal(assignmentTargetsStudent(assignment, { id: 's1', branch: 'CSE', batch: '2025', division: 'A', semester: 3 }), false)
    assert.equal(assignmentTargetsStudent(assignment, { id: 's1', branch: 'CSE', batch: '2024', division: 'B', semester: 3 }), false)
    assert.equal(assignmentTargetsStudent(assignment, { id: 's1', branch: 'CSE', batch: '2024', division: 'A', semester: 4 }), false)
  })

  it('targets specific students only', () => {
    const specific: AssignmentTarget = {
      id: 'asm-2',
      targetType: 'specific',
      cohort: { branch: '', batch: '', division: '', semester: 0 },
      studentIds: ['s2'],
    }
    assert.equal(assignmentTargetsStudent(specific, { id: 's2', branch: '', batch: '', division: '', semester: 0 }), true)
    assert.equal(assignmentTargetsStudent(specific, { id: 's1', branch: '', batch: '', division: '', semester: 0 }), false)
  })

  it('an empty cohort targets nobody', () => {
    const empty: AssignmentTarget = {
      id: 'asm-3',
      targetType: 'cohort',
      cohort: { branch: '', batch: '', division: '', semester: 0 },
      studentIds: [],
    }
    assert.equal(assignmentTargetsStudent(empty, { id: 's1', branch: 'CSE', batch: '2024', division: 'A', semester: 3 }), false)
  })
})

describe('assignmentTotalsByStudent', () => {
  it('counts expected, submitted, late and graded per student', () => {
    const students = [
      { id: 's1', branch: 'CSE', batch: '2024', division: 'A', semester: 3 },
      { id: 's2', branch: 'CSE', batch: '2024', division: 'B', semester: 3 },
      { id: 's3', branch: 'ECE', batch: '2023', division: 'A', semester: 4 },
    ]
    const assignments: AssignmentTarget[] = [
      { id: 'a1', targetType: 'cohort', cohort: { branch: 'CSE', batch: '2024', division: '', semester: 0 }, studentIds: [] },
      { id: 'a2', targetType: 'specific', cohort: { branch: '', batch: '', division: '', semester: 0 }, studentIds: ['s1', 's3'] },
    ]
    const submissions: LearnerSubmission[] = [
      { id: 'x', assignmentId: 'a1', studentId: 's1', status: 'submitted', submittedAt: 1 },
      { id: 'y', assignmentId: 'a1', studentId: 's1', status: 'graded', submittedAt: 2 },
      { id: 'z', assignmentId: 'a2', studentId: 's1', status: 'late', submittedAt: 1 },
      { id: 'w', assignmentId: 'a1', studentId: 's2', status: 'pending', submittedAt: 1 },
    ]
    const totals = assignmentTotalsByStudent(students, assignments, submissions)
    assert.deepEqual(totals.get('s1'), { expected: 2, submitted: 2, late: 1, graded: 1 })
    assert.deepEqual(totals.get('s2'), { expected: 1, submitted: 0, late: 0, graded: 0 })
    assert.deepEqual(totals.get('s3'), { expected: 1, submitted: 0, late: 0, graded: 0 })
  })
})

describe('assessmentTotalsByStudent', () => {
  it('counts distinct attempted tests and graded rows per student', () => {
    const rows: LearnerAssessmentRow[] = [
      { studentId: 's1', testId: 't1', status: 'graded', percentage: 80 },
      { studentId: 's1', testId: 't2', status: 'completed', percentage: null },
      { studentId: 's1', testId: 't2', status: 'graded', percentage: 60 },
      { studentId: 's2', testId: 't1', status: 'missed', percentage: null },
    ]
    const totals = assessmentTotalsByStudent(rows)
    assert.deepEqual(totals.get('s1'), { testsAttempted: 2, graded: 2, pctSum: 140 })
    assert.equal(totals.get('s2'), undefined)
  })
})

describe('buildStudentRow / mergeRowsTotals', () => {
  it('marks prep as unread when the doc was not fetched', () => {
    const row = buildStudentRow(
      { id: 's1', uid: 'u1', name: 'A', branch: 'CSE', batch: '2024', division: 'A', semester: 3 },
      null,
      undefined,
      undefined,
    )
    assert.equal(row.prep.read, false)
    assert.equal(row.prep.topicsVisited, 0)
    assert.equal(row.assignments.expected, 0)
    assert.equal(row.assessments.testsAttempted, 0)
    assert.equal(rowDisplay(row).isActive, false)
  })

  it('merges rows into college-level totals and detects active learners', () => {
    const s1 = buildStudentRow(
      { id: 's1', uid: 'u1', name: 'A', branch: 'CSE', batch: '2024', division: 'A', semester: 3 },
      summarizeProgressEntry({ t1: { completed: true, quizScore: 4, quizCompletedAt: '2026-12-01T00:00:00Z' } }),
      { testsAttempted: 2, graded: 1, pctSum: 80 },
      { expected: 2, submitted: 1, late: 0, graded: 1 },
    )
    const s2 = buildStudentRow(
      { id: 's2', uid: 'u2', name: 'B', branch: 'CSE', batch: '2024', division: 'B', semester: 3 },
      summarizeProgressEntry({ t2: { lastVisitedAt: '2026-12-09T10:00:00Z' } }),
      { testsAttempted: 1, graded: 0, pctSum: 0 },
      { expected: 2, submitted: 1, late: 1, graded: 0 },
    )
    const totals = mergeRowsTotals([s1, s2])
    assert.equal(totals.learners, 2)
    assert.equal(totals.activeLearners, 2)
    assert.equal(totals.topicsVisited, 2)
    assert.equal(totals.topicsCompleted, 1)
    assert.equal(totals.topicsCompletionPct, 50)
    assert.equal(totals.quizzesAttempted, 1)
    assert.equal(totals.avgQuizScore, 4)
    assert.equal(totals.testsAttempted, 3)
    assert.equal(totals.gradedTests, 1)
    assert.equal(totals.avgTestPercentage, 80)
    assert.equal(totals.assignmentsExpected, 4)
    assert.equal(totals.assignmentsSubmitted, 2)
    assert.equal(totals.assignmentsLate, 1)
    assert.equal(totals.assignmentCompletionPct, 50)
    assert.equal(totals.lastVisitedAt, '2026-12-09T10:00:00Z')
  })
})

describe('groupRowsByLabel', () => {
  it('buckets rows by label and sorts by learners desc', () => {
    const rows = [
      buildStudentRow({ id: 's1', uid: 'u1', name: 'A', branch: 'ECE', batch: '2024', division: 'A', semester: 3 }, null, { testsAttempted: 1, graded: 0, pctSum: 0 }, undefined),
      buildStudentRow({ id: 's2', uid: 'u2', name: 'B', branch: 'CSE', batch: '2024', division: 'B', semester: 3 }, null, { testsAttempted: 1, graded: 0, pctSum: 0 }, undefined),
      buildStudentRow({ id: 's3', uid: 'u3', name: 'C', branch: 'CSE', batch: '2024', division: 'A', semester: 3 }, null, { testsAttempted: 1, graded: 0, pctSum: 0 }, undefined),
      buildStudentRow({ id: 's4', uid: 'u4', name: 'D', branch: '', batch: '2023', division: '', semester: 4 }, null, { testsAttempted: 0, graded: 0, pctSum: 0 }, undefined),
    ]
    const groups = groupRowsByLabel(rows, (r) => r.branch)
    assert.deepEqual(groups.map((g) => g.label), ['CSE', '(not set)', 'ECE'])
    assert.equal(groups[0].learners, 2)
  })
})

describe('round2 / pct', () => {
  it('rounds to two decimals and keeps null values null', () => {
    assert.equal(round2(2.5555), 2.56)
    assert.equal(round2(null), null)
    assert.equal(round2(undefined), null)
    assert.equal(round2(Infinity), null)
  })

  it('computes a one-decimal percentage and null for zero denominators', () => {
    assert.equal(pct(1, 3), 33.3)
    assert.equal(pct(5, 0), null)
    assert.equal(pct(0, 10), 0)
  })
})
