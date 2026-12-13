// src/modules/faculty/utils/assessmentReportSheet.test.ts
//
// Run with: npm run test:unit   (node --import tsx --test)
//
// Pins the shape of the downloadable report: one row per student and one
// column per exam section. The regression this guards is specific — the export
// used to emit one row per student per section, so a class of 40 on a 4-section
// test arrived as 160 rows and could not be sorted, filtered or averaged.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  SECTION_EMPTY_CELL,
  buildAssessmentReportSheet,
  fallbackScoreText,
  sectionCellText,
} from './assessmentReportSheet'
import type { AssessmentTestReportStudent } from '../../../types/assessment'

const student = (over: Partial<AssessmentTestReportStudent>): AssessmentTestReportStudent => ({
  studentId: 'id',
  studentName: 'Name',
  regNo: 'REG',
  status: 'graded',
  totalMarks: 100,
  autoScore: null,
  marksObtained: null,
  percentage: 0,
  grade: null,
  timeSpent: null,
  submittedAt: null,
  isLateSubmission: false,
  latePenaltyPercentage: 0,
  autoSubmitted: false,
  needsManualGrading: false,
  ...over,
})

const input = (over: Partial<Parameters<typeof buildAssessmentReportSheet>[0]> = {}) => ({
  sections: [
    { id: 's1', name: 'Section A' },
    { id: 's2', name: 'Section B' },
    { id: 's3', name: 'Section C' },
  ],
  students: [] as AssessmentTestReportStudent[],
  categoryLabel: (p: number | null | undefined) => (p == null ? '' : p >= 70 ? 'Good' : 'Needs work'),
  attemptLabel: (status: string) => status,
  ...over,
})

const indexOf = (headers: string[], label: string) => headers.indexOf(label)

