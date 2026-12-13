import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { demoStore } from './helpers/demoStore'
import { Timestamp } from 'firebase-admin/firestore'
import {
  autoSubmitExpiredStudentTests, cancelAssessmentTest, checkPaperScheduling, getAssessmentTestReport,
  getMyActiveStudentTest, getMyStudentTestResult, getMyStudentTests, getMyTestInstructions,
  gradeStudentAssessmentSubmission, listManagedAssessmentTests, publicQuestion, releaseAssessmentResults,
  scheduleAssessmentTest, startMyStudentTest, submitMyStudentTest, publishAssessmentTest,
} from '../src/studentAssessments'
import { judgeCodingSubmissions } from '../src/codingJudge'
import { onAttendanceRecordWrite } from '../src/attendanceSummary'
import { candidateAccess, freezeDelivery } from '../src/assessmentPolicy'
import rubrics from '../src/cseRubrics.json'

const collegeId = 'demo-college'
const section = { branch: 'CSE', batch: '2026', section: 'B', semester: 3, program: 'B.Tech' }
const early = Timestamp.fromMillis(Date.now() - 900_000)
const late = Timestamp.fromMillis(Date.now() + 15_000_000)
const scheduled = {
  id: 'exam', title: 'Diagnostic', facultyId: 'faculty', collegeId, visibility: 'public',
  startDateTime: early, endDateTime: late, duration: 90, status: 'published',
}
const code = {
  id: 'code', questionId: 'code', type: 'coding', text: 'Print OK', marks: 100,
  coding: { languages: ['python'], sampleCases: [{ stdin: '', expectedOutput: 'OK' }], testCases: [{ stdin: '', expectedOutput: 'OK' }] },
}
const answer = { questionId: 'code', coding: { language: 'python', code: 'print("OK")' } }
const schedule = {
  paperId: 'paper', title: 'Diagnostic', startDateTime: early.toDate().toISOString(), endDateTime: late.toDate().toISOString(),
  duration: 150, visibility: 'selected', targetSections: [{ ...section, section: 'A' }],
}
const call = (role: string, data: object = {}) => ({ auth: { uid: role, token: { role, collegeId } }, data }) as never
const student = (data: object = {}) => call('student', { testId: scheduled.id, ...data })
const setup = () => {
  const store = demoStore()
  store.seed('users', ['student', 'faculty', 'principal', 'employee'].map((role) => ({ id: role, role, collegeId })))
  store.seed('students', [{ id: 's1', collegeId, userId: 'student', ...section }])
  store.seed('scheduledTests', [scheduled])
  store.seed('scheduledTests/exam/assessmentQuestions', [code])
  store.seed('papers', [{ id: 'paper', collegeId, status: 'approved', sections: [{ questions: [code] }] }])
  return store
}
const denied = { code: 'permission-denied' }

test('event consumers listen on the same named database as publishers', () => {
  for (const handler of [judgeCodingSubmissions, onAttendanceRecordWrite]) {
    assert.equal(handler.__endpoint.eventTrigger?.eventFilters?.database, 'default')
  }
})

test('restricted labels never widen a schedule in lists, instructions, start, resume, result or submit', async () => {
  const store = setup()
  const created = await scheduleAssessmentTest.run(call('faculty', schedule))
  const frozen = (await store.db.doc(`scheduledTests/${created.id}`).get()).data()!
  assert.equal(frozen.audienceMode, 'sections')
  assert.equal(frozen.branch, 'CSE')
  for (const testData of [
    frozen, { ...frozen, targetSections: [{ ...section, semester: 4 }] },
    { ...scheduled, visibility: 'selected', branch: 'CSE', batch: '2026', targetStudents: ['other'] },
    { ...scheduled, visibility: 'selected', branch: 'CSE', batch: '2026', targetSections: [] },
    { ...scheduled, collegeId: 'other' },
  ]) {
    store.seed('scheduledTests', [{ ...testData, id: scheduled.id, status: 'published' }])
    assert.equal((await getMyStudentTests.run(student())).tests.length, 0)
    for (const handler of [getMyTestInstructions, startMyStudentTest, getMyActiveStudentTest, getMyStudentTestResult, submitMyStudentTest]) {
      await assert.rejects(handler.run(student()), denied)
    }
  }
  for (const target of [
    { ...scheduled, audienceMode: 'college' },
    { ...scheduled, audienceMode: 'sections', targetSections: [section] },
    { ...scheduled, audienceMode: 'students', targetStudents: ['s1'] },
    { ...scheduled, audienceMode: 'cohorts', targetCohorts: [{ branch: 'CSE' }] },
  ]) {
    store.seed('scheduledTests', [target])
    assert.equal((await getMyStudentTests.run(student())).tests.length, 1)
    assert.equal((await getMyTestInstructions.run(student())).testId, scheduled.id)
  }
})

