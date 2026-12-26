import { useState, type CSSProperties, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, Building2, Moon, Shield, Sun, Watch } from 'lucide-react';
import { apiFetch, type AuthUser } from '../api/client.ts';
import { withBase } from '../basePath.ts';
import { STATIC_DEMO_MODE } from '../api/mode.ts';
import { LocaleSwitcher } from '../components/LocaleSwitcher.tsx';

// Fake-only credential for the browser-only GitHub Pages demo. Vite folds this
// to an empty string in full-stack builds, so the real app never prefills a password.
const STATIC_FAKE_PASSWORD = import.meta.env.VITE_STATIC_DEMO === '1' ? 'pages-fake-demo-only' : '';

const DEMO_ACCOUNTS = [
  { username: 'ops', code: 'OPS', roleKey: 'operations_room_operator', detailKey: 'login.demo.operations', labelKey: 'login.demo.account.ops', previewKey: 'operations', storyImage: '/images/masjid-al-haram-night.jpg', image: '/images/mina-tents.jpg', icon: Shield },
  { username: 'admin', code: 'ADM', roleKey: 'system_admin', detailKey: 'login.demo.admin', labelKey: 'login.demo.account.admin', previewKey: 'admin', storyImage: '/images/mina-tents.jpg', image: '/images/kaaba-2024.jpg', icon: Shield },
  { username: 'viewer', code: 'MV', roleKey: 'ministry_viewer', detailKey: 'login.demo.viewer', labelKey: 'login.demo.account.viewer', previewKey: 'viewer', storyImage: '/images/kaaba-2024.jpg', image: '/images/masjid-al-haram-night.jpg', icon: Activity },
  { username: 'supervisor1', code: 'GS', roleKey: 'group_supervisor', detailKey: 'login.demo.supervisor', labelKey: 'login.demo.account.supervisor', previewKey: 'supervisor', storyImage: '/images/masjid-al-haram-night.jpg', image: '/images/mina-tents.jpg', icon: Watch },
  { username: 'his_inv', code: 'HIS', roleKey: 'hotel_inventory_staff', detailKey: 'login.demo.inventory', labelKey: 'login.demo.account.inventory', previewKey: 'inventory', storyImage: '/images/mina-tents.jpg', image: '/images/masjid-al-haram-night.jpg', icon: Building2 },
  { username: 'hos_mon', code: 'HOS', roleKey: 'hotel_operations_staff', detailKey: 'login.demo.monitoring', labelKey: 'login.demo.account.monitoring', previewKey: 'monitoring', storyImage: '/images/kaaba-2024.jpg', image: '/images/mina-tents.jpg', icon: Building2 },
  { username: 'hos_sos', code: 'HOS', roleKey: 'hotel_operations_staff', detailKey: 'login.demo.emergency', labelKey: 'login.demo.account.emergency', previewKey: 'emergency', storyImage: '/images/masjid-al-haram-night.jpg', image: '/images/kaaba-2024.jpg', icon: Building2 }
] as const;

const WORKFLOW = [
  { key: 'accounts', icon: Shield },
  { key: 'watches', icon: Watch },
  { key: 'alerts', icon: Activity },
  { key: 'hotels', icon: Building2 }
] as const;

