// functions/test/studentImportCohort.test.ts
// ─── Student import: the cohort fields a row must carry ─────────────────────
//
// `bulkCreateStudentAccounts` used to require only a name and an email, and
// defaulted a missing semester to 1. A college imported 343 students that way:
// every row succeeded, and every roster, curriculum mapping and timetable
// missed them, because the profiles carried no department (the `branch`),
// batch or division and all sat in semester 1. The import result said
// "created", so nothing pointed at the file.
//
// These cases pin the per-row rule that replaced it: a row that cannot be
// placed in a class is rejected WITH the reason, so the operator fixes the CSV
// instead of hunting through Firestore.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { validateStudentCohortRow } from '../src/studentAuth.ts'

describe('validateStudentCohortRow', () => {
  const complete = { department: 'BBA', batch: '2027', division: 'C', semester: '3' }

  it('accepts a row that names the whole class', () => {
    assert.equal(validateStudentCohortRow(complete), null)
    assert.equal(validateStudentCohortRow({ ...complete, semester: 3 }), null)
    assert.equal(validateStudentCohortRow({ ...complete, batch: 2027 }), null)
    assert.equal(validateStudentCohortRow({ ...complete, division: ' c ' }), null)
    // Semester 1 is a real semester, not a sentinel (see the next test).
    assert.equal(validateStudentCohortRow({ ...complete, semester: '1' }), null)
    assert.equal(validateStudentCohortRow({ ...complete, semester: '12' }), null)
  })

  it('rejects a row with no semester instead of defaulting it to 1', () => {
    // This is the exact trap: `normalizeSemester(undefined)` returned 1, so
    // the row imported and the student was invisible to every semester-3 and
    // semester-4 mapping.
    assert.match(validateStudentCohortRow({ ...complete, semester: undefined }) ?? '', /Missing semester/i)
    assert.match(validateStudentCohortRow({ ...complete, semester: '' }) ?? '', /Missing semester/i)
    assert.match(validateStudentCohortRow({ ...complete, semester: '   ' }) ?? '', /Missing semester/i)
  })

  it('rejects a semester outside 1–12 with the offending value quoted', () => {
    assert.match(validateStudentCohortRow({ ...complete, semester: '0' }) ?? '', /Invalid semester "0"/)
    assert.match(validateStudentCohortRow({ ...complete, semester: '13' }) ?? '', /Invalid semester "13"/)
    assert.match(validateStudentCohortRow({ ...complete, semester: 'three' }) ?? '', /Invalid semester "three"/)
    assert.match(validateStudentCohortRow({ ...complete, semester: '2.5' }) ?? '', /Invalid semester "2\.5"/)
  })

  it('rejects a row missing department (the profile branch)', () => {
    // `department` is what the student profile calls `branch`, and every
    // roster compares it against the class's branch.
    const message = validateStudentCohortRow({ ...complete, department: undefined })
    assert.match(message ?? '', /Missing department\/branch/i)
  })

  it('rejects a row missing batch — the cohort key the mappings use', () => {
    assert.match(validateStudentCohortRow({ ...complete, batch: '' }) ?? '', /Missing batch/i)
    assert.match(validateStudentCohortRow({ ...complete, batch: undefined }) ?? '', /Missing batch/i)
  })

  it('rejects a row missing division', () => {
    assert.match(validateStudentCohortRow({ ...complete, division: '' }) ?? '', /Missing division/i)
    assert.match(validateStudentCohortRow({ ...complete, division: undefined }) ?? '', /Missing division/i)
  })
})

import { demoStore } from './helpers/demoStore'
import { getAuth } from 'firebase-admin/auth'
import { bulkCreateStudentAccounts } from '../src/studentAuth'

