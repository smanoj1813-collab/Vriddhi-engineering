import { HttpsError } from 'firebase-functions/v2/https'
import { getApp } from 'firebase-admin/app'

// The Admin SDK's UserRecord omits passwordUpdatedAt. tokensValidAfterTime is
// NOT proof of a password change: revocation alone advances it. Fetch only
// this account's metadata from Identity Toolkit, never the new credential.
export async function readPasswordUpdateTime(uid: string): Promise<number> {
  const { projectId, credential } = getApp().options
  const project = projectId || process.env.GCLOUD_PROJECT
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST
  if (!project || !credential || (emulator && !/^(127\.0\.0\.1|localhost):\d+$/.test(emulator))) {
    throw new HttpsError('failed-precondition', 'Password change verification unavailable')
  }
  const origin = emulator ? `http://${emulator}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com'
  try {
    const token = emulator ? 'owner' : (await credential.getAccessToken()).access_token
    const response = await fetch(`${origin}/v1/projects/${encodeURIComponent(project)}/accounts:lookup`, {
      method: 'POST', signal: AbortSignal.timeout(8000), redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: [uid] }),
    })
    if (response.ok) {
      const { users } = await response.json() as { users?: Array<{ localId: string; passwordUpdatedAt: number; disabled?: boolean }> }
      const user = users?.[0]
      const updated = Number(user?.passwordUpdatedAt)
      if (user?.localId === uid && !user.disabled && Number.isFinite(updated) && updated > 0) return updated
    }
  } catch {
    // Never log access tokens or account lookup responses.
  }
  throw new HttpsError('unavailable', 'Cannot verify the password change. Retry or contact your administrator.')
}

/**
 * Pure decision for the confirm step of the two-step rotation proof.
 *
 * `previous` is the `passwordUpdatedAt` captured by `prepare`, `updated` the
 * same field read after the browser called updatePassword. A password change
 * is proven ONLY when the provider's timestamp moved forward into the
 * challenge window:
 *
 *  - a revocation of refresh tokens advances `tokensValidAfterTime`, never
 *    this field, so signing out everywhere is not a password change;
 *  - an unchanged timestamp is "nothing happened" (a stale challenge, a
 *    failed updatePassword, or a client that only refreshed its token);
 *  - a timestamp outside [issuedAt, now + tolerance] belongs to a different
 *    rotation (an older one, or one still in flight), so it must not clear
 *    the flag under this challenge.
 *
 * Tolerance covers clock skew between this runtime and Identity Toolkit; it is
 * deliberately small (5s) because the window is only ever used to prove that
 * the change happened DURING the challenge, not merely after it.
 */
export function passwordChangeProven(input: {
  previous: number
  updated: number
  issuedAt: number
  now: number
  toleranceMs?: number
}): boolean {
  const tolerance = input.toleranceMs ?? 5000
  if (!Number.isFinite(input.previous) || !Number.isFinite(input.updated)) return false
  if (!(input.updated > input.previous)) return false
  if (!(input.updated >= input.issuedAt)) return false
  return input.updated <= input.now + tolerance
}

/** A prepared challenge is usable only inside its own window. */
export function challengeUsable(
  challenge: { issuedAt?: unknown; expiresAt?: unknown } | null | undefined,
  now: number,
): boolean {
  if (!challenge) return false
  const issuedAt = Number(challenge.issuedAt)
  const expiresAt = Number(challenge.expiresAt)
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) return false
  return now > issuedAt && now < expiresAt
}
