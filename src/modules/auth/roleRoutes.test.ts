import test from 'node:test'
import assert from 'node:assert/strict'
import { dashboardPathFor, isSafePostLoginRedirect, portalForRole, ROLE_DASHBOARD } from './roleRoutes'
import type { UserRole } from './context/auth'

test('every role lands on an existing portal route', () => {
  // The map is the single source of truth: a role missing here never
  // navigates, which reads as "login did nothing".
  for (const role of Object.keys(ROLE_DASHBOARD) as UserRole[]) {
    const path = dashboardPathFor(role)
    assert.ok(path.startsWith('/'), `${role} has no landing route`)
    assert.notEqual(path, '/login')
  }
  assert.equal(dashboardPathFor(undefined), '/login')
  assert.equal(dashboardPathFor('nonsense'), '/login')
})

test('a parent is sent to the held explanation, never the student shell', () => {
  // Mounting the student dashboard for a parent issues reads the rules deny
  // and renders an empty, broken-looking page.
  assert.equal(dashboardPathFor('parent'), '/student/parent')
  assert.notEqual(dashboardPathFor('parent'), dashboardPathFor('student'))
  assert.equal(portalForRole('parent'), 'student')
  assert.equal(portalForRole('student'), 'student')
  assert.equal(portalForRole('faculty'), 'staff')
})

test('post-login redirects stay inside the caller’s own portal', () => {
  assert.equal(isSafePostLoginRedirect('/student/grades?term=2#top', 'student'), true)
  assert.equal(isSafePostLoginRedirect('/admin/attendance', 'student'), false)
  assert.equal(isSafePostLoginRedirect('/admin/attendance', 'admin'), true)
  assert.equal(isSafePostLoginRedirect('/student/parent', 'parent'), true)
  // Protocol-relative and backslash tricks are refused outright.
  assert.equal(isSafePostLoginRedirect('//evil.example/x', 'student'), false)
  assert.equal(isSafePostLoginRedirect('/\\evil.example', 'student'), false)
  assert.equal(isSafePostLoginRedirect('https://evil.example', 'student'), false)
})
