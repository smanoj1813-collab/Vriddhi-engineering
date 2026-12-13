// src/shared/utils/identityClaims.test.ts
//
// Run with: npm run test:unit   (node --import tsx --test)
//
// Pins the self-heal trigger: the client must flag exactly the tokens that
// syncMyIdentity (functions/src/selfIdentity.ts) would re-issue — role OR
// collegeId claim missing or wrong — without flagging healthy tokens (which
// would loop the self-heal) or healthy no-college accounts.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  canonicalizeRole,
  detectClaimStaleness,
  isPermissionDeniedError,
  staleClaimMessage,
  staleDeployMessage,
} from './identityClaims'

describe('canonicalizeRole', () => {
  it('case-folds and trims canonical roles', () => {
    assert.equal(canonicalizeRole(' Faculty '), 'faculty')
    assert.equal(canonicalizeRole('HOD'), 'hod')
    assert.equal(canonicalizeRole('student'), 'student')
  })

  it('maps legacy spellings onto the canonical role', () => {
    assert.equal(canonicalizeRole('Teacher'), 'faculty')
    assert.equal(canonicalizeRole('head of department'), 'hod')
    assert.equal(canonicalizeRole('Super Admin'), 'superadmin')
  })

  it('returns an empty string for nothing recognisable', () => {
    assert.equal(canonicalizeRole(undefined), '')
    assert.equal(canonicalizeRole(''), '')
    assert.equal(canonicalizeRole('wizard'), '')
  })
})

describe('detectClaimStaleness — role claim', () => {
  const faculty = { role: 'faculty', collegeId: 'college-a' }

  it('flags a missing role claim', () => {
    const check = detectClaimStaleness({ collegeId: 'college-a' }, faculty)
    assert.equal(check.stale, true)
    assert.equal(check.roleStale, true)
    assert.equal(check.collegeStale, false)
  })

  it('flags a different role claim', () => {
    const check = detectClaimStaleness({ role: 'student', collegeId: 'college-a' }, faculty)
    assert.equal(check.stale, true)
    assert.equal(check.roleStale, true)
  })

  it('recognises an aliased role claim as the same role', () => {
    const check = detectClaimStaleness({ role: 'Teacher', collegeId: 'college-a' }, faculty)
    assert.equal(check.stale, false)
  })

  it('does not flag a correct role claim', () => {
    const check = detectClaimStaleness({ role: 'faculty', collegeId: 'college-a' }, faculty)
    assert.equal(check.stale, false)
  })
})

describe('detectClaimStaleness — college claim (the production bug)', () => {
  const faculty = { role: 'faculty', collegeId: 'college-a' }

  it('flags a missing college claim when the role is correct', () => {
    // Role claim correct, college claim never issued: the state the old
    // role-only check missed, which is why the self-heal never ran.
    const check = detectClaimStaleness({ role: 'faculty' }, faculty)
    assert.equal(check.stale, true)
    assert.equal(check.roleStale, false)
    assert.equal(check.collegeStale, true)
    assert.equal(check.expectedCollegeId, 'college-a')
  })

  it('flags a college claim that differs from the profile', () => {
    const check = detectClaimStaleness({ role: 'faculty', collegeId: 'college-b' }, faculty)
    assert.equal(check.stale, true)
    assert.equal(check.collegeStale, true)
  })

  it('does not flag a matching college claim', () => {
    const check = detectClaimStaleness({ role: 'faculty', collegeId: 'college-a' }, faculty)
    assert.equal(check.stale, false)
  })

  it('flags a college claim that only matches after trimming (the 2026-09 production denial)', () => {
    // A college id with an invisible trailing character (pasted grant, CSV
    // import) read as "current" when both sides were trimmed — while the
    // security rules compare strictly and refused every tenant write, so no
    // self-heal ever fired. The claim comparison must be RAW.
    const check = detectClaimStaleness({ role: 'faculty', collegeId: 'college-a ' }, faculty)
    assert.equal(check.stale, true)
    assert.equal(check.roleStale, false)
    assert.equal(check.collegeStale, true)
    assert.equal(check.claimedCollegeId, 'college-a ')
    assert.equal(check.expectedCollegeId, 'college-a')
  })

  it('flags a leading-whitespace college claim too', () => {
    assert.equal(
      detectClaimStaleness({ role: 'faculty', collegeId: '  college-a' }, faculty).stale,
      true,
    )
  })

  it('keeps a token college claim that the profile never contradicts', () => {
    // Neither the users document nor the profile carries a college; the
    // target is whatever the token already has — including "nothing".
    const student = { role: 'student', collegeId: null }
    assert.equal(detectClaimStaleness({ role: 'student' }, student).stale, false)
    assert.equal(
      detectClaimStaleness({ role: 'student', collegeId: 'college-c' }, student).stale,
      false,
    )
  })

  it('flags a college the token carries but the profile overrides', () => {
    const check = detectClaimStaleness({ role: 'faculty', collegeId: 'college-b' }, faculty)
    assert.equal(check.collegeStale, true)
    assert.equal(check.expectedCollegeId, 'college-a')
  })
})

