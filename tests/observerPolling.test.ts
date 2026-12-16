import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createPinia } from 'pinia';
import { setLocale } from '@/i18n';
import { navigationItems, type NavItemConfig } from '@/config/navigation';
import ApiService from '@/utils/api';
import type { ObserverPollingResponse, ObserverPollingSettings } from '@/generated/openapi';
import Configuration from '@/views/Configuration.vue';

const system = {
  stats: { config: { mqtt_brokers: {} as Record<string, unknown> } },
  fetchStats: vi.fn(),
};
vi.mock('@/stores/system', () => ({ useSystemStore: () => system }));
vi.mock('@/stores/dataService', () => ({ useDataService: () => ({ ensure: vi.fn() }) }));

const firstKey = 'ab'.repeat(32);
const secondKey = 'cd'.repeat(32);
const defaults: ObserverPollingSettings = {
  enabled: false,
  url: '',
  broker: '',
  radio: '',
  requests: false,
  interval_minutes: 60,
  status_hours: 6,
  limit: 8,
  gps: false,
  targets: [],
};
const snapshot: ObserverPollingResponse['data'] = {
  revision: 'rev-1',
  settings: defaults,
  brokers: ['east', 'west'],
  radios: ['roof', 'yard'],
  state: 'disabled',
  detail: 'Polling is off.',
  poll_key: null,
  active_broker: null,
  targets: [],
  history: [],
};

const enabledSettings = { ...defaults, enabled: true, radio: 'roof', broker: 'east' };
const enabledSnapshot = {
  ...snapshot,
  state: 'ready',
  detail: 'Waiting for next interval.',
  settings: enabledSettings,
};
const east = { name: 'east', enabled: true, format: 'letsmesh', host: 'east.example', port: 443 };
const west = { ...east, name: 'west', host: 'west.example', format: 'waev' };
const master = '[data-testid="poll-enabled"]';
const brokerSwitch = '[data-testid="broker-polling"]';
const readPolling = vi.fn();

beforeEach(() => {
  system.stats.config.mqtt_brokers = { brokers: [east, west] };
  readPolling.mockReset().mockResolvedValue({ success: true, data: snapshot });
  vi.spyOn(ApiService, 'get').mockImplementation(async (url) => {
    if (url === '/observer_polling') return readPolling();
    if (url === '/mqtt_status')
      return { success: true, data: { handler_active: true, brokers: [] } };
    if (url === '/broker_presets') return { success: true, data: [] };
    throw new Error(`Unexpected GET: ${url}`);
  });
  vi.spyOn(ApiService, 'post').mockRejectedValue(new Error('Unexpected write'));
});
enableAutoUnmount(afterEach);
afterEach(() => {
  vi.restoreAllMocks();
  setLocale('en');
  localStorage.clear();
});

type Snapshot = ObserverPollingResponse['data'];
function saved(polling: Snapshot, restart_required = false) {
  return { success: true, data: { persisted: true, restart_required, polling } };
}
function deferWrite(data: Snapshot, reset = false) {
  let finish!: () => void;
  const response = new Promise<ObserverPollingResponse | ReturnType<typeof saved>>((resolve) => {
    finish = () => resolve(reset ? { success: true, data } : saved(data));
  });
  vi.mocked(ApiService.post).mockReturnValueOnce(response);
  return finish;
}

async function openPanel() {
  const empty = { template: '<div />' };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/configuration', component: Configuration },
      { path: '/cad-calibration', component: empty },
      { path: '/other', component: empty },
    ],
  });
  await router.push('/configuration?tab=observer');
  const wrapper = mount(
    { template: '<router-view />' },
    {
      global: {
        plugins: [createPinia(), router],
        stubs: { RadioSettings: true, RestartModal: true, Teleport: true },
      },
    },
  );
  await flushPromises();
  function button(label: string, index = 0) {
    const match = wrapper.findAll<HTMLButtonElement>('button').filter((b) => b.text() === label)[
      index
    ];
    if (!match) throw new Error(`Missing button: ${label}`);
    return match;
  }
  const edit = () => button('Edit Settings').trigger('click');
  const save = () => button('Save Settings').trigger('click');
  const toggle = () => wrapper.get(master).trigger('click');
  return { wrapper, router, button, edit, save, toggle };
}