test('overflow is rejected at preflight and scheduling; no partial questions or audience', async () => {
  const store = setup()
  for (const data of [
    { ...schedule, targetSections: Array(101).fill(section) },
    { ...schedule, targetSections: [], targetStudents: Array(501).fill('s1') },
    { ...schedule, targetSections: [], targetStudents: ['missing'] },
    { ...schedule, visibility: 'public' },
  ]) await assert.rejects(scheduleAssessmentTest.run(call('faculty', data)), { code: 'invalid-argument' })
  store.seed('papers', [{ id: 'paper', collegeId, status: 'approved', sections: [{ questions: Array(401).fill(code) }] }])
  for (const fn of [checkPaperScheduling, scheduleAssessmentTest]) {
    await assert.rejects(fn.run(call('faculty', schedule)), /400 questions/)
  }
  assert.equal((await store.db.collection('scheduledTests').get()).size, 1)
})

test('principal oversight is read-only, employee needs a live grant for this college', async () => {
  const store = setup()
  await listManagedAssessmentTests.run(call('principal'))
  await assert.rejects(scheduleAssessmentTest.run(call('principal', schedule)), denied)
  await assert.rejects(cancelAssessmentTest.run(call('principal', { testId: 'exam', reason: 'test' })), denied)
  const grant = { id: 'employee', activeCollegeId: collegeId, status: 'active', grants: ['assessments'] }
  for (const invalid of [{ ...grant, grants: [] }, { ...grant, status: 'suspended' }, { ...grant, activeCollegeId: 'other' }]) {
    store.seed('platform_employees', [invalid])
    await assert.rejects(scheduleAssessmentTest.run(call('employee', schedule)), denied)
  }
  store.seed('platform_employees', [grant])
  assert.ok((await scheduleAssessmentTest.run(call('employee', schedule))).id)
})

test('list filters after paging; reports include the last graded student and bounded integrity evidence, without writes', async () => {
  const store = setup()
  store.seed('scheduledTests', Array.from({ length: 201 }, (_, i) => ({
    ...scheduled, id: `exam-${i}`, createdAt: early, visibility: 'selected', targetStudents: [i === 200 ? 's1' : 'other'],
  })))
  assert.deepEqual((await getMyStudentTests.run(student())).tests.map((row) => row.id), ['exam-200'])
  assert.equal((await listManagedAssessmentTests.run(call('faculty'))).tests.length, 201)
  store.seed('studentAssessments', Array.from({ length: 501 }, (_, i) => ({
    id: `r${i}`, collegeId, testId: 'exam-200', studentId: `s${i}`, status: 'graded', percentage: 70,
    proctorEvents: [{ type: 'paste_attempt' }],
  })))
  const report = await getAssessmentTestReport.run(call('faculty', { testId: 'exam-200' }))
  assert.equal(report.students.length, 501)
  assert.equal(report.summary.graded, 501)
  assert.equal(report.test.totalGraded, 501)
  assert.equal(report.students[500].integrity.total, 1)
  assert.equal(store.writes, 0)
})

