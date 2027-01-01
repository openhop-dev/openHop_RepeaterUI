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


describe('RadioHardwareSettings RX register patch', () => {
  const pins = { bus_id: 0, cs_id: 0, cs_pin: -1, reset_pin: 18, busy_pin: 5, irq_pin: 6, txen_pin: -1, rxen_pin: -1 };
  const air = { frequency: 869618000, bandwidth: 62500, spreading_factor: 8, coding_rate: 8, tx_power: 14, preamble_length: 32 };

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it.each([
    [undefined, '0x08B5'], [null, '0x08B5'], [0x08B5, '0x08B5'],
    [0x08A3, '0x08A3'], ['0x8A3', '0x08A3'], ['none', 'none'], [false, 'none'],
  ])('loads the saved selection %s', async (value, expected) => {
    const wrapper = mountComponent({ radio_type: 'sx1262', radio: air, sx1262: { ...pins, register_patch: value } });
    await flushPromises();
    await buttonWithText(wrapper, 'Edit Settings')!.trigger('click');
    expect(wrapper.get<HTMLSelectElement>('#rx-register-patch').element.value).toBe(expected);
    wrapper.unmount();
  });

  it.each(['sx1262', 'sx1262_ch341'])('saves all three choices through the existing API for %s', async (radioType) => {
    for (const [choice, expected] of [['0x08B5', 0x08B5], ['0x08A3', 0x08A3], ['none', 'none']] as const) {
      apiMock.importConfig.mockClear();
      const wrapper = mountComponent({ radio_type: radioType, radio: air, sx1262: pins });
      await flushPromises();
      await buttonWithText(wrapper, 'Edit Settings')!.trigger('click');
      await wrapper.get('#rx-register-patch').setValue(choice);
      if (choice === 'none') expect(wrapper.text()).toContain('Disabling the workaround');
      await buttonWithText(wrapper, 'Save Changes')!.trigger('click');
      await flushPromises();
      expect(apiMock.importConfig).toHaveBeenCalledOnce();
      expect(apiMock.importConfig.mock.calls[0]![0].sx1262.register_patch).toBe(expected);
      wrapper.unmount();
    }
  });

  it.each(['a', 'b'])('inherits the global patch and changes only selected radio %s', async (selected) => {
    const radios = ['a', 'b'].map((id, index) => ({ id, radio_type: 'sx1262', radio: air, sx1262: { ...pins, cs_id: index, reset_pin: 18 + index, busy_pin: 5 + index * 2, irq_pin: 6 + index * 2 } }));
    const config = { radio_type: 'sx1262', radio: air, sx1262: { ...pins, register_patch: 0x08A3 }, radios, fabric: { default_radio: 'b', tx_mode: 'bridge' } };
    const wrapper = mountComponent(config);
    await flushPromises();
    await wrapper.get('select').setValue(selected);
    await flushPromises();
    await buttonWithText(wrapper, 'Edit Settings')!.trigger('click');
    expect(wrapper.get<HTMLSelectElement>('#rx-register-patch').element.value).toBe('0x08A3');
    await wrapper.get('#rx-register-patch').setValue('none');
    await buttonWithText(wrapper, 'Save Changes')!.trigger('click');
    await flushPromises();
    const payload = apiMock.importConfig.mock.calls[0]![0];
    const index = selected === 'a' ? 0 : 1;
    expect(payload.radios[index].sx1262.register_patch).toBe('none');
    expect(payload.radios[1 - index]).toEqual(radios[1 - index]);
    expect(payload.sx1262.register_patch).toBe(0x08A3);
    wrapper.unmount();
  });

  it('hides the native workaround for external modems', async () => {
    const wrapper = mountComponent({ radio_type: 'modem_tcp', modem_tcp: { host: 'modem.local' } });
    await flushPromises();
    await buttonWithText(wrapper, 'Edit Settings')!.trigger('click');
    expect(wrapper.find('#rx-register-patch').exists()).toBe(false);
    wrapper.unmount();
  });
});
