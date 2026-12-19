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
// Mirrors the bundled meshat-se entry returned by /broker_presets.
const meshat = {
  id: 'meshat-se',
  name: 'Meshat.se',
  brokers: [
    {
      name: 'Meshat.se',
      enabled: true,
      host: 'meshcore-mqtt.meshat.se',
      port: 443,
      transport: 'websockets',
      audience: 'meshcore-mqtt.meshat.se',
      use_jwt_auth: true,
      format: 'letsmesh',
      retain_status: false,
      neighbors: true,
      tls: {
        enabled: true,
        insecure: false,
      },
    },
  ],
  website: 'https://meshat.se',
  polling_url: 'https://beacon.meshat.se',
};
const meshmapper = {
  id: 'meshmapper',
  name: 'MeshMapper',
  brokers: [
    {
      name: 'MeshMapper',
      enabled: true,
      host: 'mqtt.meshmapper.net',
      port: 443,
      transport: 'websockets',
      audience: 'mqtt.meshmapper.net',
      use_jwt_auth: true,
      format: 'letsmesh',
      retain_status: false,
      tls: {
        enabled: true,
        insecure: false,
      },
    },
  ],
  website: 'https://meshmapper.net',
  polling_url: 'https://analyzer.meshmapper.net',
};
const canada = {
  id: 'meshcore-ca',
  name: 'MeshCore.CA',
  brokers: [
    {
      name: 'MeshCore.CA Primary',
      enabled: true,
      host: 'mqtt1.meshcore.ca',
      port: 443,
      transport: 'websockets',
      audience: 'mqtt1.meshcore.ca',
      use_jwt_auth: true,
      format: 'letsmesh',
      retain_status: false,
      tls: {
        enabled: true,
        insecure: false,
      },
    },
    {
      name: 'MeshCore.CA Backup',
      enabled: true,
      host: 'mqtt2.meshcore.ca',
      port: 443,
      transport: 'websockets',
      audience: 'mqtt2.meshcore.ca',
      use_jwt_auth: true,
      format: 'letsmesh',
      retain_status: false,
      tls: {
        enabled: true,
        insecure: false,
      },
    },
  ],
  website: 'https://meshcore.ca',
  polling_url: 'https://live.meshcore.ca',
};
const choosePreset = 'select[name="polling-preset"]';

const presets = vi.fn();
const mqttStatus = vi.fn();
const usePreset = '[data-testid="polling-preset"]';

const readPolling = vi.fn();