describe('Observer polling in MQTT settings', () => {
  it('places one opt-in switch below Neighbour Publishing, with one native save and cancel', async () => {
    const flatten = (items: NavItemConfig[]): NavItemConfig[] =>
      items.flatMap((item) => [item, ...flatten(item.children ?? [])]);
    expect(flatten(navigationItems).some((item) => item.params?.tab === 'observer-polling')).toBe(
      false,
    );
    const { wrapper, edit, toggle, button } = await openPanel();
    expect(readPolling).toHaveBeenCalledTimes(1);
    expect(
      wrapper
        .findAll('h3')
        .map((h) => h.text())
        .slice(-2),
    ).toEqual(['Neighbour Publishing', 'Observer Polling']);
    expect(wrapper.text()).toContain(snapshot.detail);
    expect(wrapper.find('[data-testid="poll-history"]').exists()).toBe(false);
    expect(wrapper.find('[name="broker"]').exists()).toBe(false);
    await edit();
    expect(wrapper.get(master).attributes()).toMatchObject({
      role: 'switch',
      'aria-checked': 'false',
      type: 'button',
    });
    expect(wrapper.find('[name="broker"]').exists()).toBe(false);
    await toggle();
    expect(wrapper.get(master).attributes('aria-checked')).toBe('true');
    expect(wrapper.findAll('button').filter((b) => b.text() === 'Save Settings')).toHaveLength(1);
    expect(wrapper.find('form').exists()).toBe(false);
    expect(wrapper.text()).toMatch(/direct neighbors only/i);
    expect(wrapper.text()).toMatch(/no relay.*flood/i);
    expect(wrapper.text()).toMatch(/separate.*key/i);
    expect(wrapper.text()).toMatch(/passwordless guest/i);
    expect(wrapper.text()).not.toMatch(/poll now/i);
    expect(wrapper.find('input[type="password"]').exists()).toBe(false);
    for (const name of ['requests', 'gps']) {
      expect(wrapper.get<HTMLInputElement>(`[name="${name}"]`).element.checked).toBe(false);
    }
    await button('Cancel').trigger('click');
    await edit();
    expect(wrapper.get(master).attributes('aria-checked')).toBe('false');
    expect(ApiService.post).not.toHaveBeenCalled();
  });
  it('applies only on Save, sending the complete revisioned draft once and reading back the result', async () => {
    const { wrapper, edit, toggle, button } = await openPanel();
    await edit();
    const settings: ObserverPollingSettings = {
      ...defaults,
      enabled: true,
      radio: 'roof',
      url: 'https://coordinator.example',
      requests: true,
      interval_minutes: 30,
      status_hours: 12,
      limit: 2,
      gps: true,
      targets: [firstKey, secondKey],
    };
    const save = button('Save Settings');
    await toggle();
    await wrapper.get('[name="radio"]').setValue('roof');
    await wrapper.get('[name="url"]').setValue(settings.url);
    await wrapper.get('[name="requests"]').setValue(true);
    await wrapper.get('[name="interval_minutes"]').setValue('30');
    await wrapper.get('[name="status_hours"]').setValue('12');
    await wrapper.get('[name="limit"]').setValue('2');
    await wrapper.get('[name="gps"]').setValue(true);
    await wrapper.get('textarea').setValue(` ${firstKey} \n\n${secondKey}`);
    expect(save.element.disabled).toBe(false);
    expect(ApiService.post).not.toHaveBeenCalled();
    const finish = deferWrite({
      ...snapshot,
      revision: 'rev-2',
      settings,
      state: 'ready',
      detail: 'Waiting for next interval.',
      poll_key: 'ef'.repeat(32),
      active_broker: 'east',
    });
    await save.trigger('click');
    await save.trigger('click');
    expect(save.element.disabled).toBe(true);
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
      polling: {
        revision: snapshot.revision,
        settings,
      },
    });
    finish();
    await flushPromises();
    expect(wrapper.text()).toContain('Waiting for next interval.');
    expect(wrapper.text()).toContain('ef'.repeat(32));
    expect(wrapper.text()).toContain('Active broker: east');
    expect(wrapper.getComponent({ name: 'RestartModal' }).props('modelValue')).toBe(false);
    expect(wrapper.find('[name="broker"]').exists()).toBe(false);
    await edit();
    await toggle();
    expect(wrapper.find('[data-testid="poll-history"]').exists()).toBe(false);
    expect(wrapper.find('[name="gps"]').exists()).toBe(false);
    await button('Save Settings').trigger('click');
    expect(ApiService.post).toHaveBeenLastCalledWith('/update_mqtt_config', {
      polling: {
        revision: 'rev-2',
        settings: { ...settings, enabled: false },
      },
    });
  });
  it('designates one broker from its modal without modifying broker payloads or saving early', async () => {
    const { wrapper, edit, button, save } = await openPanel();
    await edit();
    await button('Edit', 0).trigger('click');
    const poll = wrapper.get(brokerSwitch);
    expect(poll.attributes()).toMatchObject({ role: 'switch', 'aria-checked': 'false' });
    expect(
      wrapper
        .get('[data-dialog-form]')
        .findAll('button[role="switch"]')
        .slice(-2)
        .map((el) => el.attributes('aria-label')),
    ).toEqual(['Publish Neighbours', 'Enable polling through this broker']);
    await poll.trigger('click');
    await wrapper.get('.modal-btn-cancel').trigger('click');
    expect(wrapper.get(master).attributes('aria-checked')).toBe('false');
    await button('Edit', 0).trigger('click');
    await wrapper.get(brokerSwitch).trigger('click');
    await wrapper.get('[data-dialog-form]').trigger('submit');
    expect(wrapper.get(master).attributes('aria-checked')).toBe('true');
    const selected = wrapper.get<HTMLSelectElement>('[name="broker"]');
    expect(selected.element.value).toBe('east');
    await selected.setValue('west');
    await button('Edit', 0).trigger('click');
    expect(wrapper.get(brokerSwitch).attributes('aria-checked')).toBe('false');
    await wrapper.get(brokerSwitch).trigger('click');
    await wrapper.get('[data-dialog-form]').trigger('submit');
    expect(selected.element.value).toBe('east');
    await wrapper.get('[name="radio"]').setValue('roof');
    expect(ApiService.post).not.toHaveBeenCalled();
    const settings = { ...defaults, enabled: true, broker: 'east', radio: 'roof' };
    vi.mocked(ApiService.post).mockResolvedValueOnce(saved({ ...snapshot, settings }));
    await save();
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
      polling: { revision: snapshot.revision, settings },
    });
  });
  it('preserves the selected broker through a rename in a single combined save and requires restart', async () => {
    const initial = { ...defaults, enabled: true, broker: 'east', radio: 'roof' };
    readPolling.mockResolvedValueOnce({ success: true, data: { ...snapshot, settings: initial } });
    const { wrapper, edit, button, save } = await openPanel();
    await edit();
    await button('Edit').trigger('click');
    expect(wrapper.get(brokerSwitch).attributes('aria-checked')).toBe('true');
    await wrapper.get('input[placeholder="Broker Name"]').setValue('renamed');
    await wrapper.get('[data-dialog-form]').trigger('submit');
    expect(wrapper.get<HTMLSelectElement>('[name="broker"]').element.value).toBe('renamed');
    expect(wrapper.get('[name="broker"]').text()).not.toContain('east');
    const settings = { ...initial, broker: 'renamed' };
    vi.mocked(ApiService.post).mockResolvedValueOnce(saved({ ...snapshot, settings }, true));
    await save();
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
      '/update_mqtt_config',
      expect.objectContaining({
        brokers: [
          expect.objectContaining({ name: 'renamed', previous_name: 'east', neighbors: false }),
          expect.objectContaining({ name: 'west' }),
        ],
        neighbors: { enabled: true, interval_hours: 24 },
        polling: { revision: snapshot.revision, settings },
      }),
    );
    const body = vi.mocked(ApiService.post).mock.calls[0][1] as { brokers: unknown[] };
    expect(JSON.stringify(body.brokers)).not.toMatch(/polling/i);
    expect(wrapper.getComponent({ name: 'RestartModal' }).props('modelValue')).toBe(true);
  });
  it.each(['deselect', 'disable', 'remove'])(
    'does not switch to automatic routing on broker %s',
    async (action) => {
      const initial = {
        ...defaults,
        enabled: true,
        broker: 'east',
        radio: 'roof',
        url: 'https://coordinator.example',
      };
      readPolling.mockResolvedValueOnce({
        success: true,
        data: { ...snapshot, settings: initial },
      });
      const { wrapper, edit, button, save } = await openPanel();
      await edit();
      if (action === 'remove') {
        await wrapper.get('button[title="Remove"]').trigger('click');
      } else {
        await button('Edit').trigger('click');
        await wrapper
          .get(action === 'disable' ? '[data-dialog-form] [aria-label="Enabled"]' : brokerSwitch)
          .trigger('click');
        await wrapper.get('[data-dialog-form]').trigger('submit');
      }
      expect(wrapper.get(master).attributes('aria-checked')).toBe('false');
      await save();
      expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
        '/update_mqtt_config',
        expect.objectContaining({
          polling: {
            revision: snapshot.revision,
            settings: expect.objectContaining({ enabled: false }),
          },
        }),
      );
    },
  );
  it('blocks an ambiguous broker name rather than silently routing to another broker', async () => {
    readPolling.mockResolvedValueOnce({ success: true, data: enabledSnapshot });
    const { wrapper, edit, button } = await openPanel();
    await edit();
    await button('Edit', 1).trigger('click');
    await wrapper.get('input[placeholder="Broker Name"]').setValue('east');
    await wrapper.get('[data-dialog-form]').trigger('submit');
    expect(button('Save Settings').element.disabled).toBe(true);
    expect(wrapper.get('[role="alert"]').text()).toContain('unique name');
    expect(ApiService.post).not.toHaveBeenCalled();
  });
  it('filters broker options against the draft, keeping additional server-expanded presets', async () => {
    const candidates = [
      east,
      west,
      { ...east, format: 'meshcoretomqtt', name: 'north' },
      { ...east, name: 'custom', base_topic: 'custom' },
      { ...east, name: 'native', format: 'mqtt' },
      { ...east, name: 'disabled', enabled: false },
    ];
    system.stats.config.mqtt_brokers = { brokers: candidates };
    readPolling.mockResolvedValueOnce({
      success: true,
      data: { ...snapshot, brokers: [...candidates.map((b) => b.name), 'preset'] },
    });
    const { wrapper, edit, button, toggle } = await openPanel();
    await edit();
    await toggle();
    expect(
      wrapper.findAll('select[name="broker"] option').map((o) => o.attributes('value')),
    ).toEqual(['', 'east', 'west', 'north', 'preset']);
    for (const index of [3, 4, 5]) {
      await button('Edit', index).trigger('click');
      expect(wrapper.get<HTMLButtonElement>(brokerSwitch).element.disabled).toBe(true);
      await wrapper.get('.modal-btn-cancel').trigger('click');
    }
    expect(ApiService.post).not.toHaveBeenCalled();
  });
  it.each(['unsupported', 'load error', 'incomplete', 'off'])(
    'preserves ordinary MQTT saves when polling is %s',
    async (state) => {
      if (state === 'unsupported') readPolling.mockRejectedValueOnce(new Error('HTTP 404'));
      if (state === 'load error') readPolling.mockRejectedValueOnce(new Error('Unavailable'));
      if (state === 'incomplete')
        readPolling.mockResolvedValueOnce({
          success: true,
          data: { ...snapshot, settings: { enabled: true, targets: [] } },
        });
      const { wrapper, edit, button, save } = await openPanel();
      await edit();
      expect(wrapper.find(master).exists()).toBe(state === 'off');
      await button('Edit').trigger('click');
      expect(wrapper.find(brokerSwitch).exists()).toBe(state === 'off');
      await wrapper.get('.modal-btn-cancel').trigger('click');
      await wrapper.get('input[placeholder="TEST"]').setValue('BOS');
      vi.mocked(ApiService.post).mockResolvedValueOnce({
        success: true,
        data: { persisted: true, restart_required: true },
      });
      await save();
      await flushPromises();
      expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
        '/update_mqtt_config',
        expect.objectContaining({ iata_code: 'BOS', brokers: expect.any(Array) }),
      );
      expect(vi.mocked(ApiService.post).mock.calls[0][1]).not.toHaveProperty('polling');
      expect(wrapper.getComponent({ name: 'RestartModal' }).props('modelValue')).toBe(true);
    },
  );
  it('includes unchanged enabled polling on MQTT changes and keeps the editor open for an unconfirmed save', async () => {
    readPolling.mockResolvedValueOnce({ success: true, data: enabledSnapshot });
    const { wrapper, edit, save } = await openPanel();
    await edit();
    await wrapper.get('input[placeholder="TEST"]').setValue('BOS');
    vi.mocked(ApiService.post).mockResolvedValueOnce({
      success: true,
      data: { persisted: true, restart_required: true },
    });
    await save();
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
      '/update_mqtt_config',
      expect.objectContaining({
        iata_code: 'BOS',
        polling: { revision: snapshot.revision, settings: enabledSettings },
      }),
    );
    expect(wrapper.get('[role="alert"]').text()).toContain('Could not confirm');
    expect(wrapper.get<HTMLInputElement>('input[placeholder="TEST"]').element.value).toBe('BOS');
    expect(wrapper.getComponent({ name: 'RestartModal' }).props('modelValue')).toBe(false);
  });
  it('does not restart MQTT when a polling edit is reverted', async () => {
    const { wrapper, edit, toggle, save } = await openPanel();
    await edit();
    await toggle();
    await toggle();
    await save();
    await flushPromises();
    expect(ApiService.post).not.toHaveBeenCalled();
    expect(wrapper.getComponent({ name: 'RestartModal' }).props('modelValue')).toBe(false);
  });
  it('defaults to all radios without automatically selecting a local broker', async () => {
    const { wrapper, button, edit, toggle } = await openPanel();
    await edit();
    await toggle();
    const save = button('Save Settings');
    expect(save.element.disabled).toBe(true);
    expect(wrapper.text()).toContain('Select an MQTT broker');
    expect(wrapper.get<HTMLInputElement>('[name="requests"]').element.disabled).toBe(true);
    await wrapper.get('[name="broker"]').setValue('east');
    const radio = wrapper.get<HTMLSelectElement>('[name="radio"]');
    expect(radio.element.selectedOptions[0].textContent).toBe('All Radios (Auto)');
    expect(radio.element.value).toBe('');
    expect(Array.from(radio.element.options, (o) => o.value)).toEqual(['', 'roof', 'yard']);
    await wrapper.get('textarea').setValue(firstKey);
    expect(save.element.disabled).toBe(false);
    await button('Save Settings').trigger('click');
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
      polling: {
        revision: snapshot.revision,
        settings: {
          ...defaults,
          enabled: true,
          broker: 'east',
          radio: '',
          targets: [firstKey],
        },
      },
    });
  });
  it('shows automatic fallback for a removed radio and lets the owner clear the preference', async () => {
    readPolling.mockResolvedValue({
      success: true,
      data: { ...enabledSnapshot, radios: ['yard'] },
    });
    const { wrapper, edit, save, button } = await openPanel();
    expect(wrapper.text()).toContain('roof was removed');
    await edit();
    const radio = wrapper.get<HTMLSelectElement>('[name="radio"]');
    expect(radio.element.value).toBe('roof');
    expect(radio.element.selectedOptions[0].textContent).toContain('roof');
    expect(radio.element.selectedOptions[0].disabled).toBe(true);
    expect(wrapper.text()).not.toContain('Choose a radio');
    expect(ApiService.post).not.toHaveBeenCalled();
    await radio.setValue('');
    expect(button('Save Settings').element.disabled).toBe(false);
    await save();
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
      polling: { revision: snapshot.revision, settings: { ...enabledSettings, radio: '' } },
    });
  });

  it('blocks invalid coordinator, schedule and key drafts in the parent editor', async () => {
    readPolling.mockResolvedValueOnce({
      success: true,
      data: {
        ...snapshot,
        radios: ['roof'],
        settings: { ...defaults, enabled: true, broker: 'east', targets: [firstKey] },
      },
    });
    const { wrapper, button, edit } = await openPanel();
    await edit();
    const save = button('Save Settings');
    const url = wrapper.get('[name="url"]');
    await url.setValue('https://coordinator.example');
    await wrapper.get('[name="requests"]').setValue(true);
    expect(save.element.disabled).toBe(false);
    for (const [field, invalid, valid] of [
      [
        'url',
        [
          '',
          'http://local.example',
          'https://',
          'https://user:pw@example.org',
          'https://example.org/?secret=foo',
          'https://example.org/#fragment',
          'https:///host',
          `https://example.org/${'a'.repeat(100)}`,
        ],
        'https://coordinator.example',
      ],
      ['interval_minutes', ['29', '1441', '30.5', ''], '1440'],
      ['limit', ['0', '9', '1.2', ''], '1'],
      ['targets', [firstKey.slice(1), 'zz'.repeat(32), `${firstKey}\n${secondKey}`], firstKey],
    ] as const) {
      const input = wrapper.get(`[name="${field}"]`);
      for (const value of invalid) {
        await input.setValue(value);
        expect(save.element.disabled, `${field}: ${value}`).toBe(true);
        await button('Save Settings').trigger('click');
      }
      await input.setValue(valid);
      expect(save.element.disabled).toBe(false);
    }
    await wrapper.get('[name="limit"]').setValue('8');
    await wrapper.get('textarea').setValue(`${firstKey}\n${firstKey.toUpperCase()}`);
    expect(save.element.disabled).toBe(true);
    expect(wrapper.findAll('[name="status_hours"] option').map((option) => option.text())).toEqual([
      '1',
      '3',
      '6',
      '12',
      '24',
    ]);
    expect(ApiService.post).not.toHaveBeenCalled();
  });
  it('keeps edits across refresh and failed writes without rebasing onto someone else’s revision', async () => {
    readPolling.mockRejectedValueOnce(new Error('Not available'));
    readPolling.mockResolvedValue({ success: true, data: enabledSnapshot });
    const { wrapper, edit, button } = await openPanel();
    expect(wrapper.text()).toContain('Not available');
    expect(wrapper.find('form').exists()).toBe(false);
    const refresh = async () => {
      await wrapper.get('[data-testid="poll-refresh"]').trigger('click');
      await flushPromises();
    };
    await refresh();
    await edit();
    const interval = wrapper.get<HTMLInputElement>('[name="interval_minutes"]');
    await interval.setValue('120');
    readPolling.mockResolvedValueOnce({
      success: true,
      data: { ...enabledSnapshot, detail: 'New status.' },
    });
    await refresh();
    expect(wrapper.text()).toContain('New status.');
    expect(interval.element.value).toBe('120');
    vi.mocked(ApiService.post).mockResolvedValueOnce({
      success: false,
      error: 'Revision conflict',
    });
    await button('Save Settings').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Revision conflict');
    expect(interval.element.value).toBe('120');
    readPolling.mockResolvedValueOnce({
      success: true,
      data: {
        ...snapshot,
        revision: 'rev-2',
        settings: { ...enabledSettings, interval_minutes: 90 },
      },
    });
    await refresh();
    expect(interval.element.value).toBe('120');
    expect(wrapper.text()).toContain('Settings changed elsewhere');
    await button('Save Settings').trigger('click');
    expect(ApiService.post).toHaveBeenCalledTimes(1);
    await button('Cancel').trigger('click');
    await edit();
    const reloaded = wrapper.get<HTMLInputElement>('[name="interval_minutes"]');
    expect(reloaded.element.value).toBe('90');
    await reloaded.setValue('150');
    await button('Save Settings').trigger('click');
    expect(ApiService.post).toHaveBeenLastCalledWith('/update_mqtt_config', {
      polling: {
        revision: 'rev-2',
        settings: { ...enabledSettings, interval_minutes: 150 },
      },
    });
  });
  it('saves an open broker choice from the single navigation dialog', async () => {
    readPolling.mockResolvedValueOnce({ success: true, data: enabledSnapshot });
    const { wrapper, router, edit, button } = await openPanel();
    await edit();
    await button('Edit', 1).trigger('click');
    await wrapper.get(brokerSwitch).trigger('click');
    const leave = router.push('/configuration?tab=radio');
    await flushPromises();
    const settings = { ...enabledSettings, broker: 'west' };
    vi.mocked(ApiService.post).mockResolvedValueOnce(saved({ ...enabledSnapshot, settings }));
    wrapper.getComponent({ name: 'UnsavedChangesModal' }).vm.$emit('save');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
      polling: { revision: snapshot.revision, settings },
    });
    await leave;
    expect(router.currentRoute.value.query.tab).toBe('radio');
  });
  it('protects the polling draft on tab and page navigation, including an in-flight dialog save', async () => {
    readPolling.mockResolvedValueOnce({ success: true, data: enabledSnapshot });
    const { wrapper, router, edit } = await openPanel();
    await edit();
    await wrapper.get('[name="gps"]').setValue(true);
    const switchTab = router.push('/configuration?tab=radio');
    await flushPromises();
    expect(router.currentRoute.value.query.tab).toBe('observer');
    const modal = wrapper.getComponent({ name: 'UnsavedChangesModal' });
    expect(modal.props('show')).toBe(true);
    expect(wrapper.findAllComponents({ name: 'UnsavedChangesModal' })).toHaveLength(1);
    modal.vm.$emit('cancel');
    await switchTab;
    expect(wrapper.get<HTMLInputElement>('[name="gps"]').element.checked).toBe(true);
    const finish = deferWrite({ ...snapshot, settings: { ...enabledSettings, gps: true } });
    const leave = router.push('/other');
    await flushPromises();
    expect(modal.props('show')).toBe(true);
    modal.vm.$emit('save');
    await flushPromises();
    expect(modal.props('isSaving')).toBe(true);
    await router.push('/configuration?tab=radio');
    expect(router.currentRoute.value.query.tab).toBe('observer');
    finish();
    await leave;
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
      polling: {
        revision: snapshot.revision,
        settings: { ...enabledSettings, gps: true },
      },
    });
    expect(modal.props('show')).toBe(false);
    await router.push('/other');
    expect(router.currentRoute.value.path).toBe('/other');
  });
  it('shows available readings inline, including zeroes, and omits absent values and raw data', async () => {
    const event = { key: firstKey, at: 1765400011.5, state: 'ok', method: 'status' };
    const history = [
      {
        ...event,
        radio: 'yard',
        battery_mv: 3750,
        temperature_c: 0,
        rssi: -101,
        snr: -4.25,
        uptime_secs: 100,
        raw: 'not for display',
      },
      { ...event, key: secondKey, snr: 0 },
      event,
    ];
    readPolling.mockResolvedValueOnce({
      success: true,
      data: {
        ...snapshot,
        settings: { ...defaults, enabled: true, broker: 'east', radio: 'roof' },
        history,
      },
    });
    const { wrapper } = await openPanel();
    const rows = wrapper.findAll('[data-testid="poll-history"] li');
    expect(rows).toHaveLength(3);
    expect(rows[0].text()).toContain('3.75 V');
    expect(rows[0].text()).toContain('Radio: yard');
    expect(rows[2].text()).not.toContain('Radio:');
    expect(rows[0].text()).toContain('0 °C');
    expect(rows[0].text()).toContain('RSSI -101 dBm');
    expect(rows[0].text()).toContain('SNR -4.25 dB');
    expect(rows[1].text()).toContain('SNR 0 dB');
    expect(rows[1].text()).not.toMatch(/RSSI|°C| V/);
    expect(rows[2].text()).not.toMatch(/SNR|RSSI|°C| V/);
    expect(wrapper.text()).not.toMatch(/not for display|NaN|undefined/);
  });
  it('shows manual and requested outcomes, times and history, clearing only the selected admin stop', async () => {
    const active = {
      ...snapshot,
      state: 'running',
      detail: 'Serving local and requested targets.',
      settings: {
        ...defaults,
        enabled: true,
        radio: 'roof',
        url: 'https://coordinator.example',
        requests: true,
        targets: [firstKey],
      },
      targets: [
        {
          key: firstKey,
          requested: false,
          state: 'ok',
          last_attempt: 1765400000.25,
          last_ok: 1765400001,
          misses: 0,
          role: 'polling',
        },
        {
          key: secondKey,
          requested: true,
          state: 'admin_stop',
          last_attempt: 1765400010,
          last_ok: null,
          misses: 3,
          role: 'excluded',
        },
      ],
      history: [{ key: secondKey, at: 1765400011.5, state: 'admin_stop', method: 'status' }],
    };
    readPolling.mockResolvedValueOnce({ success: true, data: active });
    const { wrapper, edit } = await openPanel();
    const [manual, requested] = wrapper.findAll('[data-testid="poll-target"]');
    expect(wrapper.findAll('[data-testid="poll-target"]')).toHaveLength(2);
    expect(manual.text()).toContain(firstKey);
    expect(manual.text()).toContain('Manual');
    expect(manual.text()).toContain('polling');
    expect(manual.text()).toContain(new Date(1765400000250).toLocaleString());
    expect(manual.text()).toContain(new Date(1765400001000).toLocaleString());
    expect(manual.find('button').exists()).toBe(false);
    expect(requested.text()).toContain(secondKey);
    expect(requested.text()).toContain('Requested');
    expect(requested.text()).toContain('Never');
    expect(requested.text()).toContain('Misses: 3');
    const history = wrapper.get('[data-testid="poll-history"]');
    expect(history.text()).toContain(secondKey);
    expect(history.text()).toContain('status');
    expect(history.text()).toContain(new Date(1765400011500).toLocaleString());
    const reset = requested.get<HTMLButtonElement>('button');
    expect(reset.text()).toMatch(/clear admin stop/i);
    await edit();
    await wrapper.get('textarea').setValue('draft in progress');
    vi.mocked(ApiService.post).mockRejectedValueOnce(new Error('Access not fixed'));
    await reset.trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Access not fixed');
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/observer_polling_reset', {
      revision: active.revision,
      key: secondKey,
    });
    const finish = deferWrite({ ...active, targets: [active.targets[0]] }, true);
    await reset.trigger('click');
    expect(reset.element.disabled).toBe(true);
    await reset.trigger('click');
    finish();
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).not.toContain('Clear admin stop');
    expect(wrapper.get<HTMLTextAreaElement>('textarea').element.value).toBe('draft in progress');
  });
  it('returns to the draft and shows a rejected navigation save beside the form', async () => {
    readPolling.mockResolvedValueOnce({ success: true, data: enabledSnapshot });
    const { wrapper, router, edit } = await openPanel();
    await edit();
    await wrapper.get('[name="interval_minutes"]').setValue('120');
    const leave = router.push('/other');
    await flushPromises();
    const modal = wrapper.getComponent({ name: 'UnsavedChangesModal' });
    vi.mocked(ApiService.post).mockRejectedValueOnce(new Error('Settings unavailable'));
    modal.vm.$emit('save');
    await flushPromises();
    expect(modal.props('show')).toBe(false);
    await leave;
    expect(router.currentRoute.value.query.tab).toBe('observer');
    expect(wrapper.get('[role="alert"]').text()).toContain('Settings unavailable');
    expect(wrapper.get<HTMLInputElement>('[name="interval_minutes"]').element.value).toBe('120');
    expect(ApiService.post).toHaveBeenCalledTimes(1);
  });
  it('adopts a refreshed revision once the server settings match the draft', async () => {
    readPolling.mockResolvedValueOnce({ success: true, data: enabledSnapshot });
    const { wrapper, edit, save } = await openPanel();
    await edit();
    const interval = wrapper.get('[name="interval_minutes"]');
    await interval.setValue('120');
    readPolling.mockResolvedValueOnce({
      success: true,
      data: {
        ...snapshot,
        revision: 'rev-2',
        settings: { ...enabledSettings, interval_minutes: 120 },
      },
    });
    await wrapper.get('[data-testid="poll-refresh"]').trigger('click');
    await flushPromises();
    await interval.setValue('150');
    await save();
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
      polling: {
        revision: 'rev-2',
        settings: { ...enabledSettings, interval_minutes: 150 },
      },
    });
  });
  it('explains optional envelopes and public keys in both languages without resetting edits', async () => {
    const { wrapper, edit, toggle } = await openPanel();
    await edit();
    await toggle();
    await wrapper.get('textarea').setValue(firstKey);
    expect(wrapper.text()).toContain('encrypted access envelopes');
    expect(wrapper.text()).toContain('Never enter a private key');
    setLocale('de');
    await flushPromises();
    expect(wrapper.text()).toContain('Observer-Abfragen');
    expect(wrapper.text()).toContain('verschlüsselte Zugangsdaten');
    expect(wrapper.get<HTMLTextAreaElement>('textarea').element.value).toBe(firstKey);
    expect(ApiService.post).not.toHaveBeenCalled();
  });
});