describe('bulkCreateStudentAccounts (real handler, synthetic Auth and database)', () => {
  const row = { regNo: 'R1', name: 'Fixture', email: 'student@example.invalid', department: '5', batch: '2026', semester: 3, division: 'A' }
  const collegeId = 'college-a'
  const request = (students = [row], deliveryMode = 'reset-email') => bulkCreateStudentAccounts.run({
    auth: { uid: 'operator', token: { role: 'superadmin' } }, data: { collegeId, students, deliveryMode },
  } as never)

  function fixture() {
    const store = demoStore()
    store.seed('colleges', [{ id: collegeId, code: 'A' }])
    store.seed('branches', [{ id: '5', branchId: 5, name: 'CSE' }])
    store.seed('users', [{ id: 'operator', role: 'superadmin' }])
    const accounts = new Map<string, { uid: string; email: string; customClaims: Record<string, unknown> }>()
    const writes: string[] = []
    let serial = 0
    Object.assign(getAuth(), {
      getUserByEmail: async (email: string) => {
        const record = [...accounts.values()].find((a) => a.email === email)
        if (record) return record
        throw Object.assign(new Error('Not found'), { code: 'auth/user-not-found' })
      },
      createUser: async ({ email }: { email: string }) => {
        if ([...accounts.values()].some((a) => a.email === email)) throw Object.assign(new Error('Exists'), { code: 'auth/email-already-exists' })
        const uid = `new-${++serial}`
        writes.push(`create:${uid}`)
        accounts.set(uid, { uid, email, customClaims: {} })
        return accounts.get(uid)
      },
      updateUser: async () => { writes.push('unexpected-update') },
      getUser: async (uid: string) => accounts.get(uid),
      setCustomUserClaims: async (uid: string, claims: Record<string, unknown>) => {
        writes.push(`claims:${uid}`)
        accounts.get(uid)!.customClaims = claims
      },
      deleteUser: async (uid: string) => { writes.push(`delete:${uid}`); accounts.delete(uid) },
      generatePasswordResetLink: async () => 'https://example.invalid/reset',
    })
    return { store, accounts, writes }
  }

  it('never reclaims staff, another tenant, an Auth-only orphan or an ambiguous profile', async () => {
    for (const role of ['faculty', 'student', 'superadmin', 'unknown']) {
      const { store, accounts, writes } = fixture()
      const original = { uid: 'original', email: row.email, customClaims: { role, collegeId: role === 'student' ? 'other' : collegeId } }
      if (role !== 'unknown') accounts.set(original.uid, original)
      if (role !== 'student') await store.db.doc('users/original').set({ role, collegeId, email: row.email })
      const result = await request()
      assert.equal(result.failed, 1)
      assert.equal(result.reclaimed, 0)
      assert.deepEqual(writes, [])
      assert.equal((await store.db.collection('students').get()).size, 0)
    }
  })

  it('validates the registry, registration and semester before Auth writes', async () => {
    const { writes } = fixture()
    const result = await request([{ ...row, department: 'unknown' }, { ...row, regNo: '' }, { ...row, semester: 0 }])
    assert.equal(result.failed, 3)
    assert.deepEqual(writes, [])
  })

  it('mirrors the full cohort, never stores credentials and refuses a repeated import', async () => {
    const { store, accounts } = fixture()
    const result = await request([row], 'temp-password')
    assert.equal(result.created, 1)
    const { uid, studentDocId, password } = result.students[0]
    assert.ok(uid && password && accounts.get(uid)?.customClaims.mustChangePassword)
    for (const path of [`users/${uid}`, `students/${studentDocId}`, `colleges/${collegeId}/students/R1`]) {
      const data = (await store.db.doc(path).get()).data()!
      assert.deepEqual([data.branch, data.branchId, data.department, data.semester, data.division], ['CSE', 5, 'CSE', 3, 'A'])
      assert.equal(JSON.stringify(data).includes(password), false)
    }
    assert.equal((await request()).failed, 1)
    assert.equal(accounts.size, 1)
  })

  it('two registrations racing for the same key have one winner; only the losing new UID rolls back', async () => {
    const { store, accounts } = fixture()
    const results = await Promise.all([request(), request([{ ...row, email: 'another@example.invalid' }])])
    assert.deepEqual(results.map((r) => r.created).sort(), [0, 1])
    assert.equal(accounts.size, 1)
    const roster = await store.db.collection('students').get()
    assert.equal(roster.size, 1)
    assert.equal(roster.docs[0].data().userId, [...accounts.keys()][0])
  })

  it('reports delivery failure separately and preserves a committed account for a reset retry', async () => {
    const { accounts } = fixture()
    getAuth().generatePasswordResetLink = async () => { throw new Error('Unavailable') }
    const result = await request()
    assert.equal(result.success, false)
    assert.equal(result.created, 1)
    assert.equal(result.students[0].delivery, 'none')
    assert.equal(result.students[0].password, undefined)
    assert.match(result.warnings?.[0] || '', /Retry password reset/)
    assert.equal(accounts.size, 1)
  })
})
