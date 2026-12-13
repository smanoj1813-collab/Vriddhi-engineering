import { challengeUsable, passwordChangeProven, readPasswordUpdateTime } from './credentialRotation'
import { getFirestore } from 'firebase-admin/firestore';
import { getApps, initializeApp } from 'firebase-admin/app';
if (!getApps().length) initializeApp();
// functions/src/accountManagement.ts
// Server-side account administration that the client cannot do safely:
// resetting a Firebase Auth password. The client has no Admin SDK, so the old
// resetFacultyPassword() only wrote a new password string into the Firestore
// profile doc — which never changed the actual Auth credential, so the user
// could not log in with it. This callable performs the real Auth update.
//
// Security model:
//   - Authorization is decided from the CALLER's custom claims / superadmins
//     doc (never from client-writable profile fields).
//   - A superadmin may reset any account; a college admin/HOD/principal may
//     only reset accounts that belong to their own college.
//   - The new temporary password is returned to the caller exactly once and is
//     NEVER persisted to Firestore (profile docs are readable by other staff
//     in the same college, so storing plaintext passwords there would be a
//     credential leak).

import { onCall, HttpsError } from 'firebase-functions/v2/https'
import * as admin from 'firebase-admin'
import {
  IDENTITY_API_VERSION,
  decideProfileAccount,
  generateRandomPassword as sharedGeneratePassword,
  normalizeEmail,
  normalizeRole,
  pickCollegeId,
  pickDepartment,
  secretFieldDeletes,
  stripMustChangePassword,
  verifyAuthAccount,
  verifyCaller,
  withoutDepartment,
} from './identityShared'
import * as logger from 'firebase-functions/logger'

const db = getFirestore(admin.app(), 'default')
const auth = admin.auth()

const COLLEGE_MANAGER_ROLES = ['admin', 'hod', 'principal']

// Profile collections that map 1:1 (or near) to a person and carry a uid.
const PROFILE_COLLECTIONS = ['faculty', 'students', 'admins', 'hods', 'mentors'] as const

const generateTemporaryPassword = sharedGeneratePassword

interface ResolvedTarget {
  uid: string
  email: string | null
  collegeId: string | null
}

/**
 * Resolve the target account from any of: an Auth uid, an email, or a profile
 * document (collection + id) that carries a uid.
 */
async function resolveTarget(input: {
  uid?: string
  email?: string
  collection?: string
  docId?: string
}): Promise<ResolvedTarget> {
  const email = input.email ? String(input.email).trim().toLowerCase() : null

  if (input.uid) {
    const record = await auth.getUser(String(input.uid))
    const claims = (record.customClaims || {}) as Record<string, unknown>
    return {
      uid: record.uid,
      email: record.email || email,
      collegeId: claims.collegeId ? String(claims.collegeId) : null,
    }
  }

  if (email) {
    const record = await auth.getUserByEmail(email)
    const claims = (record.customClaims || {}) as Record<string, unknown>
    return {
      uid: record.uid,
      email: record.email || email,
      collegeId: claims.collegeId ? String(claims.collegeId) : null,
    }
  }

  if (input.collection && input.docId) {
    const collection = String(input.collection)
    if (!PROFILE_COLLECTIONS.includes(collection as (typeof PROFILE_COLLECTIONS)[number])) {
      throw new HttpsError('invalid-argument', `Unsupported profile collection: ${collection}`)
    }
    const snap = await db.collection(collection).doc(String(input.docId)).get()
    if (!snap.exists) throw new HttpsError('not-found', 'Profile document not found')
    const data = snap.data() as Record<string, unknown>
    // Resolve the target the way the repair pass does: the email printed on the row
    // the operator clicked decides, and a `uid` field on the document is only ever a
    // hint. Trusting that field alone would let anyone who can edit a profile document
    // point it at a colleague's account and be handed a fresh password for it.
    const docEmail = typeof data.email === 'string' ? normalizeEmail(data.email) : null
    const docUid =
      typeof data.uid === 'string' && data.uid
        ? data.uid
        : typeof data.userId === 'string' && data.userId
          ? data.userId
          : null
    let emailUser: admin.auth.UserRecord | null = null
    let uidUser: admin.auth.UserRecord | null = null
    if (docEmail) {
      try {
        emailUser = await auth.getUserByEmail(docEmail)
      } catch (err: any) {
        if (err?.code !== 'auth/user-not-found') throw err
      }
    }
    if (docUid) {
      try {
        uidUser = await auth.getUser(docUid)
      } catch (err: any) {
        if (err?.code !== 'auth/user-not-found') throw err
      }
    }
    const decision = decideProfileAccount({
      profileEmail: docEmail,
      linkedUid: docUid,
      linkedUidExists: !!uidUser,
      emailUid: emailUser?.uid || null,
    })
    if (decision.kind === 'mismatch') {
      throw new HttpsError(
        'failed-precondition',
        `this ${collection} profile says ${decision.documentEmail}, but its stored uid resolves to ` +
          `${uidUser?.email || 'another account'}. Refusing to reset that account — repair the identity ` +
          'link first (Access Control → Identity repair), then retry.'
      )
    }
    if (decision.kind === 'no-account') {
      throw new HttpsError(
        'not-found',
        docEmail
          ? `no sign-in account exists for ${docEmail} yet — run Access Control → Identity repair to create it`
          : 'Profile document is not linked to an Auth account'
      )
    }
    const record = await auth.getUser(decision.kind === 'use-account' ? decision.uid : docUid!)
    const claims = (record.customClaims || {}) as Record<string, unknown>
    return {
      uid: record.uid,
      email: record.email || docEmail,
      collegeId: claims.collegeId
        ? String(claims.collegeId)
        : data.collegeId
          ? String(data.collegeId)
          : null,
    }
  }

  throw new HttpsError('invalid-argument', 'Provide a uid, an email, or collection + docId')
}

