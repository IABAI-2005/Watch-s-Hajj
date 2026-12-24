import { useTranslation } from 'react-i18next';
import { Languages } from 'lucide-react';
import { applyDocumentLocale } from '../i18n/index.ts';
import { apiFetch } from '../api/client.ts';

export function LocaleSwitcher({ isAuthenticated }: { isAuthenticated: boolean }) {
  const { i18n } = useTranslation();
  const current = i18n.language === 'ar' ? 'ar' : 'en';
  const next = current === 'ar' ? 'en' : 'ar';

  const toggle = async () => {
    await i18n.changeLanguage(next);
    applyDocumentLocale(next);
    try {
      localStorage.setItem('spw_locale', next);
    } catch {
      // ignore storage failure
    }
    if (isAuthenticated) {
      try {
        await apiFetch('/api/v1/auth/locale', {
          method: 'PATCH',
          body: JSON.stringify({ locale: next })
        });
      } catch {
        // non-fatal
      }
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      data-testid="locale-switcher"
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
    >
      <Languages className="h-4 w-4" />
      <span>{next === 'ar' ? 'العربية' : 'English'}</span>
    </button>
  );
}
