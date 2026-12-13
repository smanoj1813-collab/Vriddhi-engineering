import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demoStore } from './helpers/demoStore'
import { listManagedGradeRecords, publishGradeRecords, saveDraftGradeRecords } from '../src/gradeRecords'

const collegeId = 'campus'
const staff = { uid: 'registrar', token: { collegeId, role: 'admin' } }
const asStaff = (data: object, auth = staff) => ({ auth, data }) as never
const row = { regNo: 'DEMO1', semester: 1, code: 'C1', subject: 'Course 1', credits: 4, grade: 'A', gradePoint: 8,
  internal: 20, external: 60, total: 80, maxMarks: 100, result: 'P' }
const second = { ...row, credits: 2, grade: 'B', gradePoint: 5, semester: 2, internal: 10, external: 40, total: 50 }
const submit = (records: object[]) => saveDraftGradeRecords.run(asStaff({ collegeId, source: 'university',
  academicYear: '2026-27', scheme: 'Demo', examType: 'regular', records }))
const setup = () => {
  const store = demoStore()
  store.seed('users', [{ id: staff.uid, collegeId, role: 'admin' }])
  store.seed('students', [{ id: 's1', regNo: 'DEMO1', name: 'Example student', collegeId },
    { id: 's2', regNo: 'DEMO1', name: 'Other student', collegeId: 'other' }])
  return store
}

test('registration → two semester drafts → audited approval and retry; no profile CGPA overwrite', async () => {
  const store = setup()
  const { ids, saved } = await submit([row, second])
  assert.equal(saved, 2)
  assert.equal(new Set(ids).size, 2)
  const list = (status: string) => listManagedGradeRecords.run(asStaff({ status }))
  assert.equal((await list('draft')).records.length, 2)
  assert.equal((await list('published')).records.length, 0)
  assert.equal((await submit([row, second])).unchanged, 2)
  assert.equal((await publishGradeRecords.run(asStaff({ ids }))).published, 2)
  assert.equal((await submit([row, second])).saved, 0)
  const { records } = await list('published')
  assert.deepEqual(records.map(r => [r.studentId, r.semester, r.gradePoint]), [['s1', 2, 5], ['s1', 1, 8]])
  assert.equal((await store.db.collection('gradeRecordAudit').get()).size, 4)
  assert.equal((await store.db.doc('students/s1').get()).data()?.cgpa, undefined)
  await assert.rejects(submit([{ ...row, grade: 'A+', gradePoint: 9 }]), /Conflicting/)
  assert.equal((await store.db.collection('gradeRecordAudit').get()).size, 4)
})

test('a missing, ambiguous, invalid, or conflicting row cannot partially apply a file', async () => {
  const store = setup()
  for (const bad of [row, { ...second, regNo: 'unknown' }, { ...second, gradePoint: 12 },
    { ...second, total: 51 }, { ...second, result: 'F' }, { ...second, credits: undefined }]) {
    await assert.rejects(submit([row, bad]))
  }
  await assert.rejects(submit(Array(201).fill(row)))
  await store.db.doc('students/s3').set({ regNo: 'DEMO1', collegeId })
  await assert.rejects(submit([row]), /Ambiguous/)
  assert.equal((await store.db.collection('gradeRecords').get()).size, 0)
  assert.equal((await store.db.collection('gradeRecordAudit').get()).size, 0)
})

test('a new import cannot overwrite a reviewed draft; authorized correction uses normal draft audit', async () => {
  const store = setup()
  const { ids } = await submit([row])
  await assert.rejects(submit([second, { ...row, gradePoint: 6 }]), /Conflicting/)
  await saveDraftGradeRecords.run(asStaff({ records: [{ ...row, studentId: 's1', gradePoint: 7 }] }))
  assert.equal((await store.db.doc(`gradeRecords/${ids[0]}`).get()).data()?.gradePoint, 7)
  assert.equal((await store.db.collection('gradeRecordAudit').get()).size, 2)
  assert.equal((await store.db.collection('gradeRecords').get()).size, 1)
})

test('grade list uses explicit cursors past 500; stale role, foreign and missing grant denied', async () => {
  const store = setup()
  store.seed('gradeRecords', Array.from({ length: 501 }, (_, i) => ({ id: `r${i}`, collegeId, semester: 1, code: 'X' })))
  const ids = new Set<string>()
  let afterId: string | null = null
  do {
    const page = await listManagedGradeRecords.run(asStaff({ afterId }))
    page.records.forEach(r => ids.add(r.id))
    afterId = page.nextCursor
    assert.equal(page.complete, !afterId)
  } while (afterId)
  assert.equal(ids.size, 501)
  for (const token of [{ role: 'principal', collegeId }, { role: 'admin', collegeId: 'other' }]) {
    await assert.rejects(listManagedGradeRecords.run(asStaff({}, { ...staff, token })))
  }
  await store.db.doc('users/registrar').update({ role: 'employee' })
  const employee = { ...staff, token: { role: 'employee', collegeId } }
  await assert.rejects(listManagedGradeRecords.run(asStaff({}, employee)), /grant/)
  await store.db.doc('platform_employees/registrar').set({ status: 'active', activeCollegeId: collegeId, grants: ['grading'] })
  assert.ok((await listManagedGradeRecords.run(asStaff({}, employee))).records.length)
  await assert.rejects(publishGradeRecords.run(asStaff({ ids: ['r1'] }, employee)))
})