for (const expired of [false, true]) {
  for (const kind of ['code', 'mixed', 'blank']) {
    test(`${expired ? 'expiry' : 'submit'}: ${kind} uses one transaction, no premature grade or duplicate job`, async () => {
      const store = setup()
      const answers = kind === 'blank' ? [] : [answer]
      if (kind === 'mixed') {
        await store.db.doc('scheduledTests/exam/assessmentQuestions/essay').set({
          id: 'essay', type: 'long_answer', marks: 10, text: 'Explain the approach.',
        })
        answers.push({ questionId: 'essay', textAnswer: 'Because...' } as never)
      }
      const end = expired ? Timestamp.fromMillis(Date.now() - 30_000) : late
      store.seed('studentAssessments', [{ id: 'exam_s1', collegeId, testId: 'exam', studentId: 's1', status: 'in_progress',
        startedAt: early, endsAt: end, autoSubmitAt: end, answers, totalMarks: kind === 'mixed' ? 110 : 100 }])
      if (expired) await autoSubmitExpiredStudentTests.run({} as never)
      else await submitMyStudentTest.run(student({ answers: Object.fromEntries(answers.map((item) => [item.questionId, item])) }))
      const attempt = (await store.db.doc('studentAssessments/exam_s1').get()).data()!
      assert.equal(attempt.status, kind === 'blank' ? 'graded' : 'submitted')
      if (kind !== 'blank') {
        assert.equal(attempt.judgeStatus, 'pending')
        assert.equal(attempt.grade, undefined)
        assert.equal(attempt.marksObtained, undefined)
        assert.equal(attempt.needsManualGrading, kind === 'mixed')
        assert.equal((await store.db.doc('scheduledTests/exam').get()).data()?.totalGraded, undefined)
      }
      if (kind === 'mixed') await assert.rejects(gradeStudentAssessmentSubmission.run(call('faculty', {
        studentAssessmentId: 'exam_s1', manualScore: 4,
      })), /coding evaluation/)
      const writes = store.writes
      await submitMyStudentTest.run(student({ answers: {} }))
      await autoSubmitExpiredStudentTests.run({} as never)
      assert.equal(store.writes, writes)
      assert.equal((await store.db.collection('codingJudgeJobs').get()).size, kind === 'blank' ? 0 : 1)
    })
  }
}

test('versioned coding rubrics survive scheduling; the player never receives scoring cases', async () => {
  const store = setup()
  const questions = Object.keys(rubrics).map((key) => ({
    ...code, questionId: key, coding: { languages: ['python'], rubricId: key, sampleCases: [] },
  }))
  store.seed('papers', [{ id: 'paper', collegeId, status: 'approved', sections: [{ questions }], instructions: 'Read this.',
    delivery: { maxTabSwitches: 3, shuffleOptions: true } }])
  const preflight = await checkPaperScheduling.run(call('faculty', schedule))
  assert.equal(preflight.ok, true)
  const { id } = await scheduleAssessmentTest.run(call('faculty', schedule))
  const testDoc = (await store.db.doc(`scheduledTests/${id}`).get()).data()!
  assert.equal(testDoc.instructions, 'Read this.')
  assert.equal(testDoc.maxTabSwitches, 3)
  assert.equal(testDoc.shuffleOptions, true)
  const frozen = await store.db.collection(`scheduledTests/${id}/assessmentQuestions`).get()
  assert.equal(frozen.size, 5)
  for (const snap of frozen.docs) {
    const item = snap.data() as any
    assert.ok(item.coding.testCases.length >= 4)
    assert.ok(!('testCases' in publicQuestion(item).coding!))
  }
  store.seed('papers', [{ id: 'paper', collegeId, status: 'approved', sections: [{ questions: [{ ...code, questionId: 'builtin-cse-81' }] }] }])
  await assert.rejects(scheduleAssessmentTest.run(call('faculty', schedule)), /Retired CSE/)
})

test('candidate policy applies even to direct reads, cards, and submission retries', async () => {
  const store = setup()
  const policy = (when: string, enabled = true) => freezeDelivery({ delivery: { candidateReport: { enabled, when, show: ['score'] } } }, {})
  assert.equal(candidateAccess(policy('immediately'), true, early.toDate()).released, true)
  assert.equal(candidateAccess(policy('after_window'), true, late.toDate()).released, false)
  assert.equal(candidateAccess(policy('immediately', false), true, early.toDate()).released, false)
  store.seed('scheduledTests', [{ ...scheduled, ...policy('manual'), resultPublishDate: early }])
  store.seed('studentAssessments', [{ id: 'exam_s1', collegeId, testId: 'exam', studentId: 's1', status: 'graded',
    totalMarks: 100, marksObtained: 70, autoScore: 70, percentage: 70 }])
  assert.equal((await getMyStudentTests.run(student())).tests[0].resultReleased, false)
  assert.equal((await submitMyStudentTest.run(student())).autoScore, null)
  await assert.rejects(getMyStudentTestResult.run(student()), /not released/)
  await releaseAssessmentResults.run(call('faculty', { testId: 'exam' }))
  const result = await getMyStudentTestResult.run(student())
  assert.equal(result.marksObtained, 70)
  assert.deepEqual(result.questionResults, [])
  assert.deepEqual(result.sectionScores, [])
})

