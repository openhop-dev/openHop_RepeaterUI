import { flushPromises, mount as vueMount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PasswordHashingModal from '@/components/modals/PasswordHashingModal.vue';
import ApiService from '@/utils/api';
import { setLocale } from '@/i18n';

vi.mock('@/utils/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const mount = (component: typeof PasswordHashingModal) =>
  vueMount(component, { global: { stubs: { Teleport: true } } });
const ready = () => ({
  enabled: false,
  can_enable: true,
  credentials: [
    { path: 'repeater.security.admin_password', kind: 'plaintext', utf8_bytes: 10, limit: 15 },
  ],
  checks: [
    'configuration',
    'current_credentials',
    'passwords_and_core',
    'live_authentication',
    'writable_storage',
  ].map((code) => ({ code, passed: true })),
  errors: [],
  warnings: ['plaintext_backups'],
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(ApiService.get).mockResolvedValue({ success: true, data: ready() });
});

describe('password hashing activation dialog', () => {
  it('requires current checks and the backup acknowledgement before enabling', async () => {
    const wrapper = mount(PasswordHashingModal);
    expect(wrapper.get('[data-test="enable"]').attributes('disabled')).toBeDefined();
    await flushPromises();
    expect(ApiService.get).toHaveBeenCalledWith('/api/password_storage');
    expect(wrapper.text()).toContain('10 / 15');
    expect(wrapper.text()).toContain('offline');
    expect(wrapper.get('[data-test="enable"]').attributes('disabled')).toBeDefined();
    await wrapper.get('input[type="checkbox"]').setValue(true);
    vi.mocked(ApiService.post).mockResolvedValue({
      success: true,
      data: { ...ready(), enabled: true, can_enable: false, sign_in_required: true },
    });
    await wrapper.get('[data-test="enable"]').trigger('click');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledWith(
      '/api/password_storage',
      { acknowledge_backups: true },
      expect.any(Object),
    );
    expect(wrapper.emitted('enabled')).toHaveLength(1);
    wrapper.unmount();
  });

  it.each([false, null, undefined])(
    'does not allow a failed or unknown check (%s)',
    async (passed) => {
      vi.mocked(ApiService.get).mockResolvedValue({
        success: true,
        data: { ...ready(), checks: [{ code: 'writable_storage', passed }] },
      });
      const wrapper = mount(PasswordHashingModal);
      await flushPromises();
      await wrapper.get('input[type="checkbox"]').setValue(true);
      await wrapper.get('[data-test="enable"]').trigger('click');
      expect(ApiService.post).not.toHaveBeenCalled();
      expect(wrapper.get('[data-test="enable"]').attributes('disabled')).toBeDefined();
      wrapper.unmount();
    },
  );

  it('shows a server rejection without emitting success, then repeats preflight on retry', async () => {
    const wrapper = mount(PasswordHashingModal);
    await flushPromises();
    await wrapper.get('input[type="checkbox"]').setValue(true);
    vi.mocked(ApiService.post).mockResolvedValue({
      success: false,
      data: {
        ...ready(),
        can_enable: false,
        errors: [
          {
            code: 'invalid_password',
            path: 'identities.room_servers[0].settings.admin_password',
            limit: 15,
          },
        ],
      },
    });
    await wrapper.get('[data-test="enable"]').trigger('click');
    await flushPromises();
    expect(wrapper.emitted('enabled')).toBeUndefined();
    expect(wrapper.text()).toContain('15 UTF-8 bytes');
    expect(wrapper.text()).toContain('identities.room_servers[0].settings.admin_password');
    await wrapper.get('[data-test="recheck"]').trigger('click');
    await flushPromises();
    expect(ApiService.get).toHaveBeenCalledTimes(2);
    expect(wrapper.get('input').element.checked).toBe(false);
    wrapper.unmount();
  });

  it('fails closed on network errors and provides German guidance', async () => {
    setLocale('de');
    vi.mocked(ApiService.get).mockRejectedValue(new Error('untrusted network details'));
    const wrapper = mount(PasswordHashingModal);
    await flushPromises();
    expect(wrapper.text()).toContain('Prüfung');
    expect(wrapper.text()).not.toContain('untrusted network details');
    await wrapper.get('input').setValue(true);
    expect(wrapper.get('[data-test="enable"]').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  it('reports a committed change needing restart without pretending it was rolled back', async () => {
    const wrapper = mount(PasswordHashingModal);
    await flushPromises();
    await wrapper.get('input').setValue(true);
    vi.mocked(ApiService.post).mockResolvedValue({
      success: true,
      data: {
        ...ready(),
        enabled: true,
        can_enable: false,
        sign_in_required: true,
        restart_required: true,
      },
    });
    await wrapper.get('[data-test="enable"]').trigger('click');
    await flushPromises();
    expect(wrapper.emitted('enabled')).toBeUndefined();
    expect(wrapper.text()).toContain('Hashing is enabled');
    expect(wrapper.text()).toContain('Restart the repeater service');
    await wrapper.get('[data-test="sign-in"]').trigger('click');
    expect(wrapper.emitted('enabled')).toHaveLength(1);
    wrapper.unmount();
  });

  it('blocks an incomplete or duplicated check list even when can_enable is true', async () => {
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: {
        ...ready(),
        checks: [
          { code: 'passwords_and_core', passed: true },
          { code: 'passwords_and_core', passed: true },
        ],
      },
    });
    const wrapper = mount(PasswordHashingModal);
    await flushPromises();
    await wrapper.get('input').setValue(true);
    await wrapper.get('[data-test="enable"]').trigger('click');
    expect(ApiService.post).not.toHaveBeenCalled();
    expect(wrapper.get('[data-test="enable"]').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });
});