export const resetUserPassword = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 60 },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication required')

    const caller = await verifyCaller(request, ['superadmin', ...COLLEGE_MANAGER_ROLES])
    const target = await resolveTarget(request.data || {})

    const isSuperadmin = caller.role === 'superadmin'
    const isCollegeManager = COLLEGE_MANAGER_ROLES.includes(caller.role)
    if (!isSuperadmin && !(isCollegeManager && caller.collegeId && caller.collegeId === target.collegeId)) {
      throw new HttpsError(
        'permission-denied',
        'You can only reset passwords for accounts in your own college'
      )
    }
    // A non-superadmin must never reset a superadmin account.
    if (!isSuperadmin) {
      const targetClaims = (await auth.getUser(target.uid)).customClaims || {}
      if (String(targetClaims.role || '').toLowerCase() === 'superadmin') {
        throw new HttpsError('permission-denied', 'Only a superadmin can reset a superadmin password')
      }
    }

    const temporaryPassword = generateTemporaryPassword()
    await auth.updateUser(target.uid, { password: temporaryPassword })
    // Force the user to sign in again everywhere with the new credential.
    await auth.revokeRefreshTokens(target.uid)
    // Mark the credential as one-time so a change-password flow can prompt.
    await auth.setCustomUserClaims(target.uid, {
      ...((await auth.getUser(target.uid)).customClaims || {}),
      mustChangePassword: true,
    })

    try {
      await db.collection('logs').add({
        action: 'RESET_USER_PASSWORD',
        targetUid: target.uid,
        targetEmail: target.email,
        targetCollegeId: target.collegeId,
        performedBy: request.auth.uid,
        performerRole: caller.role,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
      })
    } catch (logError) {
      logger.error('[resetUserPassword] failed to write audit log', logError)
    }

    logger.info('[resetUserPassword] password reset', {
      targetUid: target.uid,
      by: request.auth.uid,
    })

    // Clear any legacy plaintext password kept on the target's profile documents.
    // After a rotation those fields are both stale and a leak: staff in the same
    // college can read these collections, and the presence of the field is what
    // kept the "open Firestore and copy the password" workflow alive.
    let secretsStripped = 0
    for (const collection of PROFILE_COLLECTIONS) {
      try {
        const snap = await db.collection(collection).where('uid', '==', target.uid).limit(5).get()
        for (const doc of snap.docs) {
          const deletes = secretFieldDeletes(doc.data() as Record<string, unknown>)
          if (!Object.keys(deletes).length) continue
          await doc.ref.update(deletes)
          secretsStripped += Object.keys(deletes).length
        }
      } catch {
        // Best effort: the credential itself has already been rotated.
      }
    }

    const verification = await verifyAuthAccount({ uid: target.uid, email: target.email || '' })

    return {
      apiVersion: IDENTITY_API_VERSION,
      success: true,
      uid: target.uid,
      email: target.email,
      temporaryPassword,
      authVerified: verification.ok,
      reauthenticateRequired: true,
      secretsStripped,
      // A reset link is the no-shared-secret alternative: hand this to the user
      // instead of a password whenever the mail template is configured.
      resetLink: target.email
        ? await auth.generatePasswordResetLink(target.email).catch(() => null)
        : null,
    }
  }
)

// Profile collections (in claim-resolution order) used to derive an account's
// role/college during the one-time claims backfill.
const BACKFILL_ROLE_COLLECTIONS: Array<{ name: string; role: string }> = [
  { name: 'admins', role: 'admin' },
  { name: 'faculty', role: 'faculty' },
  { name: 'hods', role: 'hod' },
  { name: 'mentors', role: 'mentor' },
  { name: 'students', role: 'student' },
]

