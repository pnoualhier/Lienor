import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ModuleGuard } from './components/ModuleGuard.tsx';
import { RequireAnyPermission, RequireAuth } from './components/RouteGuards.tsx';
import { ErrorPage } from './pages/ErrorPage.tsx';
import { LoadingPage } from './pages/LoadingPage.tsx';
import { AppStateProvider } from './store/AppStateContext.tsx';
import { AuthProvider } from './store/AuthContext.tsx';
import { MatrixProvider } from './store/MatrixContext.tsx';
import { ModulesProvider } from './store/ModulesContext.tsx';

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
const FamilySpacePage = lazy(() =>
  import('./pages/FamilySpacePage.tsx').then((m) => ({ default: m.FamilySpacePage })),
);
const AlbumsPage = lazy(() =>
  import('./pages/AlbumsPage.tsx').then((m) => ({ default: m.AlbumsPage })),
);
const CalendarPage = lazy(() =>
  import('./pages/CalendarPage.tsx').then((m) => ({ default: m.CalendarPage })),
);
const ServicesPage = lazy(() =>
  import('./pages/ServicesPage.tsx').then((m) => ({ default: m.ServicesPage })),
);

export default function App() {
  return (
    <ErrorBoundary>
      <AppStateProvider>
        <AuthProvider>
          <ModulesProvider>
            <MatrixProvider>
              <BrowserRouter>
                <Suspense fallback={<LoadingPage />}>
                  <Routes>
                    <Route element={<AppShell />}>
                      <Route path="/" element={<HomePage />} />
                      <Route
                        path="/messages"
                        element={
                          <RequireAuth>
                            <MessagingPage />
                          </RequireAuth>
                        }
                      />
                      <Route path="/a-propos" element={<AboutPage />} />
                      <Route path="/connexion" element={<LoginPage />} />
                      <Route path="/inscription" element={<RegisterPage />} />
                      <Route path="/reinitialisation" element={<PasswordResetPage />} />
                      <Route path="/parametres" element={<SettingsPage />} />
                      <Route
                        path="/espace-familial"
                        element={
                          <RequireAuth>
                            <RequireAnyPermission permissions={['family_space:read']}>
                              <ModuleGuard moduleId="family_space">
                                <FamilySpacePage />
                              </ModuleGuard>
                            </RequireAnyPermission>
                          </RequireAuth>
                        }
                      />
                      <Route
                        path="/albums"
                        element={
                          <RequireAuth>
                            <RequireAnyPermission permissions={['albums:read']}>
                              <ModuleGuard moduleId="albums">
                                <AlbumsPage />
                              </ModuleGuard>
                            </RequireAnyPermission>
                          </RequireAuth>
                        }
                      />
                      <Route
                        path="/calendrier"
                        element={
                          <RequireAuth>
                            <RequireAnyPermission permissions={['calendar:read']}>
                              <ModuleGuard moduleId="calendar">
                                <CalendarPage />
                              </ModuleGuard>
                            </RequireAnyPermission>
                          </RequireAuth>
                        }
                      />
                      <Route
                        path="/services"
                        element={
                          <RequireAuth>
                            <RequireAnyPermission permissions={['organization:read']}>
                              <ModuleGuard moduleId="organization">
                                <ServicesPage />
                              </ModuleGuard>
                            </RequireAnyPermission>
                          </RequireAuth>
                        }
                      />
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
                              'family_settings:read',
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
          </ModulesProvider>
        </AuthProvider>
      </AppStateProvider>
    </ErrorBoundary>
  );
}
