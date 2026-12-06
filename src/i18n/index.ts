import { watch } from 'vue';
import { createI18n } from 'vue-i18n';
import en from '@/locales/en.json';
import de from '@/locales/de.json';

export const supportedLocales = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
] as const;

export type SupportedLocale = (typeof supportedLocales)[number]['code'];
const preferenceKey = 'openhop.locale';

function isSupportedLocale(value: string | null): value is SupportedLocale {
  return supportedLocales.some(({ code }) => code === value);
}

export function getInitialLocale(): SupportedLocale {
  try {
    const saved = localStorage.getItem(preferenceKey);
    if (isSupportedLocale(saved)) return saved;
  } catch {
    // Private browsing or a storage policy must not prevent the UI from loading.
  }
  if (typeof navigator !== 'undefined') {
    const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const language of languages) {
      try {
        const locale = new Intl.Locale(language).language;
        if (isSupportedLocale(locale)) return locale;
      } catch {
        // Ignore malformed language tags rather than guessing from their prefix.
      }
    }
  }
  return 'en';
}

export const i18n = createI18n({
  legacy: false,
  locale: getInitialLocale(),
  fallbackLocale: 'en',
  messages: { en, de },
  missingWarn: import.meta.env.DEV,
  fallbackWarn: import.meta.env.DEV,
});

watch(
  i18n.global.locale,
  (locale) => {
    if (typeof document !== 'undefined') document.documentElement.lang = locale;
  },
  { immediate: true, flush: 'sync' },
);

export function setLocale(value: string): void {
  if (!isSupportedLocale(value)) return;
  const locale = value;
  i18n.global.locale.value = locale;
  try {
    localStorage.setItem(preferenceKey, locale);
  } catch {
    // Switching still works for this session when preferences cannot be saved.
  }
}
