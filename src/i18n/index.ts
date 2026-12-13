import { watch } from 'vue';
import { createI18n } from 'vue-i18n';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import settingsEn from '@/locales/en/settings.json';
import settingsDe from '@/locales/de/settings.json';
import screensEn from '@/locales/en/screens.json';
import screensDe from '@/locales/de/screens.json';
import dialogsEn from '@/locales/en/dialogs.json';
import dialogsDe from '@/locales/de/dialogs.json';
import interfaceEn from '@/locales/en/interface.json';
import interfaceDe from '@/locales/de/interface.json';
import hu from '@/locales/hu.json';
import settingsHu from '@/locales/hu/settings.json';
import screensHu from '@/locales/hu/screens.json';
import dialogsHu from '@/locales/hu/dialogs.json';
import interfaceHu from '@/locales/hu/interface.json';

export const supportedLocales = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
  { code: 'hu', name: 'Magyar' },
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
  messages: {
    en: { ...en, settings: settingsEn, screens: screensEn, dialogs: dialogsEn, interface: interfaceEn },
    de: { ...de, settings: settingsDe, screens: screensDe, dialogs: dialogsDe, interface: interfaceDe },
    hu: { ...hu, settings: settingsHu, screens: screensHu, dialogs: dialogsHu, interface: interfaceHu },
  },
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
