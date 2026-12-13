// src/modules/faculty/utils/assessmentReportSheet.ts
//
// Excel sheet builder for a conducted assessment test report.
//
// The report itself is a list of *attempts*: one entry per student, each with
// an optional `sectionScores` array (one entry per exam section the student
// touched). The spreadsheet has to be a table about *students*, so the exam
// sections become COLUMNS, taken from the test definition (`test.sections`) so
// every student is measured against the same sections in the same order. A
// student who never opened a section simply has no entry in their
// `sectionScores`, which must read as an empty cell rather than shifting the
// rest of their row one column to the left.
//
// Everything here is pure: the caller owns the XLSX workbook and the download.

import type { AssessmentTestReportStudent } from '../../../types/assessment'

/** One gradeable part of a test, from `test.sections`. */
export interface ReportSection {
  id: string
  name: string
}

export interface AssessmentSheetInput {
  /** `test.sections` — the authoritative column order. */
  sections: ReportSection[] | null | undefined
  students: AssessmentTestReportStudent[]
  /** College-configured performance category for a percentage. */
  categoryLabel: (percentage: number | null | undefined) => string
  /** Human attempt status ("Graded", "Awaiting grading", …). */
  attemptLabel: (status: string, needsManualGrading: boolean) => string
}

export interface AssessmentSheet {
  headers: string[]
  rows: Array<Array<string | number>>
  /** Column width hints, aligned with `headers`. */
  widths: number[]
  /** True when at least one student had no per-section breakdown. */
  hasUnsectionedScores: boolean
}

export const SECTION_EMPTY_CELL = '—'

/** Base columns, before the exam-section columns. */
const BASE_HEADERS = ['S.No', 'Student Name', 'Roll No', 'Course', 'Class Section', 'Semester']
const TAIL_HEADERS = ['Total Score', 'Percentage', 'Status', 'Attempt']
const SCORE_EARNED_HEADER = 'Score Earned'

const clean = (value: unknown): string => (typeof value === 'string' ? value : '')

/**
 * Whether this attempt carries usable per-section detail.
 *
 * `getAssessmentTestReport` returns `null` when it had no grading breakdown at
 * all, but it can also return an empty array when the breakdown exists and no
 * answer mapped to a section (a started-but-blank paper). Both mean the same
 * thing on the sheet: no section can be credited, so the headline mark belongs
 * in the fallback column.
 */
export function hasSectionBreakdown(student: AssessmentTestReportStudent): boolean {
  return Array.isArray(student.sectionScores) && student.sectionScores.length > 0
}

/**
 * Fallback score for an attempt with no per-section breakdown.
 *
 * A legacy or not-yet-broken-down attempt still has a headline mark; that is
 * worth keeping visible, but it cannot be attributed to any one section, so it
 * gets its own column instead of being smeared across them.
 */
export function fallbackScoreText(student: AssessmentTestReportStudent): string {
  if (student.marksObtained !== null && student.marksObtained !== undefined) return String(student.marksObtained)
  if (student.status === 'submitted' && student.autoScore !== null && student.autoScore !== undefined) {
    return `${student.autoScore} auto (manual pending)`
  }
  return ''
}

/** `"7 / 10"`, or the empty-cell marker when the section was never attempted. */
export function sectionCellText(earned: { score: number; max: number } | undefined): string {
  if (!earned) return SECTION_EMPTY_CELL
  return `${earned.score} / ${earned.max}`
}

/**
 * Pivot the report: one row per student, one column per exam section.
 *
 * Section columns are `test.sections` in order, followed by any section that
 * appears in the data but has left the definition (deleted or renamed while
 * submissions already exist) — earned marks are never silently dropped.
 */
export function buildAssessmentReportSheet(input: AssessmentSheetInput): AssessmentSheet {
  const { students, categoryLabel, attemptLabel } = input

  const columns: ReportSection[] = []
  const seen = new Set<string>()
  const addColumn = (id: string, name: string) => {
    const key = name.trim()
    if (!key || seen.has(key)) return
    seen.add(key)
    columns.push({ id, name: key })
  }
  for (const section of input.sections || []) addColumn(clean(section?.id), clean(section?.name))
  for (const student of students) {
    for (const section of student.sectionScores || []) {
      addColumn(clean(section?.sectionId), clean(section?.sectionName))
    }
  }

  // Only present a "Score Earned" column when some student actually has a
  // mark that no section can explain — otherwise it would be a column of
  // blanks next to columns that already say the same thing.
  const hasUnsectionedScores = students.some((student) => !hasSectionBreakdown(student))
  const headers = [
    ...BASE_HEADERS,
    ...columns.map((column) => column.name),
    ...(hasUnsectionedScores ? [SCORE_EARNED_HEADER] : []),
    ...TAIL_HEADERS,
  ]

  const rows = students.map((student, index) => {
    const bySection = new Map<string, { score: number; max: number }>()
    for (const section of student.sectionScores || []) {
      const name = clean(section?.sectionName).trim()
      if (name) bySection.set(name, { score: section.score, max: section.max })
    }
    const row: Array<string | number> = [
      index + 1,
      clean(student.studentName),
      clean(student.regNo),
      clean(student.branch),
      clean(student.section),
      student.semester ?? '',
    ]
    for (const column of columns) row.push(sectionCellText(bySection.get(column.name)))
    if (hasUnsectionedScores) row.push(hasSectionBreakdown(student) ? '' : fallbackScoreText(student))
    row.push(
      student.totalMarks ?? '',
      student.percentage === null || student.percentage === undefined ? '' : `${student.percentage}%`,
      categoryLabel(student.percentage),
      attemptLabel(student.status, student.needsManualGrading),
    )
    return row
  })

  const widths = headers.map((header) => {
    if (header === 'S.No') return 6
    if (header === 'Student Name') return 26
    if (header === 'Roll No') return 16
    if (['Course', 'Class Section', 'Semester'].includes(header)) return 13
    if (header === SCORE_EARNED_HEADER) return 24
    if (['Total Score', 'Percentage'].includes(header)) return 12
    if (['Status', 'Attempt'].includes(header)) return 18
    return 18 // exam-section columns
  })

  return { headers, rows, widths, hasUnsectionedScores }
}