/**
 * One-time migration: stamp role/collegeId custom claims on accounts that were
 * provisioned before claims were authoritative (so the claim-only rules don't
 * lock them out). Superadmin only. It only ever FILLS accounts that have no
 * existing role claim (never downgrades or overwrites), and the college is
 * taken from the tenant profile document.
 */
export const syncIdentityClaims = onCall(
  { region: 'asia-south1', memory: '512MiB', timeoutSeconds: 540, maxInstances: 3 },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication required')
    const caller = await verifyCaller(request, ['superadmin', ...COLLEGE_MANAGER_ROLES])
    if (caller.role !== 'superadmin') {
      throw new HttpsError('permission-denied', 'Only a superadmin can backfill claims')
    }

    let scanned = 0
    let updated = 0
    let skipped = 0
    const errors: string[] = []

    // Index every tenant profile doc by the uid it references.
    const profileByUid = new Map<string, { role: string; collegeId: string | null; department: string | null }>()
    for (const { name, defaultRole } of BACKFILL_ROLE_COLLECTIONS.map((c) => ({
      name: c.name,
      defaultRole: c.role,
    }))) {
      try {
        const snap = await db.collection(name).get()
        for (const doc of snap.docs) {
          const d = doc.data() as Record<string, unknown>
          const uid = typeof d.uid === 'string' ? d.uid : typeof d.userId === 'string' ? d.userId : null
          if (!uid || profileByUid.has(uid)) continue
          const role = String(d.role || defaultRole).toLowerCase()
          const collegeId = typeof d.collegeId === 'string' ? d.collegeId : null
          const department =
            typeof d.department === 'string' && d.department.trim() ? d.department.trim() : null
          profileByUid.set(uid, { role, collegeId, department })
        }
      } catch (err: any) {
        errors.push(`${name}: ${err?.message || err}`)
      }
    }

    let pageToken: string | undefined
    do {
      const page = await auth.listUsers(1000, pageToken)
      for (const record of page.users) {
        scanned++
        const claims = (record.customClaims || {}) as Record<string, unknown>
        if (claims.role) {
          // Already claimed — but a LEGACY SPELLING ('teacher', 'super admin')
          // is not readable by the rules, which compare the claim to the
          // canonical role literally. Re-stamp only the spelling; the
          // privilege level is unchanged, and an employee keeps its
          // assignment-driven claims untouched.
          const rawRole = String(claims.role)
          const canonical = normalizeRole(rawRole)
          if (canonical && canonical !== rawRole && canonical !== 'employee') {
            try {
              // Spread-and-override is right here (only the spelling changes),
              // but the department key is normalised on the way through: an
              // older grant may have written null, and the rules' `.trim()` on
              // a null errors, which denies.
              const storedDepartment = pickDepartment(claims)
              await auth.setCustomUserClaims(record.uid, {
                ...withoutDepartment(claims),
                role: canonical,
                ...(storedDepartment ? { department: storedDepartment } : {}),
              })
              await auth.revokeRefreshTokens(record.uid)
              updated++
            } catch (err: any) {
              errors.push(`claims(${record.uid}): ${err?.message || err}`)
            }
          } else {
            skipped++
          }
          continue
        }
        const profile = profileByUid.get(record.uid)
        // Superadmin accounts may only exist as a superadmins/{uid} doc.
        const isSuper = (await db.doc(`superadmins/${record.uid}`).get()).exists
        // A missing claim is ALSO how a deliberate revocation looks: a
        // suspended employee or a disabled account, an office account removed
        // from its roster, or a role withdrawn elsewhere. This backfill only
        // ever repairs accounts the admin already proved disabled nowhere —
        // it must never re-mint a privilege that was taken away. A live
        // identity (users/{uid}, matched role/college) keeps recovering
        // itself through syncMyIdentity, which checks the same anchors.
        const usersDoc = await db.doc(`users/${record.uid}`).get()
        const account = (usersDoc.data() || {}) as Record<string, unknown>
        const accountDisabled = record.disabled
          || account.disabled === true
          || ['disabled', 'inactive', 'suspended'].includes(String(account.status || ''))
          || account.employeeStatus === 'suspended'
          || (await db.doc(`platform_employees/${record.uid}`).get()).data()?.status === 'suspended'
        if (accountDisabled) {
          skipped++
          continue
        }
        const role = isSuper ? 'superadmin' : profile?.role
        if (!role) {
          skipped++
          continue
        }
        // Profiles can disagree with the accounts document. When users/{uid}
        // exists it IS the canonical identity (the same one syncMyIdentity
        // trusts), so a profile that names another role or college is a
        // stale import artifact and is skipped rather than re-granting it.
        const accountRole = normalizeRole(account.role)
        const accountCollege = pickCollegeId(account)
        if (usersDoc.exists && (accountRole !== normalizeRole(role)
            || (!isSuper && accountCollege && accountCollege !== profile?.collegeId))) {
          skipped++
          continue
        }
        const collegeId = isSuper ? claims.collegeId ?? null : profile?.collegeId ?? null
        // Re-stamp the department claim from the profile so identity repair
        // keeps admin/hod rules scoping intact (empty ⇒ college-wide).
        const department = usersDoc.exists
          ? (typeof account.department === 'string' && account.department.trim()
              ? account.department.trim()
              : null)
          : profile && typeof profile.department === 'string' && profile.department.trim()
            ? profile.department.trim()
            : null
        try {
          // MERGE onto the claims that are already there. This branch runs for
          // accounts with no ROLE claim, not for accounts with no claims: they
          // can still carry mustChangePassword, employeeStatus or grants, and
          // replacing the object wholesale silently dropped them (a forced
          // password rotation reported as "repair" and was never demanded).
          // `department` is omitted rather than nulled for the same reason the
          // writers do it: a JSON null is not the rules' `get()` default.
          await auth.setCustomUserClaims(record.uid, {
            ...withoutDepartment(claims),
            role,
            collegeId,
            ...(department !== null ? { department } : {}),
          })
          updated++
        } catch (err: any) {
          errors.push(`claims(${record.uid}): ${err?.message || err}`)
        }
      }
      pageToken = page.pageToken
    } while (pageToken)

    try {
      await db.collection('logs').add({
        action: 'SYNC_IDENTITY_CLAIMS',
        performedBy: request.auth.uid,
        scanned,
        updated,
        skipped,
        errors,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
      })
    } catch (logError) {
      logger.error('[syncIdentityClaims] failed to write audit log', logError)
    }

    return {
      apiVersion: IDENTITY_API_VERSION,
      success: errors.length === 0,
      scanned,
      updated,
      skipped,
      errors,
      reauthenticateRequired: updated > 0,
    }
  }
)

