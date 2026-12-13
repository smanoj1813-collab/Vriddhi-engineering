import { Response, NextFunction } from 'express';
import { db } from '../config/firebase';
import { getAuth } from 'firebase-admin/auth';
import { AuthenticatedRequest } from './authTypes';

export type { AuthenticatedRequest } from './authTypes';
export { requireRole, resolveCollegeId, assertCollegeAccess } from './authz';

const VALID_ROLES = ['superadmin', 'admin', 'principal', 'faculty', 'hod', 'mentor', 'student', 'parent', 'accounts', 'operations', 'employee'];

function normalizeRole(raw: unknown): string | undefined {
  if (!raw) return undefined;
  const cleaned = String(raw).trim().toLowerCase();
  return VALID_ROLES.includes(cleaned) ? cleaned : undefined;
}

/**
 * Authentication middleware.
 * Only Firebase Authentication ID tokens verified via Admin SDK are accepted.
 */
export const verifyAuth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Unauthorized: No token provided' });
      return;
    }

    const token = authHeader.split(' ')[1].trim();
    if (!token) {
      res.status(401).json({ error: 'Unauthorized: No token provided' });
      return;
    }

    let decoded;
    try {
      decoded = await getAuth().verifyIdToken(token, true);
    } catch {
      console.warn('[auth] ID token rejected');
      res.status(401).json({ error: 'Unauthorized: Invalid Firebase token' });
      return;
    }

    const tokenClaims = decoded as unknown as { role?: unknown; collegeId?: unknown };
    const claimRole = normalizeRole(tokenClaims.role);
    const claimCollegeId =
      typeof tokenClaims.collegeId === 'string' && tokenClaims.collegeId !== ''
        ? tokenClaims.collegeId
        : undefined;

    // No profile can grant a missing claim. A live server-owned identity
    // anchor can only narrow a verified token (role change, transfer, hold).
    if (!claimRole) {
      res.status(403).json({
        error:
          'Forbidden: the ID token carries no role claim. Sign out and back in; ' +
          'if it persists, a superadmin must run Access Control → Identity repair.',
      });
      return;
    }

    const profile = (await db.collection('users').doc(decoded.uid).get()).data();
    if (!profile || normalizeRole(profile.role) !== claimRole || profile.disabled === true
        || decoded.mustChangePassword === true || decoded.employeeStatus === 'suspended'
        || profile.employeeStatus === 'suspended' || ['disabled', 'suspended', 'inactive'].includes(profile.status)
        || (claimRole !== 'superadmin' && (!claimCollegeId || claimCollegeId !== profile.collegeId))) {
      res.status(403).json({ error: 'An active account with current claims is required.' });
      return;
    }
    if (claimRole === 'employee') {
      const employee = (await db.collection('platform_employees').doc(decoded.uid).get()).data();
      if (employee?.status !== 'active' || employee.activeCollegeId !== claimCollegeId) {
        res.status(403).json({ error: 'Current employee assignment required.' });
        return;
      }
    }

    req.user = {
      uid: decoded.uid,
      email: profile?.email || decoded.email,
      role: claimRole,
      collegeId: claimCollegeId,
      name: profile?.name,
    };

    next();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[auth] Auth middleware error:', message);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};


