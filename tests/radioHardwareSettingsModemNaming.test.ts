import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import RadioHardwareSettings from '@/components/configuration/RadioHardwareSettings.vue';
import { useSetupStore } from '@/stores/setup';
import { useSystemStore } from '@/stores/system';
import ApiService from '@/utils/api';

const apiMock = vi.hoisted(() => ({
  get: vi.fn().mockResolvedValue({ success: true, data: [] }),
  getSerialPorts: vi.fn().mockResolvedValue({ success: true, data: [] }),
  importConfig: vi.fn().mockResolvedValue({ success: true, data: {} }),
}));

vi.mock('@/utils/api', () => ({
  default: apiMock,
  ApiService: apiMock,
  API_SERVER_URL: '',
  apiClient: {},
}));

vi.mock('@/composables/useUnsavedChanges', () => ({
  useUnsavedChanges: () => ({
    showUnsavedModal: false,
    requestLeave: vi.fn().mockResolvedValue(true),
    handleDiscard: vi.fn(),
    handleSave: vi.fn(),
    handleCancel: vi.fn(),
  }),
}));

function mountComponent(config: Record<string, unknown>) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const systemStore = useSystemStore();
  systemStore.stats = { config } as never;
  vi.spyOn(systemStore, 'fetchStats').mockResolvedValue({ config } as never);
  const setupStore = useSetupStore();
  vi.spyOn(setupStore, 'fetchRadioPresets').mockResolvedValue(undefined);
  return mount(RadioHardwareSettings, {
    global: {
      plugins: [pinia],
      stubs: { RestartModal: true, UnsavedChangesModal: true },
    },
  });
}

function buttonWithText(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').find((button) => button.text().includes(text));
}

