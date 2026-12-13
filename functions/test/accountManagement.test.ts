// Unit tests for the pure claim surgery behind clearMyMustChangePassword.
// The callable itself is thin (self-only by construction: it reads
// request.auth.uid and never accepts a target), so the risk lives in the
// claim copy — dropping or mutating any other claim would silently strip a
// user's role or college scope.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { stripMustChangePassword } from '../src/identityShared'

test('stripMustChangePassword removes only the mustChangePassword claim', () => {
  const claims = {
    role: 'operations',
    collegeId: 'PZIg0HN9vG2kMo4Sb0YM',
    mustChangePassword: true,
  }
  const next = stripMustChangePassword(claims)
  assert.deepEqual(next, { role: 'operations', collegeId: 'PZIg0HN9vG2kMo4Sb0YM' })
  // The original object must not be mutated (it is the live customClaims record).
  assert.equal(claims.mustChangePassword, true)
})

test('stripMustChangePassword is a no-op copy when the flag is absent', () => {
  const claims = { role: 'student', collegeId: 'c1' }
  const next = stripMustChangePassword(claims)
  assert.deepEqual(next, claims)
  assert.notEqual(next, claims) // still a fresh object
})

test('stripMustChangePassword tolerates null/undefined claims', () => {
  assert.deepEqual(stripMustChangePassword(null), {})
  assert.deepEqual(stripMustChangePassword(undefined), {})
})

test('stripMustChangePassword preserves identity: false flags and custom claims', () => {
  const claims = {
    role: 'faculty',
    mustChangePassword: false,
    collegeId: 'c2',
    department: 'Commerce',
  }
  const next = stripMustChangePassword(claims)
  assert.deepEqual(next, { role: 'faculty', collegeId: 'c2', department: 'Commerce' })
})

// The two-step rotation proof. A challenge can only be cleared by a password
// update that Identity Toolkit reports DURING the prepared window — not by a
// token refresh, a revocation, or a stale timestamp from before the challenge.
import { challengeUsable, passwordChangeProven } from '../src/credentialRotation'

test('no password change: an unchanged provider timestamp is refused', () => {
  const issuedAt = 1_000_000
  assert.equal(passwordChangeProven({ previous: issuedAt, updated: issuedAt, issuedAt, now: issuedAt + 1000 }), false)
})

test('revocation only: tokensValidAfterTime is not a password update', () => {
  // The provider's passwordUpdatedAt does not move for a revocation, so a
  // "sign out everywhere" between prepare and confirm proves nothing.
  const issuedAt = 2_000_000
  const beforeRevocation = 1_900_000
  assert.equal(passwordChangeProven({ previous: beforeRevocation, updated: beforeRevocation, issuedAt, now: issuedAt + 500 }), false)
})

test('a change from an earlier rotation does not satisfy this challenge', () => {
  const issuedAt = 3_000_000
  assert.equal(passwordChangeProven({ previous: 2_500_000, updated: 2_900_000, issuedAt, now: issuedAt + 1000 }), false)
})

test('a change during the window is accepted, including small clock skew', () => {
  const issuedAt = 4_000_000
  assert.equal(passwordChangeProven({ previous: 3_500_000, updated: issuedAt + 250, issuedAt, now: issuedAt + 1000 }), true)
  // The provider may stamp a few milliseconds "ahead" of this runtime.
  assert.equal(passwordChangeProven({ previous: 3_500_000, updated: issuedAt + 4000, issuedAt, now: issuedAt + 500 }), true)
  // Far ahead is a different event (or clock drift beyond tolerance).
  assert.equal(passwordChangeProven({ previous: 3_500_000, updated: issuedAt + 60_000, issuedAt, now: issuedAt + 500 }), false)
})

test('malformed timestamps never clear the flag', () => {
  const issuedAt = 5_000_000
  assert.equal(passwordChangeProven({ previous: Number.NaN, updated: issuedAt + 1, issuedAt, now: issuedAt + 10 }), false)
  assert.equal(passwordChangeProven({ previous: issuedAt, updated: Number.NaN, issuedAt, now: issuedAt + 10 }), false)
})

test('a challenge is usable only inside its own prepared window', () => {
  const issuedAt = 6_000_000
  const expiresAt = issuedAt + 600_000
  assert.equal(challengeUsable({ issuedAt, expiresAt }, issuedAt + 1), true)
  assert.equal(challengeUsable({ issuedAt, expiresAt }, issuedAt), false)
  assert.equal(challengeUsable({ issuedAt, expiresAt }, expiresAt), false)
  assert.equal(challengeUsable({ issuedAt, expiresAt }, expiresAt + 1), false)
  assert.equal(challengeUsable(null, issuedAt + 1), false)
  assert.equal(challengeUsable({ issuedAt: 'x', expiresAt }, issuedAt + 1), false)
})