export function LoginPage({ onLogin, theme, onToggleTheme }: { onLogin: (user: AuthUser) => void; theme: 'light' | 'dark'; onToggleTheme: () => void }) {
  const { t } = useTranslation();
  const [username, setUsername] = useState('ops');
  const [password, setPassword] = useState(STATIC_FAKE_PASSWORD);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const selectedDemo = DEMO_ACCOUNTS.find((account) => account.username === username) ?? DEMO_ACCOUNTS[0];
  const storyImageUrl = withBase(selectedDemo.storyImage);
  const previewImageUrl = withBase(selectedDemo.image);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<{ user: AuthUser }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      onLogin(result.user);
    } catch {
      setError(t('login.error'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <section key={selectedDemo.username} className="login-story" aria-labelledby="login-story-title" style={{ '--role-story-image': `url("${storyImageUrl}")` } as CSSProperties}>
        <svg className="login-journey-motif" viewBox="0 0 620 200" aria-hidden="true">
          <path className="journey-route-halo" d="M20 156 C106 155 116 73 205 90 S312 157 392 103 S496 49 600 62" />
          <path className="journey-route-line" d="M20 156 C106 155 116 73 205 90 S312 157 392 103 S496 49 600 62" />
          <circle className="journey-stop" cx="205" cy="90" r="7" />
          <circle className="journey-stop journey-stop-late" cx="392" cy="103" r="7" />
          <circle className="journey-stop journey-stop-last" cx="600" cy="62" r="7" />
        </svg>
        <div className="login-story-header">
          <span className="brand-mark"><Watch size={23} strokeWidth={1.8} /></span>
          <div className="brand-copy"><strong>{t('appTitle')}</strong><small>{t('app.shortLabel')}</small></div>
        </div>
        <div className="login-story-content">
          <h1 id="login-story-title">{t('login.storyTitle')}</h1>
          <p>{t('login.storyBody')}</p>
          <div className="workflow-figure" role="img" aria-label={t('login.workflowLabel')}>
            <div className="workflow-track">
              {WORKFLOW.map(({ key, icon: Icon }) => (
                <div className="workflow-step" key={key}>
                  <span className="workflow-node"><Icon size={15} strokeWidth={1.9} aria-hidden="true" /></span>
                  <span>{t(`login.workflow.${key}`)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="login-demo-note">{t('login.syntheticNotice')}</div>
      </section>

      <section className="login-panel" aria-labelledby="login-heading">
        <div className="login-panel-head">
          <div>
            <h2 id="login-heading">{t('login.title')}</h2>
            <p className="login-panel-intro">{t('login.panelIntro')}</p>
          </div>
          <div className="login-tools">
            <button type="button" data-testid="theme-toggle" className="theme-toggle" onClick={onToggleTheme} aria-label={theme === 'dark' ? t('app.lightMode') : t('app.darkMode')} title={theme === 'dark' ? t('app.lightMode') : t('app.darkMode')}>
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <LocaleSwitcher isAuthenticated={false} />
          </div>
        </div>

        <div key={selectedDemo.username} className="demo-role-preview" data-testid="demo-role-preview" aria-live="polite">
          <div className="demo-role-photo-pair" aria-hidden="true">
            <img className="demo-role-photo-main" src={storyImageUrl} alt="" />
            <img className="demo-role-photo-detail" src={previewImageUrl} alt="" />
          </div>
          <div className="demo-role-preview-copy">
            <span className="demo-role-preview-kicker"><selectedDemo.icon size={14} aria-hidden="true" /> {t(`roles.${selectedDemo.roleKey}`)}</span>
            <h3>{t(`login.demo.preview.${selectedDemo.previewKey}`)}</h3>
          </div>
          <span className="demo-role-preview-pulse" aria-hidden="true" />
        </div>

        <form onSubmit={(event) => void submit(event)} className="login-form">
          <label className="login-field">
            <span>{t('login.username')}</span>
            <input
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              dir="ltr"
            />
          </label>
          <label className="login-field">
            <span>{t('login.password')}</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              dir="ltr"
            />
          </label>
          {error && <p className="login-error" role="alert">{error}</p>}
          <button type="submit" disabled={loading} className="login-submit">
            {loading ? t('common.loading') : t('login.submit')}
          </button>
        </form>

        <details className="demo-account-disclosure" data-testid="demo-account-disclosure">
          <summary>
            <span>{t('login.demoHeading')}</span>
            <span className="demo-account-count" aria-label={`${DEMO_ACCOUNTS.length}`}>{DEMO_ACCOUNTS.length}</span>
          </summary>
          <p className="demo-account-hint">{t('login.demoHint')}</p>
          {STATIC_DEMO_MODE && (
            <p className="demo-account-hint" data-testid="static-fake-password">
              {t('login.staticFakeHint')}
            </p>
          )}
          <div className="demo-account-list">
            {DEMO_ACCOUNTS.map(({ username: account, code, roleKey, detailKey, labelKey, icon: Icon }) => (
              <button
                key={account}
                type="button"
                onClick={() => { setUsername(account); if (STATIC_DEMO_MODE) setPassword(STATIC_FAKE_PASSWORD); setError(null); }}
                className={`demo-account ${username === account ? 'is-selected' : ''}`}
                aria-label={t(labelKey)}
              >
                <span className="demo-account-code"><Icon size={15} aria-hidden="true" />{code}</span>
                <span className="demo-account-label">
                  <strong>{t(`roles.${roleKey}`)}</strong>
                  <span>{t(detailKey)}</span>
                </span>
              </button>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}
