import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import PolicyEngineSettings from '@/components/configuration/PolicyEngineSettings.vue';
import SensorManagerSettings from '@/components/configuration/SensorManagerSettings.vue';
import RadioFrontendSettings from '@/components/configuration/RadioFrontendSettings.vue';
import { setLocale } from '@/i18n';

const api = vi.hoisted(() => ({
  getRadioFrontend: vi.fn(),
  setRadioFrontend: vi.fn(),
  getSensorTypes: vi.fn(),
  getSensorConfig: vi.fn(),
  updateSensorConfig: vi.fn(),
  getPolicyDocument: vi.fn(),
  updatePolicyDocument: vi.fn(),
}));
vi.mock('@/utils/api', () => ({ ApiService: api, default: api }));
vi.mock('@/composables/useUnsavedChanges', () => ({
  useUnsavedChanges: () => ({
    showUnsavedModal: false,
    requestLeave: vi.fn(),
    handleDiscard: vi.fn(),
    handleSave: vi.fn(),
    handleCancel: vi.fn(),
  }),
}));

describe('settings locale changes', () => {
  beforeEach(() => vi.clearAllMocks());
  it('updates live controls and hints without resetting a draft or contacting the modem', async () => {
    api.getRadioFrontend.mockResolvedValue({
      success: true,
      data: {
        available: true,
        supports: { agc_reset_interval_seconds: true, rx_boosted_gain: true },
        running: { agc_reset_interval_seconds: 32, rx_boosted_gain: true },
        configured: {},
      },
    });
    const wrapper = mount(RadioFrontendSettings, { props: { editing: false } });
    await flushPromises();
    await wrapper.setProps({ editing: true });
    await wrapper.get('[data-testid="frontend-agc-input"]').setValue(80);
    await wrapper.get('[data-testid="frontend-rx_boosted_gain-input"]').setValue('off');
    expect(wrapper.text()).toContain('Radio RX Boosted Gain');
    setLocale('de');
    await nextTick();
    expect(wrapper.text()).toContain('Verstärkte RX-Verstärkung');
    expect(wrapper.get('[data-testid="frontend-agc-hint"]').text()).toContain('Sekunden');
    expect(wrapper.get('[data-testid="frontend-rx_boosted_gain-input"]').text()).toContain('Aus');
    expect(
      (wrapper.get('[data-testid="frontend-agc-input"]').element as HTMLInputElement).value,
    ).toBe('80');
    expect(
      (wrapper.get('[data-testid="frontend-rx_boosted_gain-input"]').element as HTMLSelectElement)
        .value,
    ).toBe('off');
    expect(api.getRadioFrontend).toHaveBeenCalledTimes(1);
    expect(api.setRadioFrontend).not.toHaveBeenCalled();
    wrapper.unmount();
  });
  it('retranslates frontend validation while preserving backend diagnostics literally', async () => {
    api.getRadioFrontend.mockResolvedValue({
      success: true,
      data: {
        available: true,
        supports: { agc_reset_interval_seconds: true },
        running: { agc_reset_interval_seconds: 32 },
        configured: {},
      },
    });
    const wrapper = mount(RadioFrontendSettings, { props: { editing: false } });
    await flushPromises();
    await wrapper.setProps({ editing: true });
    await wrapper.get('[data-testid="frontend-agc-input"]').setValue(5000);
    const card = wrapper.vm as unknown as { validate(): string; apply(): Promise<boolean> };
    expect(card.validate()).toContain('whole number of seconds');
    setLocale('de');
    await nextTick();
    expect(wrapper.get('[data-testid="frontend-error"]').text()).toContain('ganze Anzahl');
    await wrapper.get('[data-testid="frontend-agc-input"]').setValue(80);
    const diagnostic = 'settings.RadioFrontendSettings.failedToApplyRfFrontEndSettings';
    api.setRadioFrontend.mockResolvedValue({ success: false, error: diagnostic });
    expect(await card.apply()).toBe(false);
    setLocale('en');
    await nextTick();
    expect(wrapper.get('[data-testid="frontend-error"]').text()).toBe(diagnostic);
    wrapper.unmount();
  });

  it('translates built-in sensor schema fields and preserves custom schema text and draft passwords', async () => {
    api.getSensorTypes.mockResolvedValue({
      success: true,
      data: {
        types: [
          {
            type: 'openhop_modem',
            name: 'openHop Modem',
            description: '',
            settings: [
              {
                key: 'password',
                type: 'string',
                label: 'Password',
                help: 'Basic auth password (not stored in API responses)',
                default: '',
              },
            ],
          },
          {
            type: 'custom_probe',
            name: 'My custom probe',
            description: '',
            settings: [
              {
                key: 'password',
                type: 'string',
                label: 'Custom diagnostic title',
                help: 'settings.SensorManagerSettings.editSensors',
                default: '',
              },
            ],
          },
        ],
      },
    });
    api.getSensorConfig.mockResolvedValue({
      success: true,
      data: {
        enabled: true,
        poll_interval_seconds: 30,
        auto_install_packages: false,
        definitions: [],
      },
    });
    const wrapper = mount(SensorManagerSettings, {
      global: { stubs: { RestartModal: true, UnsavedChangesModal: true, Spinner: true } },
    });
    await flushPromises();
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Edit Sensors')!
      .trigger('click');
    await wrapper
      .findAll('button')
      .find((button) => button.text() === '+ Add Sensor')!
      .trigger('click');
    await wrapper.get('select').setValue('openhop_modem');
    await wrapper.get('input[type="password"]').setValue('draft-secret');
    setLocale('de');
    await nextTick();
    expect(wrapper.text()).toContain('Passwort');
    expect(wrapper.text()).toContain('nicht in API-Antworten');
    expect((wrapper.get('input[type="password"]').element as HTMLInputElement).value).toBe(
      'draft-secret',
    );
    expect(api.getSensorConfig).toHaveBeenCalledTimes(1);
    expect(api.updateSensorConfig).not.toHaveBeenCalled();
    await wrapper.get('select').setValue('custom_probe');
    expect(wrapper.text()).toContain('Custom diagnostic title');
    expect(wrapper.text()).toContain('settings.SensorManagerSettings.editSensors');
    wrapper.unmount();
  });

  it('updates policy option labels without resetting rule drafts or saving policy values', async () => {
    api.getPolicyDocument.mockResolvedValue({
      success: true,
      data: {
        policy_engine: { enabled: true, default_action: 'allow', rules: [], objects: {} },
        groups: { channel_hashes: [], pubkeys: [] },
      },
    });
    const wrapper = mount(PolicyEngineSettings, {
      global: { stubs: { UnsavedChangesModal: true, Spinner: true } },
    });
    await flushPromises();
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Edit Settings')!
      .trigger('click');
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Add Rule')!
      .trigger('click');
    const modal = new DOMWrapper(document.querySelector('.modal-backdrop')!);
    await modal.get('input[placeholder="Block noisy channel route"]').setValue('keep-this-rule');
    const action = modal
      .findAll('select')
      .find((select) =>
        select.findAll('option').some((option) => option.attributes('value') === 'drop'),
      )!;
    await action.setValue('drop');
    setLocale('de');
    await nextTick();
    expect(action.text()).toContain('Verwerfen');
    expect((action.element as HTMLSelectElement).value).toBe('drop');
    expect(
      (modal.get('input[placeholder="Störende Kanalroute blockieren"]').element as HTMLInputElement)
        .value,
    ).toBe('keep-this-rule');
    expect(api.getPolicyDocument).toHaveBeenCalledTimes(1);
    expect(api.updatePolicyDocument).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
