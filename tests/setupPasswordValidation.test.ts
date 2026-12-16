import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { setLocale } from '@/i18n';
import { useSetupStore } from '@/stores/setup';
import Setup from '@/views/Setup.vue';

vi.mock('@/utils/api', () => ({
  ApiService: { getSerialPorts: vi.fn(async () => ({ success: true, data: [] })) },
}));

let wrapper: VueWrapper | undefined;
beforeEach(() => setActivePinia(createPinia()));
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.restoreAllMocks();
});

describe('setup password requirements', () => {
  it.each([
    '123456',
    '1234567',
    '1234567890123456',
    'üüüüüüüü',
    '1234567\0',
    '      12',
    '123456😀',
  ])('blocks an invalid password before submitting setup (%j)', async (password) => {
    const store = useSetupStore();
    store.currentStep = 6;
    store.adminPassword = store.confirmPassword = password;
    const fetch = vi.spyOn(globalThis, 'fetch');
    expect(store.canGoNext).toBe(false);
    expect((await store.completeSetup()).success).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['12345678', '123456789012345', '1234567😀', '1234567üüüü', ' 12345678 '])(
    'accepts a matching password within the backend limits (%j)',
    (password) => {
      const store = useSetupStore();
      store.currentStep = 6;
      store.adminPassword = store.confirmPassword = password;
      expect(store.canGoNext).toBe(true);
      store.confirmPassword += 'x';
      expect(store.canGoNext).toBe(false);
    },
  );

  it.each(['en', 'de'] as const)(
    'explains the character minimum and UTF-8 wire limit in %s',
    async (locale) => {
      setLocale(locale);
      const pinia = createPinia();
      setActivePinia(pinia);
      const store = useSetupStore();
      store.currentStep = 6;
      vi.spyOn(store, 'fetchHardwareOptions').mockResolvedValue(undefined);
      vi.spyOn(store, 'fetchRadioPresets').mockResolvedValue(undefined);
      wrapper = mount(Setup, {
        global: {
          plugins: [pinia],
          stubs: { ThemeToggle: true, RestartModal: true, TxPowerNoticeModal: true },
        },
      });
      await flushPromises();
      const password = wrapper.findAll('input[type="password"]')[0]!;
      expect(password.attributes('minlength')).toBe('8');
      expect(password.attributes('placeholder')).toContain('8');
      expect(wrapper.text()).toContain('15 UTF-8');
      await password.setValue('üüüüüüüü');
      expect(password.attributes('aria-invalid')).toBe('true');
      await password.setValue('12345678');
      expect(password.attributes('aria-invalid')).not.toBe('true');
    },
  );
});
