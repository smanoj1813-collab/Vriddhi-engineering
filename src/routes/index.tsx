import type { RouteObject } from 'react-router-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuth } from '@/modules/auth/context/AuthContext';
import { dashboardPathFor } from '@/modules/auth/roleRoutes';
import { authRoutes } from '@/modules/auth/routes';
import Unauthorized from '@/modules/auth/pages/Unauthorized';
import { studentRoutes } from '@/modules/student/routes';
import { facultyRoutes } from '@/modules/faculty/routes';
import { adminRoutes } from '@/modules/admin/routes';
import { superadminRoutes } from '@/modules/superadmin/routes';
import { prepRoutes } from '@/modules/prep/routes';
import { employeeRoutes } from '@/modules/employee/routes';
import { publicCourseRoutes } from '@/modules/courses/routes';

function RootRedirect() {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (isLoading) return;

    if (!user) {
      if (location.pathname !== '/login') {
        navigate('/login', { replace: true });
      }
      return;
    }

    const target = dashboardPathFor(user.role);
    if (target && location.pathname !== target && target !== '/login') {
      navigate(target, { replace: true });
    }
  }, [isLoading, user, navigate, location.pathname]);

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        Loading...
      </div>
    );
  }

  return null;
}

function NotFoundHandler() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isLoading } = useAuth();

  useEffect(() => {
    if (isLoading) return;
    if (location.pathname !== '/') {
      navigate('/', { replace: true });
    }
  }, [isLoading, location.pathname, navigate]);

  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
      <h2>404 — Page Not Found</h2>
    </div>
  );
}

export const appRoutes: RouteObject[] = [
  { path: '/', element: <RootRedirect /> },
  ...authRoutes,
  ...studentRoutes,
  ...facultyRoutes,
  ...adminRoutes,
  ...superadminRoutes,
  // Vriddhi platform employees (academic work across assigned colleges).
  ...employeeRoutes,
  // NO principalRoutes — principal uses adminRoutes
  // Public Prep catalog (shareable, college-free) — must sit before the
  // catch-all so /prep/... links resolve instead of 404-redirecting home.
  ...prepRoutes,
  // Public course preview (/courses/...) — same reasoning as /prep: a
  // shareable, login-free link to verify course content. Device-local progress.
  ...publicCourseRoutes,
  // Access-denied landing for RoleRoute / AdminPathGate. Must exist: both
  // guards redirect here, and without a route it falls through to the
  // catch-all below and silently bounces the user to their own dashboard.
  { path: '/unauthorized', element: <Unauthorized /> },
  { path: '*', element: <NotFoundHandler /> },
];