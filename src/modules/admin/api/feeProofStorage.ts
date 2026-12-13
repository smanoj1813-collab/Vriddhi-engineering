import { httpsCallable } from 'firebase/functions'
import { functions } from '@/Firebase/config'
import { uploadPrivateFile } from '@/shared/api/privateUploads'
import { validateProofFile } from '../utils/feeProof'

export { feeProofPath, proofObjectName, validateProofFile } from '../utils/feeProof'

/** Uploads a payment screenshot to the tenant's fee-proofs folder; returns a private path, never a permanent download URL. */
export async function uploadPaymentProof(
  collegeId: string,
  paymentId: string,
  file: File,
): Promise<string> {
  const invalid = validateProofFile(file)
  if (invalid) throw new Error(invalid)
  if (!collegeId || !paymentId) {
    throw new Error('Missing college or fee record to attach the screenshot to.')
  }
  return uploadPrivateFile(file, { kind: 'fee-proof', collegeId, paymentId })
}

export async function getFeeProofUrl(paymentId: string, storagePath: string): Promise<string> {
  // Legacy links remain displayable only for the configured Firebase bucket.
  const bucket = functions.app.options.storageBucket
  if (bucket && storagePath.startsWith(`https://firebasestorage.googleapis.com/v0/b/${bucket}/o/`)) return storagePath
  const getUrl = httpsCallable<{ storagePath: string; paymentId: string }, { url: string }>(functions, 'getFeeProofDownload')
  return (await getUrl({ paymentId, storagePath })).data.url
}
