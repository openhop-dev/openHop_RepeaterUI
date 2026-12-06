import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getInitialLocale, i18n, setLocale } from '@/i18n';

beforeEach(() => {
  localStorage.clear();
  setLocale('en');
  localStorage.clear();
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
});

afterEach(() => {
  vi.restoreAllMocks();
  setLocale('en');
  localStorage.clear();
});

describe('UI language preference', () => {
  it('prefers a saved choice over the browser language', () => {
    localStorage.setItem('openhop.locale', 'en');
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE']);
    expect(getInitialLocale()).toBe('en');
  });

  it('uses a supported regional browser language when the preference is invalid', () => {
    localStorage.setItem('openhop.locale', 'not-a-language');
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-FR', 'de-AT']);
    expect(getInitialLocale()).toBe('de');
  });

  it('falls back to English for unsupported browser languages', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-FR']);
    expect(getInitialLocale()).toBe('en');
  });

  it('ignores malformed saved choices and selector values', () => {
    localStorage.setItem('openhop.locale', 'de-@');
    expect(getInitialLocale()).toBe('en');
    setLocale('de-@');
    expect(i18n.global.locale.value).toBe('en');
  });

  it('keeps working when reading or writing storage is denied', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage disabled', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage disabled', 'SecurityError');
    });
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE']);
    expect(getInitialLocale()).toBe('de');
    expect(() => setLocale('de')).not.toThrow();
    expect(i18n.global.locale.value).toBe('de');
    expect(document.documentElement.lang).toBe('de');
  });

  it('rejects unsupported choices without replacing the current preference', () => {
    setLocale('de');
    setLocale('fr');
    expect(i18n.global.locale.value).toBe('de');
    expect(localStorage.getItem('openhop.locale')).toBe('de');
  });

  it('falls back to English when a German message has not been translated', () => {
    const messages = i18n.global.getLocaleMessage('de');
    try {
      i18n.global.setLocaleMessage('de', {} as typeof messages);
      setLocale('de');
      expect(i18n.global.t('common.copy')).toBe('Copy');
    } finally {
      i18n.global.setLocaleMessage('de', messages);
    }
  });

  it('keeps interpolation and plural counts in translated messages', () => {
    setLocale('de');
    expect(i18n.global.t('login.retryIn', { seconds: 12 })).toBe('In 12 s erneut versuchen');
    expect(i18n.global.t('topbar.pluginUpdatesAvailable', 2)).toBe('2 Plugin-Updates verfügbar');
  });
});
