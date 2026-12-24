import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import ar from './ar.json';

export function applyDocumentLocale(locale: 'en' | 'ar'): void {
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
}

const initialLocale = ((): 'en' | 'ar' => {
  try {
    const saved = localStorage.getItem('spw_locale');
    return saved === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
})();

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ar: { translation: ar }
  },
  lng: initialLocale,
  fallbackLng: 'en',
  interpolation: { escapeValue: false }
});

applyDocumentLocale(initialLocale);

export default i18n;