describe('detectClaimStaleness — superadmin', () => {
  const superadmin = { role: 'superadmin', collegeId: null }

  it('does not require a college claim for superadmin', () => {
    assert.equal(detectClaimStaleness({ role: 'superadmin' }, superadmin).stale, false)
  })

  it('treats a stray college claim on a superadmin as stale', () => {
    // syncMyIdentity writes collegeId: null for superadmins, so a tenant
    // claim on the governing account is itself a defect.
    const check = detectClaimStaleness({ role: 'superadmin', collegeId: 'college-a' }, superadmin)
    assert.equal(check.stale, true)
    assert.equal(check.collegeStale, true)
    assert.equal(check.expectedCollegeId, null)
  })
})

describe('isPermissionDeniedError', () => {
  it('recognises Firebase permission denials', () => {
    assert.equal(isPermissionDeniedError({ code: 'permission-denied' }), true)
    assert.equal(isPermissionDeniedError(new Error('Missing or insufficient permissions')), true)
  })

  it('does not flag unrelated failures', () => {
    assert.equal(isPermissionDeniedError(new Error('Network request failed')), false)
    assert.equal(isPermissionDeniedError({ code: 'unavailable' }), false)
    assert.equal(isPermissionDeniedError(null), false)
  })
})

describe('staleClaimMessage', () => {
  it('is actionable: names the fix, not the error code', () => {
    const text = staleClaimMessage('save')
    assert.match(text, /sign out and sign back in/i)
    assert.match(text, /Identity Repair/i)
    assert.doesNotMatch(text, /Missing or insufficient permissions/)
  })
})

describe('staleDeployMessage', () => {
  it('points at the deployment, not a re-sign-in, when the token is already correct', () => {
    const text = staleDeployMessage('attendance save')
    assert.match(text, /already carries the role and college/i)
    assert.match(text, /deploy:all/i)
    // It must not repeat the sign-out remedy — that is what this message
    // exists to distinguish from staleClaimMessage.
    assert.doesNotMatch(text, /sign out and sign back in/i)
    assert.doesNotMatch(text, /Identity Repair/i)
  })
})

describe('detectClaimStaleness — department tag (admin/hod only)', () => {
  const admin = { role: 'admin', collegeId: 'college-a' }
  const hod = { role: 'hod', collegeId: 'college-a' }

  it('flags a department-tagged admin whose token has no tag', () => {
    // The rules compare token.department to users/{uid}.department for
    // admin/hod, so the tagless token is denied every department-scoped read
    // even though role and college agree. Without this the self-heal never
    // fires and the page keeps saying "Missing or insufficient permissions".
    const check = detectClaimStaleness(admin, { ...admin, department: 'CSE' })
    assert.equal(check.departmentStale, true)
    assert.equal(check.stale, true)
    assert.equal(check.roleStale, false)
    assert.equal(check.collegeStale, false)
  })

  it('flags a token whose tag names another department', () => {
    const check = detectClaimStaleness(
      { ...admin, department: 'ECE' },
      { ...admin, department: 'CSE' },
    )
    assert.equal(check.departmentStale, true)
  })

  it('compares the tag exactly, like the anchor test', () => {
    // anchorAgrees compares the claim to users/{uid}.department with `==`.
    // A case variant is a real disagreement (the writers trim, they do not
    // case-fold), so it must be repaired rather than excused — the records
    // themselves are scoped case-insensitively LATER, which is a different
    // comparison (deptScoped).
    for (const claimed of ['CSE', 'CSE ']) {
      const check = detectClaimStaleness(
        { ...admin, department: claimed },
        { ...admin, department: 'CSE' },
      )
      assert.equal(check.departmentStale, false, claimed)
    }
    const variant = detectClaimStaleness(
      { ...admin, department: 'cse' },
      { ...admin, department: 'CSE' },
    )
    assert.equal(variant.departmentStale, true)
  })

  it('treats a JSON null tag as absent, not as a mismatch of its own', () => {
    // Older grants wrote department: null. That is "no tag", which is stale
    // for a tagged admin — but it must not throw, and the expected tag still
    // wins.
    const check = detectClaimStaleness({ ...admin, department: null }, { ...admin, department: 'CSE' })
    assert.equal(check.claimedDepartment, '')
    assert.equal(check.expectedDepartment, 'CSE')
    assert.equal(check.departmentStale, true)

    // Untagged admin + untagged anchor: nothing stale.
    const wide = detectClaimStaleness({ ...admin, department: null }, admin)
    assert.equal(wide.departmentStale, false)
    assert.equal(wide.stale, false)
  })

  it('never applies the tag check to a non-admin/hod role', () => {
    // Faculty profiles carry a department for display, but their tokens do
    // not, and the rules do not compare it for them — flagging it would make
    // every faculty sign-in call the self-heal forever.
    const check = detectClaimStaleness(
      { role: 'faculty', collegeId: 'college-a' },
      { role: 'faculty', collegeId: 'college-a', department: 'CSE' },
    )
    assert.equal(check.departmentStale, false)
    assert.equal(check.stale, false)
  })

  it('drops a stale tag when the role is no longer admin/hod', () => {
    // A demoted admin keeps the old tag on the token; expected is '' because
    // the new role carries none, so the self-heal clears it.
    const check = detectClaimStaleness(
      { role: 'faculty', collegeId: 'college-a', department: 'CSE' },
      { role: 'faculty', collegeId: 'college-a' },
    )
    assert.equal(check.departmentStale, false)
    assert.equal(check.stale, false)
  })

  it('still flags a hod whose anchor names a department', () => {
    const check = detectClaimStaleness(hod, { ...hod, department: 'MECH' })
    assert.equal(check.departmentStale, true)
    assert.equal(check.stale, true)
  })
})