test('simultaneous expiry and submit preserve one job; compiler failure hands the actual marks to faculty', async () => {
  const store = setup()
  const end = Timestamp.fromMillis(Date.now() - 30_000)
  store.seed('studentAssessments', [{ id: 'exam_s1', collegeId, testId: 'exam', studentId: 's1', status: 'in_progress',
    startedAt: early, endsAt: end, autoSubmitAt: end, answers: [answer], totalMarks: 100 }])
  await Promise.all([
    submitMyStudentTest.run(student({ answers: { code: answer } })),
    autoSubmitExpiredStudentTests.run({} as never),
  ])
  const jobs = await store.db.collection('codingJudgeJobs').get()
  assert.equal(jobs.size, 1)
  delete process.env.JUDGE0_API_URL
  await judgeCodingSubmissions.run({ data: jobs.docs[0] } as never)
  const ref = store.db.doc('studentAssessments/exam_s1')
  const attempt = (await ref.get()).data()!
  assert.equal(attempt.status, 'submitted')
  assert.equal(attempt.judgeStatus, 'failed')
  assert.equal(attempt.manualGradeableMax, 100)
  assert.equal(attempt.needsManualGrading, true)
  await gradeStudentAssessmentSubmission.run(call('faculty', {
    studentAssessmentId: 'exam_s1', manualScore: 95, manualMarks: [{ questionId: 'code', marks: 95 }],
  }))
  assert.equal((await ref.get()).data()?.marksObtained, 95)
  await judgeCodingSubmissions.run({ data: jobs.docs[0] } as never)
  assert.equal((await ref.get()).data()?.marksObtained, 95)
})

test('preflight checks the saved release policy and rejects malformed paper data', async () => {
  const store = setup()
  for (const override of [
    { delivery: { candidateReport: { enabled: true, show: [], when: 'manual' } } },
    { sections: [null] }, { sections: [{ questions: [{ ...code, marks: 0 }] }] },
    { sections: [{ questions: [{ ...code, marks: undefined }] }] }, { totalQuestions: 2 },
    { sections: [], linkedQuestionIds: ['different'] },
  ]) {
    store.seed('papers', [{ id: 'paper', collegeId, status: 'approved', sections: [{ questions: [code] }], ...override }])
    store.seed('questions', [{ ...code, id: 'different', collegeId: 'other' }])
    for (const fn of [checkPaperScheduling, scheduleAssessmentTest]) {
      await assert.rejects(fn.run(call('faculty', schedule)), { code: 'failed-precondition' })
    }
  }
})

// Independent reference programs. Never execute arbitrary answer text in tests.
function reference(key: string, stdin: string): string {
  const [, array, target] = stdin.split('\n')
  if (key === 'cse-v3-reverse-array') return array.split(' ').reverse().join(' ')
  if (key === 'cse-v3-palindrome') return stdin === [...stdin].reverse().join('') ? 'YES' : 'NO'
  if (key === 'cse-v3-two-sum') {
    const nums = array.split(' ').map(Number)
    const pairs = nums.flatMap((n, i) => nums.map((m, j) => i < j && n + m === Number(target) ? `${i} ${j}` : '').filter(Boolean))
    assert.equal(pairs.length, 1)
    return pairs[0]
  }
  if (key === 'cse-v3-brackets') {
    let text = stdin
    for (;;) {
      const next = text.replace(/\(\)|\[\]|\{\}/g, '')
      if (next === text) return next ? 'NO' : 'YES'
      text = next
    }
  }
  assert.equal(key, 'cse-v3-longest-unique')
  let length = 0
  for (let i = 0; i < stdin.length; i++) {
    const chars = new Set<string>()
    for (const c of stdin.slice(i)) {
      if (chars.has(c)) break
      chars.add(c)
    }
    length = Math.max(length, chars.size)
  }
  return String(length)
}

