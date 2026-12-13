import { httpsCallable } from 'firebase/functions'
import { functions } from '@/Firebase/config'

type Destination =
  | { kind: 'assignment'; assignmentId: string; sessionId: string; slot: number }
  | { kind: 'fee-proof'; collegeId: string; paymentId: string }

/** One file at a time: even a 10 MiB assignment is below the v2 request cap. */
export async function uploadPrivateFile(file: File, destination: Destination): Promise<string> {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read the selected file.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(file)
  })
  const upload = httpsCallable<Destination & { data: string; contentType: string }, { storagePath: string }>(
    functions, 'uploadPrivateFile', { timeout: 90_000 },
  )
  return (await upload({ ...destination, data, contentType: file.type })).data.storagePath
}
