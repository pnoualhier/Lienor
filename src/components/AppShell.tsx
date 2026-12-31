import {
  BookOpen,
  CalendarDays,
  Home,
  Images,
  ListChecks,
  LogIn,
  LogOut,
  MessageSquare,
  Settings,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../store/AuthContext.tsx';
import { useMatrix } from '../store/MatrixContext.tsx';
import { useModules } from '../store/ModulesContext.tsx';
import { OfflineIndicator } from './OfflineIndicator.tsx';
import { PWAUpdateBanner } from './PWAUpdateBanner.tsx';

export function AppShell() {
  const { isAuthenticated, hasPermission, logout } = useAuth();
  const { logoutMatrix } = useMatrix();
  const { isModuleEnabled } = useModules();
  const navigate = useNavigate();

  const canAdmin =
    hasPermission('members:read') ||
    hasPermission('invitations:read') ||
    hasPermission('audit:read') ||
    hasPermission('permissions:read');

  const enabledModuleLinks = [
    ...(isModuleEnabled('family_space') && hasPermission('family_space:read')
      ? [{ to: '/espace-familial', label: 'Famille', icon: Users, end: false }]
      : []),
    ...(isModuleEnabled('albums') && hasPermission('albums:read')
      ? [{ to: '/albums', label: 'Albums', icon: Images, end: false }]
      : []),
    ...(isModuleEnabled('calendar') && hasPermission('calendar:read')
      ? [{ to: '/calendrier', label: 'Agenda', icon: CalendarDays, end: false }]
      : []),
    ...(isModuleEnabled('organization') && hasPermission('organization:read')
      ? [{ to: '/services', label: 'Services', icon: ListChecks, end: false }]
      : []),
  ];

  const navLinks = isAuthenticated
    ? [
        { to: '/', label: 'Accueil', icon: Home, end: true },
        { to: '/messages', label: 'Messages', icon: MessageSquare, end: false },
        ...enabledModuleLinks,
        ...(canAdmin
          ? [{ to: '/admin', label: 'Admin', icon: ShieldCheck, end: false }]
          : [{ to: '/parametres', label: 'Paramètres', icon: Settings, end: false }]),
      ]
    : [
        { to: '/', label: 'Accueil', icon: Home, end: true },
        { to: '/messages', label: 'Messages', icon: MessageSquare, end: false },
        { to: '/a-propos', label: 'Présentation', icon: BookOpen, end: false },
        { to: '/parametres', label: 'Paramètres', icon: Settings, end: false },
      ];

  const mobileLinks = isAuthenticated
    ? [
        { to: '/', label: 'Accueil', icon: Home, end: true },
        { to: '/messages', label: 'Messages', icon: MessageSquare, end: false },
        ...enabledModuleLinks.slice(0, 2),
        canAdmin
          ? { to: '/admin', label: 'Admin', icon: ShieldCheck, end: false }
          : { to: '/profil', label: 'Profil', icon: User, end: false },
      ]
    : [
        { to: '/', label: 'Accueil', icon: Home, end: true },
        { to: '/messages', label: 'Messages', icon: MessageSquare, end: false },
        { to: '/a-propos', label: 'Projet', icon: BookOpen, end: false },
        { to: '/connexion', label: 'Connexion', icon: LogIn, end: false },
      ];

  const handleLogout = async () => {
    try {
      // Also purge a stored session that has not finished restoring in React.
      await logoutMatrix(false);
    } catch {
      // MatrixContext has already cleared the local client; continue the
      // application logout instead of blocking the user in a failed tab.
    }
    await logout();
    navigate('/', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F7F5] text-[#1C2420] dark:bg-[#121413] dark:text-[#F1F3F0]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#E2E5E0] bg-[#F7F7F5]/95 backdrop-blur-md pt-safe dark:border-[#262A27] dark:bg-[#121413]/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <NavLink
            to="/"
            className="font-display text-xl font-medium tracking-tight text-[#1C2420] whitespace-nowrap shrink-0 dark:text-[#F1F3F0]"
          >
            Lienor
          </NavLink>

          <nav
            aria-label="Navigation principale"
            className="hidden md:flex items-center gap-4 lg:gap-6 text-sm font-medium text-[#4F5954] dark:text-[#A4ACA7]"
          >
            {navLinks.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `whitespace-nowrap shrink-0 py-1 transition-colors underline-offset-8 ${
                    isActive
                      ? 'text-[#1C2420] underline decoration-[#1F4E46] decoration-2 dark:text-[#F1F3F0] dark:decoration-[#5CA495]'
                      : 'hover:text-[#1C2420] hover:underline hover:decoration-[#C9CFC8] dark:hover:text-[#F1F3F0] dark:hover:decoration-[#3A403C]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {isAuthenticated ? (
              <>
                <NavLink
                  to="/profil"
                  aria-label="Mon profil"
                  title="Mon profil"
                  className={({ isActive }) =>
                    `inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-colors ${
                      isActive
                        ? 'border-[#1F4E46] bg-[#EFF6F4] text-[#1F4E46] dark:border-[#5CA495] dark:bg-[#162320] dark:text-[#6DB3A5]'
                        : 'border-[#D4D9D2] bg-white text-[#1C2420] hover:bg-[#EFEFED] dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0] dark:hover:bg-[#242825]'
                    }`
                  }
                >
                  <User className="h-4 w-4" aria-hidden="true" />
                </NavLink>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[#D4D9D2] bg-white px-3.5 py-2 text-sm font-medium text-[#1C2420] transition-colors hover:bg-[#EFEFED] whitespace-nowrap shrink-0 dark:border-[#303532] dark:bg-[#1A1D1B] dark:text-[#F1F3F0] dark:hover:bg-[#242825]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Déconnexion</span>
                </button>
              </>
            ) : (
              <NavLink
                to="/connexion"
                className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#1F4E46] px-4 py-2 text-sm font-medium text-[#F7F7F5] transition-colors hover:bg-[#183D37] whitespace-nowrap shrink-0 dark:bg-[#5CA495] dark:text-[#121413] dark:hover:bg-[#72B7A8]"
              >
                Connexion
              </NavLink>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 pb-20 md:pb-0">
        <Outlet />
      </main>

      <footer className="hidden md:block border-t border-[#E2E5E0] dark:border-[#262A27]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-8 text-sm text-[#5A645F] lg:px-8 dark:text-[#9BA39E]">
          <span className="font-display text-base text-[#1C2420] dark:text-[#F1F3F0]">
            Lienor
          </span>
          <span>Application familiale privée sur invitation · Auto-hébergée sur Debian</span>
          <div className="flex items-center gap-6">
            {isAuthenticated && (
              <NavLink to="/appareils" className="hover:text-[#1C2420] dark:hover:text-[#F1F3F0]">
                Appareils
              </NavLink>
            )}
            <NavLink to="/a-propos" className="hover:text-[#1C2420] dark:hover:text-[#F1F3F0]">
              Présentation
            </NavLink>
            <NavLink to="/parametres" className="hover:text-[#1C2420] dark:hover:text-[#F1F3F0]">
              Paramètres
            </NavLink>
          </div>
        </div>
      </footer>

      {/* Mobile bottom tab navigation (max 5 items) */}
      <nav
        aria-label="Navigation mobile"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#E2E5E0] bg-[#FFFFFF]/95 backdrop-blur-md pb-safe md:hidden dark:border-[#262A27] dark:bg-[#1A1D1B]/95"
      >
        <div
          className={`grid h-14 items-center ${
            mobileLinks.length >= 5 ? 'grid-cols-5' : 'grid-cols-4'
          }`}
        >
          {mobileLinks.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                    isActive
                      ? 'text-[#1F4E46] dark:text-[#6DB3A5]'
                      : 'text-[#5A645F] dark:text-[#9BA39E]'
                  }`
                }
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="whitespace-nowrap">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
      <PWAUpdateBanner />
    </div>
  );
}