test('CSE CSV → actual duplicate/persistence adapter → schedule → player → judge → released result', async (t) => {
  const cwd = resolve(__dirname, '../..')
  const paper = JSON.parse(execFileSync(process.execPath, [
    '--import', './scripts/raw-asset-hooks.mjs', '--import', './functions/node_modules/tsx/dist/loader.mjs',
    'functions/test/helpers/cse-paper.mjs',
  ], { cwd, encoding: 'utf8' }))
  assert.equal(paper.testStatus, 'ready')
  assert.deepEqual([paper.totalQuestions, paper.totalMarks, paper.duration], [85, 230, 150])
  assert.equal(JSON.stringify(paper).includes('testCases'), false)
  const guide = readFileSync(resolve(cwd, 'docs/assessments/CSE_PRE_ASSESSMENT_85Q.md'), 'utf8').split('## Answer Key')[1]
  const keys = new Map([...guide.matchAll(/\| (\d+) \| ([A-D]) \(/g)].map(([, n, letter]) => [Number(n), letter]))
  assert.equal(keys.size, 80)
  const store = setup()
  store.seed('papers', [paper])
  const data = { ...schedule, targetSections: [section] }
  assert.equal((await checkPaperScheduling.run(call('faculty', data))).questionCount, 85)
  const { id } = await scheduleAssessmentTest.run(call('faculty', data))
  const exam = store.db.doc(`scheduledTests/${id}`)
  const frozen = (await exam.get()).data()!
  assert.equal(frozen.totalMarks, 230)
  assert.equal(frozen.maxTabSwitches, 3)
  assert.equal(frozen.instructions, paper.instructions)
  const bank = await exam.collection('assessmentQuestions').orderBy('order').get()
  assert.equal(bank.size, 85)
  const answers: Record<string, unknown> = {}
  for (const [index, doc] of bank.docs.entries()) {
    const q = doc.data() as any
    if (index < 80) {
      const key = keys.get(index + 1)
      assert.deepEqual(q.options.filter((opt: any) => opt.isCorrect).map((opt: any) => opt.id), [key])
      answers[doc.id] = { selectedOptionId: key }
    } else {
      assert.equal(q.marks, [20, 20, 30, 30, 50][index - 80])
      for (const item of [...q.coding.sampleCases, ...q.coding.testCases]) {
        assert.equal(reference(q.questionId, item.stdin), item.expectedOutput)
        assert.notEqual('wrong', item.expectedOutput)
      }
      answers[doc.id] = { coding: { code: q.questionId, language: 'python' } }
    }
  }
  await publishAssessmentTest.run(call('faculty', { testId: id }))
  const request = student({ testId: id })
  await startMyStudentTest.run(request)
  const active = await getMyActiveStudentTest.run(request)
  assert.doesNotMatch(JSON.stringify(active), /"(testCases|isCorrect|correctAnswer)"/)
  await submitMyStudentTest.run(student({ testId: id, answers }))
  const jobs = await store.db.collection('codingJudgeJobs').get()
  assert.equal(jobs.size, 1)
  let cases = 0
  process.env.JUDGE0_API_URL = 'https://runner.invalid'
  process.env.JUDGE0_API_KEY = 'synthetic'
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/languages')) return Response.json([{ id: 71, name: 'Python (3.11.0)' }])
    cases++
    const body = JSON.parse(String(init.body))
    return Response.json({ token: 'demo', status_id: 3, stdout: reference(body.source_code, body.stdin) })
  })
  const event = { data: jobs.docs[0] } as never
  await judgeCodingSubmissions.run(event)
  await judgeCodingSubmissions.run(event)
  assert.equal(cases, Object.values(rubrics).flat().length)
  await assert.rejects(getMyStudentTestResult.run(request), /not released/)
  await exam.update({ resultPublishDate: early, endDateTime: early })
  const result = await getMyStudentTestResult.run(request)
  assert.equal(result.marksObtained, 230)
  assert.equal(result.percentage, 100)
  assert.equal(result.questionResults.length, 85)
  assert.doesNotMatch(JSON.stringify(result), /"(stdin|expectedOutput|testCases)"/)
})