beforeEach(() => {
  system.stats.config.mqtt_brokers = { brokers: [east, west] };
  readPolling.mockReset().mockResolvedValue({ success: true, data: snapshot });
  presets.mockReset().mockResolvedValue({ success: true, data: [] });
  mqttStatus
    .mockReset()
    .mockResolvedValue({ success: true, data: { handler_active: true, brokers: [] } });
  vi.spyOn(ApiService, 'get').mockImplementation(async (url) => {
    if (url === '/observer_polling') return readPolling();
    if (url === '/mqtt_status') return mqttStatus();
    if (url === '/broker_presets') return presets();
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
  it.each([false, true])(
    'keeps the Meshat polling preset opt-in when adding a template (use: %s)',
    async (use) => {
      presets.mockResolvedValue({ success: true, data: [meshat] });
      const { wrapper, edit, button, save } = await openPanel();
      await edit();
      expect(wrapper.find(usePreset).exists()).toBe(false);
      await button('From Template').trigger('click');
      const label = wrapper.findAll('p').find((p) => p.text() === meshat.name)!;
      await label.trigger('click');
      expect(wrapper.get(master).attributes('aria-checked')).toBe('false');
      expect(wrapper.find('[name="url"]').exists()).toBe(false);
      expect(wrapper.find(usePreset).exists()).toBe(true);
      expect(wrapper.get(usePreset).text()).toContain('Use Meshat.se for polling');
      expect(wrapper.text()).toContain(meshat.polling_url);
      const settings = { ...defaults, enabled: true, broker: meshat.name, url: meshat.polling_url };
      if (use) {
        await wrapper.get(usePreset).trigger('click');
        expect(wrapper.get(master).attributes('aria-checked')).toBe('true');
        expect(wrapper.get<HTMLInputElement>('[name="url"]').element.value).toBe(
          meshat.polling_url,
        );
        expect(wrapper.get<HTMLSelectElement>('[name="broker"]').element.value).toBe(meshat.name);
        for (const name of ['requests', 'gps']) {
          expect(wrapper.get<HTMLInputElement>(`[name="${name}"]`).element.checked).toBe(false);
        }
      }
      expect(ApiService.post).not.toHaveBeenCalled();
      vi.mocked(ApiService.post).mockResolvedValueOnce(
        saved({ ...snapshot, settings: use ? settings : defaults }, true),
      );
      await save();
      await flushPromises();
      expect(ApiService.post).toHaveBeenCalledTimes(1);
      const body = vi.mocked(ApiService.post).mock.calls[0][1] as {
        brokers: unknown[];
        polling?: unknown;
      };
      expect(body.brokers).toContainEqual(expect.objectContaining(meshat.brokers[0]));
      expect(JSON.stringify(body.brokers)).not.toMatch(/beacon\.meshat|polling/);
      if (use) expect(body.polling).toEqual({ revision: snapshot.revision, settings });
      else expect(body).not.toHaveProperty('polling');
    },
  );

  it.each(['configured', 'expanded'])(
    'offers a polling preset to an existing %s broker without changing MQTT',
    async (kind) => {
      const broker = {
        ...meshat.brokers[0],
        name: 'My Swedish link',
        host: 'MESHCORE-MQTT.MESHAT.SE',
      };
      const settings = {
        ...defaults,
        targets: [firstKey],
        radio: 'yard',
        limit: 1,
        interval_minutes: 120,
      };
      const current = { ...snapshot, brokers: [broker.name], settings };
      system.stats.config.mqtt_brokers = {
        brokers: kind === 'expanded' ? [{ preset: meshat.id }] : [broker],
      };
      readPolling.mockResolvedValue({ success: true, data: current });
      mqttStatus.mockResolvedValue({
        success: true,
        data: {
          handler_active: true,
          brokers: [{ ...broker, status: { connected: true, reconnecting: false } }],
        },
      });
      presets.mockResolvedValue({ success: true, data: [meshat] });
      const { wrapper, edit, button, save } = await openPanel();
      expect(wrapper.find(usePreset).exists()).toBe(false);
      await edit();
      expect(wrapper.find(usePreset).exists()).toBe(false);
      await wrapper.get(choosePreset).setValue(broker.name);
      expect(wrapper.find(usePreset).exists()).toBe(true);
      expect(wrapper.get(master).attributes('aria-checked')).toBe('false');
      await wrapper.get(usePreset).trigger('click');
      await button('Cancel').trigger('click');
      expect(ApiService.post).not.toHaveBeenCalled();
      await edit();
      expect(wrapper.get(master).attributes('aria-checked')).toBe('false');
      setLocale('de');
      await flushPromises();
      await wrapper.get(choosePreset).setValue(broker.name);
      expect(wrapper.get(usePreset).text()).toContain('Meshat.se für Abfragen verwenden');
      await wrapper.get(usePreset).trigger('click');
      setLocale('en');
      await flushPromises();
      const expected = { ...settings, url: meshat.polling_url, enabled: true, broker: broker.name };
      vi.mocked(ApiService.post).mockResolvedValueOnce(saved({ ...current, settings: expected }));
      await save();
      await flushPromises();
      expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
        polling: { revision: snapshot.revision, settings: expected },
      });
      expect(wrapper.getComponent({ name: 'RestartModal' }).props('modelValue')).toBe(false);
    },
  );

  it.each([
    'lookalike',
    'duplicate',
    'disabled',
    'other topic',
    'other coordinator',
    'no URL',
    'invalid URL',
    'stale host',
    'unavailable',
  ])('does not preselect a polling preset for %s', async (kind) => {
    const broker = {
      ...meshat.brokers[0],
      enabled: kind !== 'disabled',
      host: kind === 'lookalike' ? 'meshcore-mqtt.meshat.se.example' : meshat.brokers[0].host,
      base_topic: kind === 'other topic' ? 'other' : '',
    };
    system.stats.config.mqtt_brokers = {
      brokers: kind === 'duplicate' ? [broker, { ...east, name: broker.name }] : [broker],
    };
    if (kind === 'stale host')
      mqttStatus.mockResolvedValue({
        success: true,
        data: {
          handler_active: true,
          brokers: [{ ...broker, host: 'other.example', status: { connected: true } }],
        },
      });
    if (kind === 'unavailable') readPolling.mockRejectedValueOnce(new Error('HTTP 404'));
    if (kind === 'other coordinator')
      readPolling.mockResolvedValueOnce({
        success: true,
        data: {
          ...snapshot,
          settings: {
            ...defaults,
            url: 'https://keep.example',
            broker: broker.name,
            enabled: true,
          },
        },
      });
    presets.mockResolvedValue({
      success: true,
      data: [
        {
          ...meshat,
          polling_url:
            kind === 'no URL'
              ? undefined
              : kind === 'invalid URL'
                ? 'http://insecure.example'
                : meshat.polling_url,
        },
      ],
    });
    const { wrapper, edit } = await openPanel();
    await edit();
    expect(wrapper.find(usePreset).exists()).toBe(false);
    expect(wrapper.find(choosePreset).exists()).toBe(kind === 'other coordinator');
    if (kind === 'other coordinator')
      expect(wrapper.get<HTMLInputElement>('[name="url"]').element.value).toBe(
        'https://keep.example',
      );
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('does not carry polling preset consent to a replacement broker host', async () => {
    system.stats.config.mqtt_brokers = { brokers: meshat.brokers };
    presets.mockResolvedValue({ success: true, data: [meshat] });
    const { wrapper, edit, button, toggle } = await openPanel();
    await edit();
    await wrapper.get(choosePreset).setValue(meshat.name);
    await wrapper.get(usePreset).trigger('click');
    await button('Edit').trigger('click');
    await wrapper.get('input[placeholder="mqtt.myserver.com"]').setValue('other.example');
    await wrapper.get('[data-dialog-form]').trigger('submit');
    expect(wrapper.get(master).attributes('aria-checked')).toBe('false');
    await toggle();
    expect(wrapper.get<HTMLInputElement>('[name="url"]').element.value).toBe('');
    expect(wrapper.find(usePreset).exists()).toBe(false);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it.each([
    [meshmapper.name, meshmapper.polling_url],
    [meshat.name, meshat.polling_url],
    [canada.brokers[0].name, canada.polling_url],
    [canada.brokers[1].name, canada.polling_url],
  ])(
    'requires an explicit polling preset choice for %s when several brokers match',
    async (name, url) => {
      const brokers = [...meshat.brokers, ...meshmapper.brokers, ...canada.brokers];
      system.stats.config.mqtt_brokers = { brokers: [...brokers, west] };
      presets.mockResolvedValue({ success: true, data: [canada, meshmapper, meshat] });
      readPolling.mockResolvedValue({
        success: true,
        data: { ...snapshot, brokers: brokers.map((b) => b.name) },
      });
      const { wrapper, edit, save, button } = await openPanel();
      await edit();
      const selector = wrapper.find<HTMLSelectElement>(choosePreset);
      expect(selector.exists()).toBe(true);
      expect(selector.element.value).toBe('');
      expect([...selector.element.options].map((option) => option.value)).toEqual([
        '',
        ...brokers.map((b) => b.name),
      ]);
      expect(wrapper.find(usePreset).exists()).toBe(false);
      await selector.setValue(name);
      expect(wrapper.text()).toContain(url);
      expect(wrapper.get(master).attributes('aria-checked')).toBe('false');
      await button('Cancel').trigger('click');
      await edit();
      expect(wrapper.get<HTMLSelectElement>(choosePreset).element.value).toBe('');
      await wrapper.get(choosePreset).setValue(name);
      await wrapper.get(usePreset).trigger('click');
      expect(wrapper.get<HTMLInputElement>('[name="url"]').element.value).toBe(url);
      expect(wrapper.get<HTMLSelectElement>('[name="broker"]').element.value).toBe(name);
      expect(wrapper.get<HTMLSelectElement>(choosePreset).element.value).toBe('');
      expect(wrapper.get('[data-testid="polling-current-route"]').text()).toContain(name);
      expect(wrapper.find(usePreset).exists()).toBe(false);
      const alternative = name === meshat.name ? meshmapper : meshat;
      await wrapper.get(`[data-settings-broker="${alternative.name}"] button`).trigger('click');
      expect(wrapper.get<HTMLSelectElement>(choosePreset).element.value).toBe(alternative.name);
      expect(wrapper.get<HTMLInputElement>('[name="url"]').element.value).toBe(url);
      expect(ApiService.post).not.toHaveBeenCalled();
      const settings = { ...defaults, enabled: true, broker: name, url };
      vi.mocked(ApiService.post).mockResolvedValueOnce(saved({ ...snapshot, settings }));
      await save();
      await flushPromises();
      expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
        polling: { revision: snapshot.revision, settings },
      });
    },
  );

  it('shows a live polling badge beside nbrs, independent of drafts and scheduled RF activity', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const response = (route?: string, connected = true) => ({
        success: true,
        data: {
          handler_active: true,
          brokers: [east, west].map((b) => ({
            ...b,
            host: 'shared.example',
            status: { connected, reconnecting: !connected },
            neighbors: b === east,
            ...(route !== undefined && { polling: b.name === route }),
          })),
        },
      });
      mqttStatus.mockResolvedValue(response('east'));
      const { wrapper, edit, toggle } = await openPanel();
      const badge = '[data-testid="broker-polling-badge"]';
      const marked = () =>
        wrapper
          .findAll(badge)
          .map((b) => b.element.closest('[data-broker]')?.getAttribute('data-broker'));
      expect(marked()).toEqual(['east']);
      expect(wrapper.get(badge).get('svg').attributes('aria-hidden')).toBe('true');
      expect(wrapper.get(badge).attributes('title')).toContain('observer polling');
      expect(wrapper.get('[data-broker="east"]').text()).toMatch(/nbrs.*poll/);
      await edit();
      await toggle();
      await wrapper.get('[name="broker"]').setValue('west');
      expect(marked()).toEqual(['east']);
      const refresh = async (name?: string, connected = true) => {
        mqttStatus.mockResolvedValue(response(name, connected));
        await vi.advanceTimersByTimeAsync(5000);
        await flushPromises();
      };
      await refresh('west');
      expect(marked()).toEqual(['west']);
      expect(wrapper.get('[data-broker="west"]').text()).not.toContain('nbrs');
      await refresh('west', false);
      expect(marked()).toEqual([]);
      await refresh('');
      expect(marked()).toEqual([]);
      await refresh(); // Older daemon or non-owner response.
      expect(marked()).toEqual([]);
      expect(readPolling).toHaveBeenCalledTimes(1);
      expect(ApiService.post).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('marks the selected polling broker in Broker Settings independently of the live status', async () => {
    const brokers = [{ ...east, neighbors: true }, west];
    system.stats.config.mqtt_brokers = { brokers };
    readPolling.mockResolvedValue({
      success: true,
      data: { ...enabledSnapshot, active_broker: east.name },
    });
    mqttStatus.mockResolvedValue({
      success: true,
      data: {
        handler_active: true,
        brokers: brokers.map((b) => ({
          ...b,
          polling: b.name === east.name,
          status: { connected: true, reconnecting: false },
        })),
      },
    });
    const { wrapper, edit, button, toggle } = await openPanel();
    const selected = () =>
      wrapper
        .findAll('[data-testid="broker-settings-polling"]')
        .map((b) =>
          b.element.closest('[data-settings-broker]')?.getAttribute('data-settings-broker'),
        );
    expect(selected()).toEqual(['east']);
    expect(wrapper.get('[data-settings-broker="east"]').text()).toMatch(/Neighbours.*Polling/);
    await edit();
    await wrapper.get('[name="broker"]').setValue('west');
    expect(selected()).toEqual(['west']);
    expect(wrapper.find('[data-broker="east"] [data-testid="broker-polling-badge"]').exists()).toBe(
      true,
    );
    await toggle();
    expect(selected()).toEqual([]);
    await button('Cancel').trigger('click');
    expect(selected()).toEqual(['east']);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it.each(['keep', 'switch', 'cancel'])(
    'previews a newly added polling preset with a different broker and coordinator already selected: %s',
    async (choice) => {
      const initial = {
        ...enabledSettings,
        url: 'https://keep.example',
        targets: [firstKey],
        requests: true,
        gps: true,
      };
      system.stats.config.mqtt_brokers = { brokers: [east, ...meshmapper.brokers] };
      readPolling.mockResolvedValue({
        success: true,
        data: { ...enabledSnapshot, settings: initial, active_broker: 'east' },
      });
      presets.mockResolvedValue({ success: true, data: [meshmapper, meshat] });
      const { wrapper, edit, button, save } = await openPanel();
      const selected = () => wrapper.get<HTMLSelectElement>('[name="broker"]').element.value;
      const coordinator = () => wrapper.get<HTMLInputElement>('[name="url"]').element.value;
      await edit();
      await button('From Template').trigger('click');
      const label = wrapper.findAll('p').find((p) => p.text() === meshat.name)!;
      expect(label.element.parentElement?.textContent).toContain('Polling available');
      await label.trigger('click');
      await flushPromises();
      expect(wrapper.get('[data-settings-broker="Meshat.se"]').text()).toContain(
        'Polling available',
      );
      expect(wrapper.get<HTMLSelectElement>(choosePreset).element.value).toBe(meshat.name);
      expect(wrapper.text()).toContain(meshat.polling_url);
      const notice = wrapper.get('[data-testid="polling-switch-warning"]');
      expect(notice.text()).toContain('east');
      expect(notice.text()).toContain(initial.url);
      expect(notice.text()).toContain('targets');
      expect(coordinator()).toBe(initial.url);
      expect(selected()).toBe('east');
      expect(ApiService.post).not.toHaveBeenCalled();
      if (choice !== 'keep') {
        await button('Switch polling to Meshat.se').trigger('click');
        expect(selected()).toBe(meshat.name);
        expect(coordinator()).toBe(meshat.polling_url);
        expect(wrapper.get<HTMLSelectElement>('[name="radio"]').element.value).toBe('roof');
        expect(
          wrapper
            .find('[data-settings-broker="Meshat.se"] [data-testid="broker-settings-polling"]')
            .exists(),
        ).toBe(true);
        expect(ApiService.post).not.toHaveBeenCalled();
      }
      if (choice === 'cancel') {
        await button('Cancel').trigger('click');
        expect(wrapper.find('[data-settings-broker="Meshat.se"]').exists()).toBe(false);
        await edit();
        expect(selected()).toBe('east');
        expect(coordinator()).toBe(initial.url);
        expect(ApiService.post).not.toHaveBeenCalled();
        return;
      }
      const expected =
        choice === 'keep'
          ? initial
          : {
              ...initial,
              broker: meshat.name,
              url: meshat.polling_url,
              requests: false,
              gps: false,
            };
      vi.mocked(ApiService.post).mockResolvedValueOnce(
        saved({ ...snapshot, settings: expected }, true),
      );
      await save();
      await flushPromises();
      expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
        '/update_mqtt_config',
        expect.objectContaining({
          polling: { revision: snapshot.revision, settings: expected },
          brokers: expect.arrayContaining([expect.objectContaining({ name: meshat.name })]),
        }),
      );
    },
  );

  it('keeps the current custom polling route outside the preset list without promoting another network', async () => {
    const current = { ...enabledSettings, url: 'https://keep.example', targets: [firstKey] };
    system.stats.config.mqtt_brokers = { brokers: [east, ...meshmapper.brokers] };
    readPolling.mockResolvedValue({
      success: true,
      data: { ...enabledSnapshot, settings: current },
    });
    presets.mockResolvedValue({ success: true, data: [meshmapper, meshat] });
    const { wrapper, button, edit } = await openPanel();
    await edit();
    const menu = () => wrapper.find<HTMLSelectElement>(choosePreset);
    expect(menu().exists()).toBe(true);
    expect(menu().element.value).toBe('');
    expect([...menu().element.options].map((o) => o.text)).toEqual([
      'Select a broker',
      meshmapper.name,
    ]);
    expect(wrapper.get('[data-testid="polling-current-route"]').text()).toContain('east');
    expect(wrapper.text()).not.toContain('Switch polling to MeshMapper');
    expect(wrapper.text()).not.toContain(meshmapper.polling_url);
    await menu().setValue(meshmapper.name);
    expect(wrapper.text()).toContain('Switch polling to MeshMapper');
    await button('From Template').trigger('click');
    await wrapper
      .findAll('p')
      .find((p) => p.text() === meshat.name)!
      .trigger('click');
    expect(menu().element.value).toBe(meshat.name);
    expect(wrapper.text()).toContain('Switch polling to Meshat.se');
    expect(wrapper.text()).not.toContain(meshmapper.polling_url);
    expect(wrapper.get<HTMLSelectElement>('[name="broker"]').element.value).toBe('east');
    await menu().setValue('');
    expect([...menu().element.options].map((o) => o.value)).toEqual([
      '',
      meshmapper.name,
      meshat.name,
    ]);
    expect(wrapper.get('[data-testid="polling-current-route"]').text()).toContain('east');
    expect(wrapper.text()).not.toContain('Switch polling to');
    expect(wrapper.get<HTMLInputElement>('[name="url"]').element.value).toBe(current.url);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('starts without observers and keeps both newly added networks selectable in either order', async () => {
    system.stats.config.mqtt_brokers = { brokers: [] };
    readPolling.mockResolvedValue({ success: true, data: { ...snapshot, brokers: [] } });
    presets.mockResolvedValue({ success: true, data: [meshmapper, meshat] });
    const { wrapper, button, edit } = await openPanel();
    await edit();
    expect(wrapper.find(choosePreset).exists()).toBe(false);
    for (const network of [meshmapper, meshat]) {
      await button('From Template').trigger('click');
      await wrapper
        .findAll('p')
        .find((p) => p.text() === network.name)!
        .trigger('click');
      expect(wrapper.get<HTMLSelectElement>(choosePreset).element.value).toBe(network.name);
      expect(wrapper.text()).toContain(network.polling_url);
      expect(wrapper.get(master).attributes('aria-checked')).toBe('false');
    }
    for (const network of [meshmapper, meshat]) {
      await wrapper.get(choosePreset).setValue(network.name);
      expect(wrapper.get(usePreset).text()).toContain(network.name);
      expect(wrapper.text()).toContain(network.polling_url);
    }
    await wrapper.get(choosePreset).setValue('');
    expect(wrapper.find(usePreset).exists()).toBe(false);
    expect(ApiService.post).not.toHaveBeenCalled();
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
    // With Auto there is no local broker to fall back to if the URL is cleared.
    await wrapper.get('[name="broker"]').setValue('');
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
  it.each(['save', 'leave', 'cancel', 'opt in again', 'local'])(
    'binds GPS and request consent to the manually edited coordinator: %s',
    async (action) => {
      const initial = { ...enabledSettings, url: 'https://one.example', requests: true, gps: true };
      readPolling.mockResolvedValue({
        success: true,
        data: { ...enabledSnapshot, settings: initial },
      });
      const { wrapper, router, edit, save, button } = await openPanel();
      const url = () => wrapper.get<HTMLInputElement>('[name="url"]');
      const option = (name: string) => wrapper.get<HTMLInputElement>(`[name="${name}"]`);
      await edit();
      await url().setValue(`${initial.url}/`);
      expect(option('requests').element.checked).toBe(true);
      expect(option('gps').element.checked).toBe(true);
      const settings = {
        ...initial,
        url: action === 'local' ? '' : 'https://two.example',
        gps: false,
        requests: false,
      };
      await url().setValue(settings.url);
      expect(option('requests').element.checked).toBe(false);
      expect(option('gps').element.checked).toBe(false);
      if (action === 'cancel') {
        await button('Cancel').trigger('click');
        await edit();
        expect(url().element.value).toBe(initial.url);
        expect(option('requests').element.checked).toBe(true);
        expect(option('gps').element.checked).toBe(true);
        expect(ApiService.post).not.toHaveBeenCalled();
        return;
      }
      if (action === 'opt in again') {
        await option('requests').setValue(true);
        settings.requests = true;
      }
      vi.mocked(ApiService.post).mockResolvedValueOnce(saved({ ...enabledSnapshot, settings }));
      if (action === 'leave') {
        const leave = router.push('/other');
        await flushPromises();
        wrapper.getComponent({ name: 'UnsavedChangesModal' }).vm.$emit('save');
        await leave;
      } else {
        await save();
      }
      await flushPromises();
      expect(ApiService.post).toHaveBeenCalledExactlyOnceWith('/update_mqtt_config', {
        polling: { revision: snapshot.revision, settings },
      });
    },
  );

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
  it('separates unanswered logins from missing data in target status and recent polls', async () => {
    const target = {
      key: firstKey,
      requested: true,
      state: 'login_timeout',
      last_attempt: 1765400000.25,
      last_ok: null,
      misses: 1,
      role: 'polling',
    };
    const attempt = { key: firstKey, at: 1765400010.75, method: 'status', radio: 'east' };
    readPolling.mockResolvedValueOnce({
      success: true,
      data: {
        ...enabledSnapshot,
        settings: { ...enabledSettings, requests: true, url: 'https://coordinator.example' },
        targets: [target],
        history: [
          { ...attempt, state: 'login_timeout' },
          { ...attempt, state: 'no_reply', at: 1765396400.5 },
          { ...attempt, state: 'login_failed', at: 1765392800.25 },
        ],
      },
    });
    const { wrapper } = await openPanel();
    const current = wrapper.get('[data-testid="poll-target"]');
    const rows = wrapper.findAll('[data-testid="poll-history"] li');
    expect(current.text()).toContain('Login timed out');
    expect(rows[0].text()).toContain('Login timed out');
    expect(rows[1].text()).toContain('No data reply');
    expect(rows[2].text()).toContain('No login reply');
    expect(wrapper.text()).not.toMatch(/login_failed|login_timeout|no_reply|invalid password/i);
    expect(current.find('button').exists()).toBe(false);
    expect(ApiService.post).not.toHaveBeenCalled();
  });
  it('explains a paused password separately from the last unanswered login', async () => {
    readPolling.mockResolvedValueOnce({
      success: true,
      data: {
        ...enabledSnapshot,
        settings: { ...enabledSettings, requests: true, url: 'https://coordinator.example' },
        targets: [
          {
            key: firstKey,
            requested: true,
            state: 'password_paused',
            last_attempt: 1765400000.25,
            last_ok: null,
            misses: 2,
            role: 'polling',
          },
        ],
        history: ['login_timeout', 'send_failed', 'invalid_envelope', 'future_result'].map(
          (state, index) => ({
            key: firstKey,
            at: 1765400011.5 - 3600 * index,
            state,
            method: 'status',
          }),
        ),
      },
    });
    const { wrapper } = await openPanel();
    const current = wrapper.get('[data-testid="poll-target"]');
    expect(current.text()).toContain('Password on hold');
    expect(current.text()).toContain('Two login attempts timed out');
    expect(current.find('button').exists()).toBe(false);
    const rows = wrapper.findAll('[data-testid="poll-history"] li');
    expect(rows[0].text()).toContain('Login timed out');
    expect(rows[1].text()).toContain('Send failed');
    expect(rows[2].text()).toContain('Invalid access envelope');
    expect(rows[3].text()).toContain('future_result');
    setLocale('de');
    await flushPromises();
    expect(current.text()).toContain('Passwort pausiert');
    expect(rows[0].text()).toContain('Zeitüberschreitung bei der Anmeldung');
    expect(rows[1].text()).toContain('Senden fehlgeschlagen');
    expect(ApiService.post).not.toHaveBeenCalled();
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
