import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, Building2, ClipboardCheck, LogOut, Moon, RotateCcw, Shield, ShieldAlert, Sun, Watch } from 'lucide-react';
import { apiFetch, type AuthUser } from './api/client.ts';
import { useEventStream } from './api/useEventStream.ts';
import { BASE_PATH, stripBase, withBase } from './basePath.ts';
import { LocaleSwitcher } from './components/LocaleSwitcher.tsx';
import { SimClockBar, type ClockState } from './components/SimClockBar.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { applyDocumentLocale } from './i18n/index.ts';

const VirtualWatchPage = lazy(() => import('./pages/VirtualWatchPage.tsx').then((module) => ({ default: module.VirtualWatchPage })));
const SimulatorPage = lazy(() => import('./pages/SimulatorPage.tsx').then((module) => ({ default: module.SimulatorPage })));
const MinistryDashboard = lazy(() => import('./pages/MinistryDashboard.tsx').then((module) => ({ default: module.MinistryDashboard })));
const HotelDashboard = lazy(() => import('./pages/HotelDashboard.tsx').then((module) => ({ default: module.HotelDashboard })));
const HandoverScreen = lazy(() => import('./pages/HandoverScreen.tsx').then((module) => ({ default: module.HandoverScreen })));
const PilgrimPage = lazy(() => import('./pages/PilgrimPage.tsx').then((module) => ({ default: module.PilgrimPage })));

type RoutePath = '/login' | '/watch' | '/simulator' | '/ministry' | '/hotel' | '/handover';
type NavItem = { path: RoutePath; label: string; icon: typeof Shield };

function defaultRouteFor(user: AuthUser): RoutePath {
  if (user.role === 'hotel_inventory_staff' || user.role === 'hotel_operations_staff') return '/hotel';
  return '/ministry';
}

function getCurrentPath(): RoutePath {
  const p = stripBase(window.location.pathname);
  if (p === '/watch' || p === '/simulator' || p === '/ministry' || p === '/hotel' || p === '/handover') return p;
  return '/login';
}

/**
 * Pilgrim phone link route `/p/<code>` (Review Steps 0/2).
 * It sits outside operator navigation/auth and never boots the operator UI.
 */
