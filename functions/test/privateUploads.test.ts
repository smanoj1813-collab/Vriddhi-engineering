import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { demoStore } from './helpers/demoStore'
import { getStorage } from 'firebase-admin/storage'
import { Timestamp } from 'firebase-admin/firestore'
import { uploadPrivateFile, getFeeProofDownload } from '../src/privateUploads'
import {
  beginMyAssignmentSubmission, cancelMyAssignmentSubmission, finalizeMyAssignmentSubmission,
  cleanupExpiredAssignmentSubmissionDrafts,
} from '../src/studentPortal'

const collegeId = 'college'
const call = (role: string, data: object, tenant = collegeId) => ({ auth: { uid: role, token: { role, collegeId: tenant } }, data }) as never
const pdf = Buffer.from('%PDF-demo')
const upload = { kind: 'assignment', assignmentId: 'assignment', slot: 0, contentType: 'application/pdf', data: pdf.toString('base64') }
const proof = { kind: 'fee-proof', collegeId, paymentId: 'fee', contentType: 'image/png', data: Buffer.from('89504e470d0a1a0a', 'hex').toString('base64') }
function setup(t: TestContext) {
  const store = demoStore()
  store.seed('users', ['faculty', 'student', 'accounts', 'principal'].map((role) => ({ id: role, role, collegeId, studentDocId: role === 'student' ? 's' : '' })))
  store.seed('students', [{ id: 's', userId: 'student', collegeId }])
  store.seed('assignments', [{ id: 'assignment', targetType: 'specific', studentIds: ['s'], status: 'published', collegeId }])
  store.seed('colleges/college/feePayments', [{ id: 'fee', studentId: 's' }, { id: 'other', studentId: 'other' }])
  const files = new Map<string, object>()
  t.mock.method(getStorage(), 'bucket', () => ({
    file: (path: string) => ({
      save: async (data: Buffer, options: any) => {
        assert.equal(options.preconditionOpts.ifGenerationMatch, 0)
        if (files.has(path)) throw new Error('Already exists')
        files.set(path, { size: data.length, ...options.metadata })
      },
      getSignedUrl: async ({ expires }: { expires: number }) => {
        assert.ok(expires - Date.now() <= 300_000)
        return ['temporary-link']
      },
      getMetadata: async () => [files.get(path)],
    }),
    deleteFiles: async ({ prefix }: { prefix: string }) => {
      for (const path of files.keys()) if (path.startsWith(prefix)) files.delete(path)
    },
  }))
  return { db: store.db, files }
}

test('assignment: bind immutable slots to the live owner, check bytes at finalization and lock completed files', async (t) => {
  const { db, files } = setup(t)
  const assignmentId = 'assignment'
  const { sessionId } = await beginMyAssignmentSubmission.run(call('student', { assignmentId }))
  const send = (override = {}) => uploadPrivateFile.run(call('student', { ...upload, sessionId, ...override }))
  await assert.rejects(send({ slot: 10 }))
  await assert.rejects(send({ assignmentId: 'other' }))
  await assert.rejects(send({ contentType: 'image/svg+xml' }))
  await assert.rejects(send({ data: Buffer.from('not a pdf').toString('base64') }))
  await assert.rejects(send({ data: 'x'.repeat(14_000_000) }))
  await assert.rejects(uploadPrivateFile.run(call('student', { ...upload, sessionId }, 'different')))
  await assert.rejects(uploadPrivateFile.run(call('faculty', { ...upload, sessionId })))
  assert.equal(files.size, 0)
  const { storagePath } = await send()
  assert.equal(storagePath, `assignment-submissions/s/assignment/${sessionId}/0`)
  await assert.rejects(send(), /Already exists/)
  const finalize = (size: number) => finalizeMyAssignmentSubmission.run(call('student', {
    assignmentId, sessionId, files: [{ storagePath, name: 'demo.pdf', size, contentType: upload.contentType }],
  }))
  await assert.rejects(finalize(1))
  await finalize(pdf.length)
  await assert.rejects(send({ slot: 1 }))
  await assert.rejects(cancelMyAssignmentSubmission.run(call('student', { sessionId })))
  assert.equal(files.size, 1)
  assert.equal((await db.doc('submissions/assignment_s').get()).data()?.collegeId, collegeId)
})

test('expired draft refuses uploads and cleanup removes only the expired prefix', async (t) => {
  const { db, files } = setup(t)
  const { sessionId } = await beginMyAssignmentSubmission.run(call('student', upload))
  await uploadPrivateFile.run(call('student', { ...upload, sessionId }))
  files.set('unrelated', {})
  await db.doc(`assignmentSubmissionDrafts/${sessionId}`).update({ expiresAt: Timestamp.fromMillis(1) })
  await assert.rejects(uploadPrivateFile.run(call('student', { ...upload, sessionId, slot: 1 })))
  await cleanupExpiredAssignmentSubmissionDrafts.run({} as never)
  assert.deepEqual([...files.keys()], ['unrelated'])
})

test('fee proof: owner and finance only, scoped file path and expiring signed read', async (t) => {
  setup(t)
  for (const role of ['accounts', 'principal', 'student']) {
    const { storagePath } = await uploadPrivateFile.run(call(role, proof))
    assert.match(storagePath, /^colleges\/college\/fee-proofs\/fee\//)
    const read = { paymentId: 'fee', storagePath }
    assert.equal((await getFeeProofDownload.run(call(role, read))).url, 'temporary-link')
    await assert.rejects(getFeeProofDownload.run(call('faculty', read)))
    await assert.rejects(getFeeProofDownload.run(call('student', { ...read, paymentId: 'other' })))
  }
  await assert.rejects(uploadPrivateFile.run(call('student', { ...proof, paymentId: 'other' })))
  await assert.rejects(uploadPrivateFile.run(call('accounts', { ...proof, collegeId: 'other' })))
  await assert.rejects(uploadPrivateFile.run(call('faculty', proof)))
  await assert.rejects(uploadPrivateFile.run(call('accounts', { ...proof, contentType: 'application/pdf' })))
})
