import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ErrorPage } from '../pages/ErrorPage.tsx';
import { useAuth } from '../store/AuthContext.tsx';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/connexion" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}

export function RequireAnyPermission({
  permissions,
  children,
}: {
  permissions: string[];
  children: ReactNode;
}) {
  const { isAuthenticated, hasPermission } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/connexion" state={{ from: location.pathname }} replace />;
  }

  const allowed = permissions.some((perm) => hasPermission(perm));
  if (!allowed) {
    return (
      <ErrorPage
        code="403"
        title="Accès réservé"
        description="Votre rôle actuel ne permet pas d’accéder à l’espace d’administration familiale."
      />
    );
  }

  return <>{children}</>;
}