function getPilgrimCode(): string | null {
  const p = stripBase(window.location.pathname);
  if (p === '/p' || p === '/p/') return '';
  if (!p.startsWith('/p/')) return null;
  try {
    return decodeURIComponent(p.slice(3)).replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function App() {
  const { t } = useTranslation();
  const [pilgrimCode, setPilgrimCode] = useState<string | null>(() => getPilgrimCode());

  useEffect(() => {
    const onPop = () => setPilgrimCode(getPilgrimCode());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  if (pilgrimCode !== null) {
    return (
      <Suspense fallback={<div className="app-loading" role="status">{t('common.loading')}</div>}>
        <PilgrimPage code={pilgrimCode} />
      </Suspense>
    );
  }

  return <OperatorApp />;
}

function OperatorApp() {
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [route, setRoute] = useState<RoutePath>(getCurrentPath());
  const [clock, setClock] = useState<ClockState | null>(null);
  const [resetSignal, setResetSignal] = useState<{ watchId: string; stateEpoch: number } | null>(null);
  const [demoResetAvailable, setDemoResetAvailable] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [demoResetError, setDemoResetError] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('spw_theme_v1');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch { /* storage can be unavailable */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try { localStorage.setItem('spw_theme_v1', theme); } catch { /* keep in-memory choice */ }
  }, [theme]);

  const navigate = useCallback((next: RoutePath) => {
    const target = withBase(next);
    if (window.location.pathname !== target) window.history.pushState({}, '', target);
    setRoute(next);
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(getCurrentPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const me = await apiFetch<{ user: AuthUser }>('/api/v1/auth/me');
        setUser(me.user);
        await i18n.changeLanguage(me.user.locale);
        applyDocumentLocale(me.user.locale);
        if (getCurrentPath() === '/login') navigate(defaultRouteFor(me.user));
        const c = await apiFetch<ClockState>('/api/v1/simulation/clock');
        setClock(c);
      } catch {
        setUser(null);
      } finally {
        setBooting(false);
      }
    })();
  }, [i18n, navigate]);

  useEventStream(Boolean(user), {
    onClockTick: (snap) => setClock(snap),
    onWatchStateReset: (sig) => setResetSignal(sig)
  });

  useEffect(() => {
    if (!user) {
      setDemoResetAvailable(false);
      return;
    }
    let active = true;
    void apiFetch<{ resetAvailable: boolean }>('/api/v1/simulation/demo/status')
      .then(({ resetAvailable }) => { if (active) setDemoResetAvailable(resetAvailable); })
      .catch(() => { if (active) setDemoResetAvailable(false); });
    return () => { active = false; };
  }, [user]);

  if (booting) {
    return <div className="app-loading"><span className="loading-mark"><Watch size={20} /></span>{t('common.loading')}</div>;
  }

  if (!user) {
    return (
      <LoginPage
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        onLogin={(loggedIn) => {
          setUser(loggedIn);
          void apiFetch<ClockState>('/api/v1/simulation/clock').then(setClock).catch(() => {});
          navigate(defaultRouteFor(loggedIn));
        }}
      />
    );
  }

  const isHotel = user.role === 'hotel_inventory_staff' || user.role === 'hotel_operations_staff';
  const canSim = user.role === 'operations_room_operator' || user.role === 'system_admin';
  const canHandover = isHotel || canSim;
  const navItems: NavItem[] = [
    ...(isHotel ? [{ path: '/hotel' as const, label: t('nav.hotel'), icon: Building2 }] : [{ path: '/ministry' as const, label: t('nav.ministry'), icon: Shield }]),
    ...(canHandover ? [{ path: '/handover' as const, label: t('handover.navLabel'), icon: ClipboardCheck }] : []),
    ...(canSim
      ? [
          { path: '/watch' as const, label: t('nav.watch'), icon: Watch },
          { path: '/simulator' as const, label: t('nav.simulator'), icon: Activity }
        ]
      : [])
  ];

  const logout = async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      navigate('/login');
    }
  };

  const resetDemo = async () => {
    if (!window.confirm(t('app.resetConfirm'))) return;
    setResettingDemo(true);
    setDemoResetError(false);
    try {
      await apiFetch('/api/v1/simulation/demo/reset', { method: 'POST' });
      try {
        localStorage.removeItem('spw_virtual_watch_state_v1');
        localStorage.removeItem('spw_virtual_watch_ritual_v2');
      } catch {
        // The freshly seeded server remains authoritative if browser storage is unavailable.
      }
      window.location.reload();
    } catch {
      setDemoResetError(true);
    } finally {
      setResettingDemo(false);
    }
  };

  const renderNavigation = () => (
    <nav className="top-navigation" aria-label={t('common.navigation')}>
      {navItems.map(({ path, label, icon: Icon }) => (
        <button
          key={path}
          type="button"
          onClick={() => navigate(path)}
          aria-current={route === path ? 'page' : undefined}
          className={`nav-link ${route === path ? 'is-active' : ''}`}
        >
          <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );

  return (
    <div className="app-shell" data-theme={theme} dir={i18n.language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="app-main">
        <header className="app-topbar">
          <div className="header-main-row">
            <a className="brand-lockup" href={`${BASE_PATH}${defaultRouteFor(user)}`} onClick={(event) => { event.preventDefault(); navigate(defaultRouteFor(user)); }}>
              <span className="brand-mark"><Watch size={22} strokeWidth={1.8} /></span>
              <span className="brand-copy"><strong>{t('appTitle')}</strong><small>{t('app.shortLabel')}</small></span>
            </a>
            <div className="topbar-actions">
              <span className="role-chip"><span className="role-indicator" />{t(`roles.${user.role}`)}</span>
              <SimClockBar clock={clock} role={user.role} onChange={setClock} />
              {canSim && demoResetAvailable && (
                <button type="button" onClick={() => void resetDemo()} disabled={resettingDemo} className="demo-reset-button" aria-label={t('app.resetDemo')}>
                  <RotateCcw size={15} aria-hidden="true" />
                  <span>{resettingDemo ? t('app.resettingDemo') : t('app.resetDemo')}</span>
                </button>
              )}
              <button type="button" data-testid="theme-toggle" className="theme-toggle" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={t(theme === 'light' ? 'app.darkMode' : 'app.lightMode')} title={t(theme === 'light' ? 'app.darkMode' : 'app.lightMode')}>
                {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
              </button>
              <LocaleSwitcher isAuthenticated />
              <button type="button" className="account-chip" aria-label={user.displayName} title={user.displayName}>
                <span className="account-avatar">{user.displayName.slice(0, 1)}</span>
                <span className="account-name">{user.displayName}</span>
              </button>
              <button type="button" onClick={() => void logout()} className="logout-button">
                <LogOut size={16} aria-hidden="true" />
                <span>{t('nav.logout')}</span>
              </button>
            </div>
          </div>
          {renderNavigation()}
        </header>

        {demoResetError && <div className="demo-reset-error" role="alert">{t('app.resetError')}</div>}

        <main key={route} className="app-content">
          <Suspense fallback={<div className="page-loading" aria-live="polite">{t('common.loading')}</div>}>
            {route === '/watch' && canSim && <VirtualWatchPage clock={clock} resetSignal={resetSignal} />}
            {route === '/simulator' && canSim && <SimulatorPage />}
            {route === '/hotel' && isHotel && <HotelDashboard user={user} />}
            {route === '/handover' && canHandover && <HandoverScreen user={user} />}
            {route === '/ministry' && !isHotel && <MinistryDashboard user={user} />}
            {!(
              (route === '/watch' && canSim) ||
              (route === '/simulator' && canSim) ||
              (route === '/hotel' && isHotel) ||
              (route === '/handover' && canHandover) ||
              (route === '/ministry' && !isHotel)
            ) && (
              <section
                role="alert"
                data-testid="access-denied"
                className="mx-auto max-w-lg rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm space-y-3"
              >
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-700">
                  <ShieldAlert size={22} aria-hidden="true" />
                </span>
                <h1 className="text-lg font-bold text-slate-900">{t('app.accessDeniedTitle')}</h1>
                <p className="text-sm text-slate-600">{t('app.accessDeniedBody')}</p>
                <button
                  type="button"
                  onClick={() => navigate(defaultRouteFor(user))}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  {t('app.goToHome')}
                </button>
              </section>
            )}
          </Suspense>
        </main>
      </div>

    </div>
  );
}
