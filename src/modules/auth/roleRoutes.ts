// src/modules/auth/roleRoutes.ts
// Single source of truth for "where does this role land after sign-in?".
//
// This map used to be duplicated in Login.tsx and routes/index.tsx with
// different contents (HOD went to /faculty/dashboard in one and
// /admin/hod-dashboard in the other; `parent` existed in one only). Two maps
// means the landing page depends on which component handled the navigation, so
// the same account can be redirected to different dashboards — and an unmapped
// role simply never navigates, which reads as "login did nothing".

import type { UserRole } from './context/auth'

/** Landing route per role. Every role in VALID_ROLES must appear here. */
export const ROLE_DASHBOARD: Record<UserRole, string> = {
  superadmin: '/superadmin/dashboard',
  // Admin ≡ department HOD: same portal, same department landing as `hod`.
  admin: '/admin/hod-dashboard',
  // A principal is not a faculty member: it uses the college-admin surface,
  // which is the only place its cross-department view exists.
  principal: '/admin/dashboard',
  hod: '/admin/hod-dashboard',
  faculty: '/faculty/dashboard',
  mentor: '/faculty/dashboard',
  student: '/student/dashboard',
  // No parent portal is built yet. The landing is a held page that explains
  // why there is no data — NOT the student dashboard, whose pages query
  // student-only records a parent is not admitted to.
  parent: '/student/parent',
  // College office roles land on their own desk inside the /admin shell.
  accounts: '/admin/accounts',
  operations: '/admin/operations',
  // Vriddhi platform employee: the college switcher and academic workspace.
  employee: '/employee/dashboard',
}

/**
 * Resolve the landing route. Unknown or missing roles fall back to the staff
 * login so a user is never dropped on a blank page.
 */
export function dashboardPathFor(role: string | null | undefined): string {
  if (role && role in ROLE_DASHBOARD) return ROLE_DASHBOARD[role as UserRole]
  return '/login'
}

/**
 * Which portal a role belongs to — used by the two login screens to warn when a
 * person used the wrong door, instead of failing with a generic error.
 */
export function portalForRole(role: string | null | undefined): 'student' | 'staff' {
  return role === 'student' || role === 'parent' ? 'student' : 'staff'
}

/** First path segment of a role's own dashboard area (e.g. "faculty", "admin"). */
function portalAreaForRole(role: string | null | undefined): string | null {
  if (!role || !(role in ROLE_DASHBOARD)) return null
  const seg = ROLE_DASHBOARD[role as UserRole].split('/').filter(Boolean)[0]
  return seg || null
}

/**
 * Whether a post-login `from` redirect is safe for the role that just signed in.
 * Prevents cross-portal bounces (e.g. a faculty who signed in after being idle-
 * signed-out on a superadmin page being sent back there and immediately blocked).
 */
export function isSafePostLoginRedirect(
  from: string | null | undefined,
  role: string | null | undefined,
): boolean {
  if (!from || typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//') || from.includes('\\')) return false
  const blocked = ['/login', '/student/login', '/unauthorized', '/change-password', '/reset-password', '/forgot-password']
  if (blocked.some((p) => from === p || from.startsWith(p + '/') || from.startsWith(p + '?'))) return false
  const area = portalAreaForRole(role)
  if (!area) return false
  const fromSeg = from.split(/[/?#]/).filter(Boolean)[0] || ''
  if (fromSeg === area) return true
  // Known cross-area access: employee and superadmin also work inside /admin.
  if (area === 'employee' && fromSeg === 'admin') return true
  if (area === 'superadmin' && (fromSeg === 'admin' || fromSeg === 'employee')) return true
  return false
}