describe('buildAssessmentReportSheet', () => {
  it('emits exactly one row per student, however many sections they sat', () => {
    const sheet = buildAssessmentReportSheet(input({
      students: [
        student({
          studentId: 'a', studentName: 'Asha',
          sectionScores: [
            { sectionId: 's1', sectionName: 'Section A', score: 8, max: 10 },
            { sectionId: 's2', sectionName: 'Section B', score: 5, max: 10 },
            { sectionId: 's3', sectionName: 'Section C', score: 9, max: 10 },
          ],
        }),
        student({ studentId: 'b', studentName: 'Bilal' }),
      ],
    }))

    assert.equal(sheet.rows.length, 2)
    assert.deepEqual(sheet.rows.map((row) => row[1]), ['Asha', 'Bilal'])
    assert.deepEqual(sheet.rows.map((row) => row[0]), [1, 2])
    // No "Exam Section" column: sections are columns now.
    assert.equal(indexOf(sheet.headers, 'Exam Section'), -1)
  })

  it('orders section columns by the test definition, not by data order', () => {
    const sheet = buildAssessmentReportSheet(input({
      students: [
        student({
          studentName: 'Asha',
          // Deliberately the reverse of the definition.
          sectionScores: [
            { sectionId: 's3', sectionName: 'Section C', score: 9, max: 10 },
            { sectionId: 's1', sectionName: 'Section A', score: 8, max: 10 },
          ],
        }),
      ],
    }))

    const start = indexOf(sheet.headers, 'Section A')
    assert.deepEqual(sheet.headers.slice(start, start + 3), ['Section A', 'Section B', 'Section C'])
    const row = sheet.rows[0]
    assert.equal(row[start], '8 / 10')
    assert.equal(row[start + 2], '9 / 10')
  })

  it('keeps a skipped section in place instead of shifting the row', () => {
    const sheet = buildAssessmentReportSheet(input({
      students: [
        student({
          studentName: 'Asha',
          // Never opened Section B.
          sectionScores: [
            { sectionId: 's1', sectionName: 'Section A', score: 8, max: 10 },
            { sectionId: 's3', sectionName: 'Section C', score: 9, max: 10 },
          ],
        }),
      ],
    }))

    const a = indexOf(sheet.headers, 'Section A')
    const row = sheet.rows[0]
    assert.equal(row[a], '8 / 10')
    assert.equal(row[a + 1], SECTION_EMPTY_CELL)
    assert.equal(row[a + 2], '9 / 10')
    assert.equal(indexOf(sheet.headers, 'Score Earned'), -1)
  })

  it('keeps sections that left the definition when submissions still carry marks', () => {
    const sheet = buildAssessmentReportSheet(input({
      sections: [{ id: 's1', name: 'Section A' }],
      students: [
        student({
          sectionScores: [
            { sectionId: 's1', sectionName: 'Section A', score: 8, max: 10 },
            { sectionId: 'gone', sectionName: 'Retired Section', score: 4, max: 10 },
          ],
        }),
      ],
    }))

    assert.ok(sheet.headers.includes('Retired Section'))
    const at = indexOf(sheet.headers, 'Retired Section')
    assert.equal(sheet.rows[0][at], '4 / 10')
  })

  it('does not duplicate a column when the same section name repeats', () => {
    const sheet = buildAssessmentReportSheet(input({
      students: [
        student({
          sectionScores: [
            { sectionId: 's1', sectionName: 'Section A', score: 8, max: 10 },
            { sectionId: 's1', sectionName: 'Section A', score: 2, max: 10 },
          ],
        }),
      ],
    }))
    assert.equal(sheet.headers.filter((h) => h === 'Section A').length, 1)
  })

  it('keeps the base and tail columns in their established order', () => {
    const sheet = buildAssessmentReportSheet(input({
      students: [student({ studentName: 'Asha', percentage: 72.5, sectionScores: [] })],
    }))

    assert.deepEqual(sheet.headers, [
      'S.No', 'Student Name', 'Roll No', 'Course', 'Class Section', 'Semester',
      'Section A', 'Section B', 'Section C',
      'Score Earned', // Asha's sectionScores is [] (no breakdown)
      'Total Score', 'Percentage', 'Status', 'Attempt',
    ])
    const row = sheet.rows[0]
    assert.equal(row[indexOf(sheet.headers, 'Percentage')], '72.5%')
    assert.equal(row[indexOf(sheet.headers, 'Status')], 'Good')
    assert.equal(row.length, sheet.headers.length, 'every row must match the header width')
  })

  it('carries the unsectioned mark in its own column, never across the section columns', () => {
    const sheet = buildAssessmentReportSheet(input({
      students: [
        student({ studentName: 'Asha', marksObtained: 61, sectionScores: null }),
        student({ studentName: 'Bilal', sectionScores: [
          { sectionId: 's1', sectionName: 'Section A', score: 8, max: 10 },
        ] }),
      ],
    }))

    assert.equal(sheet.hasUnsectionedScores, true)
    const earned = indexOf(sheet.headers, 'Score Earned')
    const a = indexOf(sheet.headers, 'Section A')
    assert.equal(sheet.rows[0][earned], '61')
    assert.equal(sheet.rows[0][a], SECTION_EMPTY_CELL)
    // A student who does have sections leaves the fallback column blank.
    assert.equal(sheet.rows[1][earned], '')
    assert.equal(sheet.rows[1][a], '8 / 10')
  })

  it('omits the fallback column entirely when every attempt is sectioned', () => {
    const sheet = buildAssessmentReportSheet(input({
      students: [
        student({ sectionScores: [{ sectionId: 's1', sectionName: 'Section A', score: 8, max: 10 }] }),
      ],
    }))
    assert.equal(sheet.hasUnsectionedScores, false)
    assert.equal(indexOf(sheet.headers, 'Score Earned'), -1)
  })

  it('survives a test with no sections and no attempts', () => {
    const sheet = buildAssessmentReportSheet(input({ sections: null, students: [] }))
    assert.deepEqual(sheet.headers, [
      'S.No', 'Student Name', 'Roll No', 'Course', 'Class Section', 'Semester',
      'Total Score', 'Percentage', 'Status', 'Attempt',
    ])
    assert.deepEqual(sheet.rows, [])
    assert.equal(sheet.widths.length, sheet.headers.length)
  })
})

describe('cell text helpers', () => {
  it('reads an absent section as "not attempted", not as zero', () => {
    assert.equal(sectionCellText(undefined), SECTION_EMPTY_CELL)
    assert.equal(sectionCellText({ score: 0, max: 10 }), '0 / 10')
  })

  it('prefers the graded mark, then the auto score, then nothing', () => {
    assert.equal(fallbackScoreText(student({ marksObtained: 61, autoScore: 20 })), '61')
    assert.equal(
      fallbackScoreText(student({ marksObtained: null, autoScore: 20, status: 'submitted' })),
      '20 auto (manual pending)',
    )
    assert.equal(fallbackScoreText(student({ marksObtained: null, autoScore: null })), '')
  })
})
