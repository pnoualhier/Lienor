import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { RequireAnyPermission, RequireAuth } from './components/RouteGuards.tsx';
import { ErrorPage } from './pages/ErrorPage.tsx';
import { LoadingPage } from './pages/LoadingPage.tsx';
import { AppStateProvider } from './store/AppStateContext.tsx';
import { AuthProvider } from './store/AuthContext.tsx';
import { MatrixProvider } from './store/MatrixContext.tsx';

const HomePage = lazy(() =>
  import('./pages/HomePage.tsx').then((m) => ({ default: m.HomePage })),
);
const MessagingPage = lazy(() =>
  import('./pages/MessagingPage.tsx').then((m) => ({ default: m.MessagingPage })),
);
const AboutPage = lazy(() =>
  import('./pages/AboutPage.tsx').then((m) => ({ default: m.AboutPage })),
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage.tsx').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage.tsx').then((m) => ({ default: m.RegisterPage })),
);
const PasswordResetPage = lazy(() =>
  import('./pages/PasswordResetPage.tsx').then((m) => ({ default: m.PasswordResetPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage.tsx').then((m) => ({ default: m.ProfilePage })),
);
const DevicesPage = lazy(() =>
  import('./pages/DevicesPage.tsx').then((m) => ({ default: m.DevicesPage })),
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage.tsx').then((m) => ({ default: m.AdminPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage.tsx').then((m) => ({ default: m.SettingsPage })),
);

export default function App() {
  return (
    <ErrorBoundary>
      <AppStateProvider>
        <AuthProvider>
          <MatrixProvider>
            <BrowserRouter>
              <Suspense fallback={<LoadingPage />}>
                <Routes>
                  <Route element={<AppShell />}>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/messages" element={<MessagingPage />} />
                    <Route path="/a-propos" element={<AboutPage />} />
                    <Route path="/connexion" element={<LoginPage />} />
                    <Route path="/inscription" element={<RegisterPage />} />
                    <Route path="/reinitialisation" element={<PasswordResetPage />} />
                    <Route path="/parametres" element={<SettingsPage />} />
                    <Route
                      path="/profil"
                      element={
                        <RequireAuth>
                          <ProfilePage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/appareils"
                      element={
                        <RequireAuth>
                          <DevicesPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/admin"
                      element={
                        <RequireAnyPermission
                          permissions={[
                            'members:read',
                            'invitations:read',
                            'audit:read',
                            'permissions:read',
                          ]}
                        >
                          <AdminPage />
                        </RequireAnyPermission>
                      }
                    />
                    <Route path="/chargement" element={<LoadingPage />} />
                    <Route path="*" element={<ErrorPage />} />
                  </Route>
                </Routes>
              </Suspense>
            </BrowserRouter>
          </MatrixProvider>
        </AuthProvider>
      </AppStateProvider>
    </ErrorBoundary>
  );
}
