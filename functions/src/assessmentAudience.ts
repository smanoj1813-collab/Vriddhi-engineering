import { HttpsError } from 'firebase-functions/v2/https'
import type { StudentIdentity } from './studentAssessments'

type Data = Record<string, unknown>
const text = (value: unknown) => String(value ?? '').trim()
const key = (value: unknown) => text(value).replace(/\s+/g, ' ').toLowerCase()
const sectionKey = (value: unknown) => key(value).replace(/^section\s+/, '')

function invalid(message: string): never {
  throw new HttpsError('invalid-argument', message)
}

/** Build a single unambiguous selector. The descriptive labels on the test
 * are never an additional route into an explicitly restricted audience. */
export function scheduleAudience(input: Data, paper: Data) {
  const cohorts = Array.isArray(paper.cohorts) ? paper.cohorts : []
  const visibility = text(input.visibility || (cohorts.length ? 'cohorts' : ''))
  const sections = input.targetSections ?? []
  const students = input.targetStudents ?? []
  if (!Array.isArray(sections) || !Array.isArray(students)) invalid('Invalid audience selection')
  if (sections.length > 100 || students.length > 500) invalid('Select at most 100 sections or 500 students')
  const targetSections = sections.map((value) => {
    const section = text(value?.section || value?.division)
    const semester = Number(value?.semester)
    const branch = text(value?.branch)
    const batch = text(value?.batch)
    if (!section || !branch || !batch || !Number.isInteger(semester) || semester < 1 || semester > 12) {
      invalid('A selected section requires branch, batch, semester and section')
    }
    return {
      section, semester, branch, batch,
      program: text(value.program || value.programId),
      sectionId: text(value.sectionId), sectionName: text(value.sectionName),
    }
  })
  if (students.some((id) => typeof id !== 'string' || !text(id) || id.includes('/'))) invalid('Invalid student ID')
  const targetStudents = [...new Set(students.map(text))]
  const selected = targetStudents.length > 0 || targetSections.length > 0
  if (targetStudents.length && targetSections.length) invalid('Choose students or sections, not both')
  const targetCohorts = visibility === 'cohorts' ? cohorts.map((cohort) => {
    const branch = text(cohort?.branch)
    const batch = text(cohort?.batch)
    const section = text(cohort?.section)
    const program = text(cohort?.program)
    const semester = Number(cohort?.semester) || 0
    if (!branch && !batch && !section && !program && !semester) invalid('A saved cohort cannot be empty')
    return { branch, batch, section, program, semester }
  }) : []
  let audienceMode: 'students' | 'sections' | 'college' | 'cohorts'
  if (visibility === 'selected' && selected) audienceMode = targetStudents.length ? 'students' : 'sections'
  else if (visibility === 'cohorts' && !selected && targetCohorts.length) audienceMode = 'cohorts'
  else if (['college', 'public'].includes(visibility) && !selected) audienceMode = 'college'
  else invalid('Choose a valid, non-empty test audience')
  return { audienceMode, visibility, targetStudents, targetSections, targetCohorts }
}

function cohortMatches(value: Data, student: StudentIdentity, exact: boolean) {
  const section = sectionKey(value.section || value.division || value.sectionName || value.sectionId)
  if (section && section !== sectionKey(student.section || student.division)) return false
  if (exact && (!section || !value.branch || !value.batch || !value.semester)) return false
  if ((exact || value.program) && key(value.program) !== key(student.program)) return false
  if (value.branch && key(value.branch) !== key(student.branch)) return false
  if (value.batch && key(value.batch) !== key(student.batch)) return false
  if (value.semester && Number(value.semester) !== student.semester) return false
  return Boolean(section || value.branch || value.batch || value.semester || value.program)
}

export function testTargetsStudent(test: Data, student: StudentIdentity): boolean {
  if (!student.collegeId || test.collegeId !== student.collegeId) return false
  const students = Array.isArray(test.targetStudents) ? test.targetStudents : []
  const sections = Array.isArray(test.targetSections) ? test.targetSections : []
  const cohorts = Array.isArray(test.targetCohorts) ? test.targetCohorts : []
  switch (test.audienceMode) {
    case 'college': return !students.length && !sections.length && !cohorts.length
    case 'students': return students.includes(student.id)
    case 'sections': return sections.some((value) => value && cohortMatches(value, student, true))
    case 'cohorts': return cohorts.some((value) => value && cohortMatches(value, student, false))
    case undefined: break
    default: return false
  }
  // Old schedules may use UID or registration number. Explicit lists still
  // take precedence, even when a branch and batch were copied onto the test.
  if (students.length || sections.length) {
    return [student.id, student.uid, student.regNo].some((id) => id && students.includes(id))
      || sections.some((value) => value && sectionKey(value.section || value.division || value.sectionName || value.sectionId)
        && cohortMatches(value, student, false))
  }
  if (test.visibility === 'public' || test.visibility === 'college') return true
  return test.visibility === 'cohort' && cohortMatches(test, student, false)
}
