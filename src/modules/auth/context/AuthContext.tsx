import React, { createContext, useState, useEffect, useCallback, useContext, useMemo } from 'react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, User as FirebaseUser } from 'firebase/auth';
import { auth } from '@/Firebase/config';
import { resolveIdentity, type FirebaseUserData, type UserRole } from './auth';
import { sessionLoader } from '../sessionScope';
import { roleHasPermission } from '../permissions';
import { syncMyIdentity } from '@/shared/services/identityBackend';
import { applyStoredAppearanceForUser } from '@/shared/theme/accent';

export { UserRole };
export type { FirebaseUserData };

export interface AppUser {
  uid: string;
  id: string;
  email: string | null;
  displayName: string | null;
  name: string | null;
  role: UserRole;
  collegeId?: string;
  department?: string;
  avatar?: string;
  phone?: string;
}

export type User = AppUser;

export interface AuthContextType {
  user: AppUser | null;
  firebaseUser: FirebaseUser | null;
  isLoading: boolean;
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<AppUser>;
  logout: () => Promise<void>;
  hasRole: (roles: UserRole[]) => boolean;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<AppUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const resolveUserData = useCallback(async (fbUser: FirebaseUser): Promise<AppUser> => {
    // An account on a one-time credential cannot read ANY tenant data: the
    // rules refuse every collection for `mustChangePassword` tokens and allow
    // only the caller's own users/{uid} bootstrap document, which is exactly
    // what the resolution below reads. The rotation screen is gated on the same
    // claim, so resolving the profile here is enough — and, critically, a
    // failure must never be turned into a fabricated identity: the shell stays
    // closed until the claim is cleared and the token re-minted.
    const resolution = await resolveIdentity(fbUser.uid, fbUser.email || undefined);
    let data = resolution.user;

    // Self-heal once: the Firestore rules take the authoritative role AND
    // college from the ID-token claims, while a profile document may exist
    // without the matching claims (accounts created before the claims work,
    // or through the Identity Toolkit REST API which cannot set claims). Those
    // accounts sign in successfully and then see "permission denied" — on the
    // whole dashboard for a missing role claim, or only on writes (staff
    // attendance) for a missing/wrong collegeId claim. `syncMyIdentity`
    // re-issues the claims from users/{uid} (falling back to the role profile
    // collection for legacy accounts) — documents whose role/college fields
    // are not self-writable — and the token is force-refreshed so the very
    // next read is authorised.
    if (data && resolution.claimMissing && auth.currentUser === fbUser) {
      try {
        console.warn(
          '[AuthContext] stale ID-token claims — roleStale:', resolution.claimRoleMissing,
          'collegeStale:', resolution.claimCollegeMissing,
          'departmentStale:', resolution.claimDepartmentMissing, '; running syncMyIdentity',
        );
        const sync = await syncMyIdentity();
        // Re-mint the token whether or not the function wrote new claims:
        // `updated: false` means the account's claims were ALREADY correct
        // (e.g. a superadmin granted access during this sign-in session) and
        // only the freshly minted token is stale. Without this branch such a
        // user resolves with the old claimless token and hits
        // permission-denied on every tenant write despite healthy identity
        // data — the "I granted the access but it still refuses" report.
        if (!sync) {
          // The callable returned nothing: it is not deployed (stale backend),
          // or no users/profile document exists at all (an identity-repair
          // job, not a self-heal). Either way the user is still stale — say so.
          console.warn(
            '[AuthContext] syncMyIdentity could not re-issue the claims. ' +
            'Deploy the current functions, or have a superadmin run Access Control → Identity Repair.',
          );
        } else {
          try {
            await fbUser.getIdToken(true);
          } catch {
            // Refresh failed (e.g. an admin revoked the refresh token); the
            // re-resolution below simply keeps the previous data.
          }
          const afterRepair = await resolveIdentity(fbUser.uid, fbUser.email || undefined);
          if (afterRepair.user) data = afterRepair.user;
        }
      } catch (err) {
        console.warn('[AuthContext] claim self-heal failed:', err);
      }
    }

    if (!data) {
      // Distinguish the three real causes — they need different fixes, and the
      // old blanket ACCOUNT_NOT_FOUND sent everyone down the wrong path.
      if (resolution.permissionDenied) {
        console.error('[AuthContext] identity reads denied by Firestore rules', resolution.errors);
        throw new Error(
          'AUTHORIZATION_STALE: your profile exists but security rules refused to read it. ' +
          'This normally means your sign-in token has no role claim, or the deployed Firestore rules ' +
          'are not the version in this repository. Sign out and sign in again; if it persists, a ' +
          'superadmin must run Access Control → Identity repair and redeploy the rules.'
        );
      }
      console.error('[AuthContext] No user data found for uid:', fbUser.uid, resolution.errors);
      throw new Error('ACCOUNT_NOT_FOUND');
    }
    const name = data.name || fbUser.displayName;
    const email = data.email || fbUser.email;
    const role = data.role;
    const appUser: AppUser = {
      uid: fbUser.uid, id: fbUser.uid, email,
      displayName: name, name, role,
      // Trimmed at this single resolution point: the security rules compare
      // collegeId STRICTLY (no normalisation), and legacy imports have stored
      // values with invisible trailing characters. Normalising here keeps
      // every tenant payload, UI lookup and the staleness check aligned with
      // the trimmed value syncMyIdentity stamps on the claim.
      collegeId: data.collegeId ? String(data.collegeId).trim() || undefined : undefined,
      department: data.department,
      avatar: data.avatar, phone: data.phone,
    };
    return appUser;
  }, []);

