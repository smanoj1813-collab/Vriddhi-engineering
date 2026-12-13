import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { dashboardPathFor, isSafePostLoginRedirect } from '../roleRoutes';

interface ProtectedRouteProps {
  children: React.ReactNode;
  redirectIfAuth?: boolean;
}

export function ProtectedRoute({ children, redirectIfAuth = false }: ProtectedRouteProps) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        Loading...
      </div>
    );
  }

  if (redirectIfAuth && user) {
    const rawFrom = (location.state as { from?: unknown } | null)?.from;
    const from = typeof rawFrom === 'string'
      ? rawFrom
      : (rawFrom && typeof rawFrom === 'object' && 'pathname' in rawFrom && typeof (rawFrom as { pathname?: unknown }).pathname === 'string'
          ? (rawFrom as { pathname: string }).pathname
          : null);
    const target = isSafePostLoginRedirect(from, user.role) ? (from as string) : dashboardPathFor(user.role);
    return <Navigate to={target} replace />;
  }

  if (!redirectIfAuth && !user) {
    const login = /^\/student(?:\/|$)/.test(location.pathname) ? '/student/login' : '/login';
    return <Navigate to={login} state={{ from: location.pathname + location.search + location.hash }} replace />;
  }

  return <>{children}</>;
}