describe('RadioHardwareSettings modem transport naming', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it('hydrates legacy TCP data into canonical UI state, prefers canonical fields, and hides backend tokens', async () => {
    const wrapper = mountComponent({
      radio_type: 'pymc_tcp',
      pymc_tcp: { host: 'legacy.local', port: 5055, token: 'legacy-secret' },
      modem_tcp: { host: 'canonical.local', port: 6000, token: 'canonical-secret' },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('openHop Modem');
    expect(wrapper.text()).toContain('canonical.local');
    expect(wrapper.text()).toContain('6000');
    expect(wrapper.text()).not.toContain('legacy.local');
    expect(wrapper.text()).not.toContain('legacy-secret');
    expect(wrapper.text()).not.toContain('canonical-secret');
    expect(wrapper.text()).not.toContain('pymc_tcp firmware modem');
  });

  it('shows the configured token for each radio, independent of the blank editor', async () => {
    const config = {
      radio_type: 'modem_tcp',
      modem_tcp: { host: 'b.local', port: 5055 },
      radios: ['a', 'b'].map((id) => ({
        id,
        radio_type: 'modem_tcp',
        modem_tcp: { host: `${id}.local`, port: 5055 },
      })),
      fabric: { default_radio: 'b', tx_mode: 'bridge' },
    };
    const wrapper = mountComponent(config);
    const store = useSystemStore();
    store.stats = {
      config,
      modem_tcp_token_status: { top_level: true, by_radio: { a: true, b: true } },
    } as never;
    await flushPromises();

    expect(wrapper.text()).toContain('b.local');
    expect(wrapper.text()).toMatch(/TCP Token\s*Configured/);
    await wrapper.get('select').setValue('a');
    await flushPromises();
    expect(wrapper.text()).toContain('a.local');
    expect(wrapper.text()).toMatch(/TCP Token\s*Configured/);
    // A refresh with an explicit empty override must not pick up the top-level token.
    store.stats = {
      config,
      modem_tcp_token_status: { top_level: true, by_radio: { a: false, b: true } },
    } as never;
    await flushPromises();
    expect(wrapper.text()).toMatch(/TCP Token\s*Not set/);
    await wrapper.get('select').setValue('b');
    await flushPromises();
    expect(wrapper.text()).toMatch(/TCP Token\s*Configured/);
    await buttonWithText(wrapper, 'Edit Settings')!.trigger('click');
    expect(wrapper.get<HTMLInputElement>('input[type="password"]').element.value).toBe('');
    await buttonWithText(wrapper, 'Save Changes')!.trigger('click');
    await flushPromises();
    expect(apiMock.importConfig).toHaveBeenCalledOnce();
    expect(JSON.stringify(apiMock.importConfig.mock.calls[0])).not.toContain('token');
    wrapper.unmount();
  });

  it.each([
    [true, 'Configured'],
    [false, 'Not set'],
    [undefined, 'Unknown'],
  ] as const)(
    'uses the single-radio status %s without hydrating secrets',
    async (present, label) => {
      const config = { radio_type: 'modem_tcp', modem_tcp: { host: 'single.local', port: 5055 } };
      const wrapper = mountComponent(config);
      if (present !== undefined) {
        useSystemStore().stats = {
          config,
          modem_tcp_token_status: { top_level: present, by_radio: {} },
        } as never;
      }
      await flushPromises();
      expect(wrapper.text()).toContain(`TCP Token${label}`);
      await buttonWithText(wrapper, 'Edit Settings')!.trigger('click');
      const input = wrapper.get<HTMLInputElement>('input[type="password"]');
      expect(input.element.value).toBe('');
      if (present) expect(input.attributes('placeholder')).toContain('Leave blank');
      wrapper.unmount();
    },
  );

  it('keeps the inherited default type when saving a different radio with a blank token', async () => {
    const wrapper = mountComponent({
      radio_type: 'modem_tcp',
      modem_tcp: { host: 'b.local', port: 5055 },
      radios: ['a', 'b'].map((id) => ({ id, modem_tcp: { host: `${id}.local`, port: 5055 } })),
      fabric: { default_radio: 'b', tx_mode: 'bridge' },
    });
    await flushPromises();
    await wrapper.get('select').setValue('a');
    await flushPromises();
    expect(wrapper.text()).toContain('a.local');
    await buttonWithText(wrapper, 'Edit Settings')!.trigger('click');
    await buttonWithText(wrapper, 'Save Changes')!.trigger('click');
    await flushPromises();

    expect(apiMock.importConfig).toHaveBeenCalledOnce();
    const [payload] = apiMock.importConfig.mock.calls[0]!;
    expect(payload.radio_type).toBe('modem_tcp');
    expect(payload.modem_tcp).toEqual({ host: 'b.local', port: 5055 });
    expect(JSON.stringify(payload)).not.toContain('token');
    wrapper.unmount();
  });

  it('saves only canonical names and omits an untouched token', async () => {
    const wrapper = mountComponent({
      radio_type: 'pymc_tcp',
      pymc_tcp: { host: 'legacy.local', port: 5055, token: '[REDACTED]' },
    });
    await flushPromises();

    await buttonWithText(wrapper, 'Edit Settings')!.trigger('click');
    await buttonWithText(wrapper, 'Save Changes')!.trigger('click');
    await flushPromises();

    expect(ApiService.importConfig).toHaveBeenCalledWith({
      radio_type: 'modem_tcp',
      modem_tcp: { host: 'legacy.local', port: 5055 },
    });
  });

  it('submits a newly entered token under the canonical section', async () => {
    const wrapper = mountComponent({
      radio_type: 'modem_tcp',
      modem_tcp: { host: 'modem.local', port: 5055 },
    });
    await flushPromises();

    await buttonWithText(wrapper, 'Edit Settings')!.trigger('click');
    const tokenInput = wrapper.find('input[type="password"]');
    expect(tokenInput.exists()).toBe(true);
    await tokenInput.setValue('new-user-token');
    await buttonWithText(wrapper, 'Save Changes')!.trigger('click');
    await flushPromises();

    expect(ApiService.importConfig).toHaveBeenCalledWith({
      radio_type: 'modem_tcp',
      modem_tcp: { host: 'modem.local', port: 5055, token: 'new-user-token' },
    });
  });
});