  const sessions = useMemo(() => sessionLoader(resolveUserData, () => auth.currentUser), [resolveUserData]);
  const clearIdentity = useCallback(() => {
    sessions.reset();
    localStorage.removeItem('vriddhi_college_id');
    setUser(null);
    setFirebaseUser(null);
    setIsLoading(false);
  }, [sessions]);

  const loadIdentity = useCallback((identity: FirebaseUser) => sessions.load(identity, () => {
    clearIdentity();
    setIsLoading(true);
  }, (next) => {
    // Only the latest resolution may publish state or change the path selector.
    if (next.collegeId) localStorage.setItem('vriddhi_college_id', next.collegeId);
    else localStorage.removeItem('vriddhi_college_id');
    setFirebaseUser(identity);
    setUser(next);
    setIsLoading(false);
  }, clearIdentity), [sessions, clearIdentity]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (identity) => {
      if (identity !== auth.currentUser) return;
      if (!identity) return clearIdentity();
      void loadIdentity(identity).catch((error) => {
        if (auth.currentUser === identity) console.error('Failed to resolve user data:', error);
      });
    });
    return () => { unsubscribe(); sessions.reset(); };
  }, [clearIdentity, loadIdentity, sessions]);

  const login = useCallback(async (email: string, password: string) => {
    const credential = await signInWithEmailAndPassword(auth, email, password);
    return loadIdentity(credential.user);
  }, [loadIdentity]);

  const logout = useCallback(async () => {
    clearIdentity();
    await signOut(auth);
  }, [clearIdentity]);

  // Appearance prefs (accent colour, font size) are PER-ACCOUNT, keyed by uid
  // in localStorage. Re-apply them whenever the signed-in account settles:
  // a user gets their own colours, and the sign-in screen / the next account
  // on a shared browser gets the platform defaults — never the previous
  // account's accent. Skipped while loading so the boot-time accent (from
  // ThemeProvider) doesn't flash to default before the session resolves.
  useEffect(() => {
    if (isLoading) return
    applyStoredAppearanceForUser(user?.uid ?? null)
  }, [isLoading, user?.uid])

  // FIX: Roles must be explicit. Do NOT conflate principal/hod with faculty.
  // A principal is a principal. A faculty is a faculty.
  const hasRole = useCallback((roles: UserRole[]) => {
    if (!user) return false;
    if (user.role === 'superadmin') return true;
    // Explicit role checks only — no inheritance.
    // Deliberately silent: this is a *predicate*, used by navigation and layout
    // code to decide what to show. Logging a rejection here produced
    // "hasRole REJECTED" on pages that then rendered perfectly, which is the kind
    // of misleading signal that sends someone chasing a bug that isn't there. The
    // place that genuinely denies access — RoleRoute redirecting to /unauthorized —
    // reports it instead.
    return roles.includes(user.role);
  }, [user]);

  // FIX: Permissions must be deny-by-default. `hasPermission` previously
  // returned `true` for every input, which would have silently authorised any
  // future caller. It now resolves against the role matrix (superadmin bypass,
  // unknown permissions denied). This is a UX hint only — Firestore rules and
  // Cloud Functions remain the trusted enforcement boundary.
  const hasPermission = useCallback(
    (permission: string) => roleHasPermission(user?.role, permission),
    [user?.role]
  );

  const value = useMemo<AuthContextType>(() => ({
    user, firebaseUser, isLoading, loading: isLoading, isAuthenticated: !!user,
    login, logout, hasRole, hasPermission,
  }), [user, firebaseUser, isLoading, login, logout, hasRole, hasPermission]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}

export default AuthContext;