// Pure claim surgery lives in identityShared (import-safe for unit tests);
// re-exported here so the callable and its consumers share one spelling.
export { stripMustChangePassword } from './identityShared'

/**
 * Two-step self-service proof. The user reauthenticates and prepares a
 * short-lived challenge. After updatePassword, a successful provider lookup
 * must show an actual password update during that window. Client assertions,
 * token refreshes, session storage, and credential revocation do not suffice.
 */
export const clearMyMustChangePassword = onCall(
  { region: 'asia-south1', memory: '256MiB', timeoutSeconds: 30 },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication required')
    const uid = request.auth.uid

    const record = await auth.getUser(uid)
    const claims = (record.customClaims || {}) as Record<string, unknown>
    if (claims.mustChangePassword !== true) {
      return { ok: true, uid, cleared: false }
    }

    const signedIn = Number(request.auth.token.auth_time) * 1000
    const now = Date.now()
    if (record.disabled || !signedIn || signedIn > now + 5000 || now - signedIn > 600_000) {
      throw new HttpsError('failed-precondition', 'Reauthenticate before changing your temporary password')
    }
    const ref = db.collection('credentialRotationChallenges').doc(uid)
    if (request.data?.step === 'prepare') {
      const previous = await readPasswordUpdateTime(uid)
      await ref.set({ previous, issuedAt: now, expiresAt: now + 600_000 })
      return { ok: true, prepared: true, cleared: false }
    }
    const challenge = (await ref.get()).data()
    // Typed as possibly-absent: without a prepared document there is nothing
    // to compare against, and `challengeUsable` is total on undefined.
    if (request.data?.step !== 'confirm' || !challenge || !challengeUsable(challenge, now)) {
      throw new HttpsError('failed-precondition', 'Password rotation was not prepared or has expired')
    }
    const updated = await readPasswordUpdateTime(uid)
    if (!passwordChangeProven({
      previous: Number(challenge.previous),
      updated,
      issuedAt: Number(challenge.issuedAt),
      now,
    })) {
      throw new HttpsError('failed-precondition', 'A password change has not been verified')
    }
    const fresh = await auth.getUser(uid)
    if (fresh.disabled || fresh.customClaims?.mustChangePassword !== true || fresh.customClaims?.role !== claims.role
        || fresh.customClaims?.collegeId !== claims.collegeId) {
      throw new HttpsError('failed-precondition', 'The account changed. Sign in again.')
    }
    await auth.setCustomUserClaims(uid, stripMustChangePassword(fresh.customClaims))
    await ref.delete()

    try {
      await db.collection('logs').add({
        action: 'CLEAR_MUST_CHANGE_PASSWORD',
        targetUid: uid,
        performedBy: uid,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
      })
    } catch (logError) {
      logger.error('[clearMyMustChangePassword] failed to write audit log', logError)
    }

    return { ok: true, uid, cleared: true }
  }
)
