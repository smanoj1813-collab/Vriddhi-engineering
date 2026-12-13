// Storage rules cannot authorize a draft in our *named* Firestore database.
// Proxy one bounded file per request; never issue a reusable write URL or a
// permanent download token. The caller does not choose an object path.
import { randomUUID } from 'node:crypto'
import { getStorage } from 'firebase-admin/storage'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { db } from './config/firebase'
import { loadOwnedPayment } from './payments'
import { assertAssignmentsEnabled } from './collegeModules'
import { getAssignmentForStudent, resolveStudentIdentity } from './studentPortal'

const MB = 1024 * 1024
const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const assignmentTypes = [...imageTypes, 'text/plain', 'application/pdf', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document']

function invalid(message: string): never {
  throw new HttpsError('invalid-argument', message)
}

function fileBytes(input: unknown, type: string, proof: boolean): Buffer {
  const limit = (proof ? 5 : 10) * MB
  if (!(proof ? imageTypes : assignmentTypes).includes(type)) invalid('Unsupported file type')
  if (typeof input !== 'string' || !input || input.length > 4 * Math.ceil(limit / 3)) invalid('Invalid file size')
  const bytes = Buffer.from(input, 'base64')
  if (!bytes.length || bytes.length > limit || bytes.toString('base64') !== input) invalid('Invalid file data')
  const begins = (header: string) => bytes.subarray(0, header.length).toString('latin1') === header
  const matches = type === 'image/png' ? begins('\x89PNG\r\n\x1a\n')
    : type === 'image/jpeg' ? begins('\xff\xd8\xff')
      : type === 'image/gif' ? begins('GIF89a') || begins('GIF87a')
        : type === 'image/webp' ? begins('RIFF') && bytes.subarray(8, 12).toString() === 'WEBP'
          : type === 'application/pdf' ? begins('%PDF-')
            : type === 'application/msword' ? begins('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1')
              : type === 'text/plain' ? !bytes.includes(0) : begins('PK\x03\x04')
  if (!matches) invalid('The file does not match its declared type')
  return bytes
}

export const uploadPrivateFile = onCall(
  { region: 'asia-south1', memory: '512MiB', timeoutSeconds: 90, concurrency: 1 },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in before uploading')
    const { uid, token } = request.auth
    const { kind, contentType, data, sessionId, assignmentId, slot, collegeId, paymentId } = request.data || {}
    const proof = kind === 'fee-proof'
    const bytes = fileBytes(data, contentType, proof)
    let storagePath: string
    if (proof) {
      await loadOwnedPayment(request, collegeId, paymentId)
      storagePath = `colleges/${collegeId}/fee-proofs/${paymentId}/${randomUUID()}`
    } else if (kind === 'assignment') {
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)
          || typeof assignmentId !== 'string' || !Number.isInteger(slot) || slot < 0 || slot >= 10) {
        invalid('Invalid upload session or file number')
      }
      const student = await resolveStudentIdentity(uid, token)
      await assertAssignmentsEnabled(student.collegeId)
      await getAssignmentForStudent(assignmentId, student, ['published', 'ongoing'])
      const draft = (await db.collection('assignmentSubmissionDrafts').doc(sessionId).get()).data()
      if (!draft || draft.status !== 'uploading' || draft.collegeId !== student.collegeId
          || draft.studentUid !== uid || draft.studentId !== student.studentId || draft.assignmentId !== assignmentId
          || !(draft.expiresAt?.toMillis() > Date.now())) {
        throw new HttpsError('failed-precondition', 'Submission upload session is invalid or expired')
      }
      storagePath = `assignment-submissions/${student.studentId}/${assignmentId}/${sessionId}/${slot}`
    } else invalid('Invalid upload purpose')

    const object = getStorage().bucket().file(storagePath)
    await object.save(bytes, {
      resumable: false, preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { contentType, cacheControl: 'private, no-store', contentDisposition: 'attachment', metadata: { uid } },
    })
    if (!proof) {
      const draft = (await db.collection('assignmentSubmissionDrafts').doc(sessionId).get()).data()
      // Cancellation may have cleaned the prefix while a save was in flight.
      if (draft?.status !== 'uploading' || !(draft.expiresAt?.toMillis() > Date.now())) {
        if (draft?.status !== 'completed') await object.delete({ ignoreNotFound: true })
        throw new HttpsError('failed-precondition', 'Upload session ended')
      }
    }
    return { storagePath }
  },
)

export const getFeeProofDownload = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to view a proof')
  const { paymentId, storagePath } = request.data || {}
  const match = typeof storagePath === 'string'
    && /^colleges\/([\w-]+)\/fee-proofs\/([\w-]+)\/[a-f0-9-]{36}$/.exec(storagePath)
  if (!match || match[2] !== paymentId) invalid('Invalid fee proof path')
  await loadOwnedPayment(request, match[1], paymentId)
  const [url] = await getStorage().bucket().file(storagePath).getSignedUrl({
    action: 'read', expires: Date.now() + 5 * 60_000, responseDisposition: 'inline',
  })
  return { url }
})
