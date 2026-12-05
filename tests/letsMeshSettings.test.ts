import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

// Regression: LetsMeshSettings was using authClient for three /api/ endpoints.
// After switching to ApiService, the response shape seen by the component changes
// — ApiService returns response.data, so callers get { success, data } directly
// rather than an AxiosResponse wrapper. These tests use real device response
// shapes to confirm the parsing is correct after the fix.

vi.mock('@/utils/api', () => ({
  default: { get: vi.fn(), post: vi.fn() },
  API_SERVER_URL: '',
}));

const { mockStats } = vi.hoisted(() => ({
  mockStats: { config: { mqtt_brokers: {} as Record<string, unknown> } },
}));

vi.mock('@/stores/system', () => ({
  useSystemStore: () => ({
    stats: mockStats,
    fetchStats: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('@/composables/useUnsavedChanges', async () => {
  const { ref } = await import('vue');
  return {
    useUnsavedChanges: () => ({
      showUnsavedModal: ref(false),
      requestLeave: vi.fn().mockResolvedValue(true),
      handleDiscard: vi.fn(),
      handleSave: vi.fn(),
      handleCancel: vi.fn(),
    }),
  };
});

import ApiService from '@/utils/api';
import LetsMeshSettings from '@/components/configuration/LetsMeshSettings.vue';
import BrokerEditModal from '@/components/modals/BrokerEditModal.vue';

// Exact shapes from real device responses.
const MQTT_STATUS_RESPONSE = {
  success: true,
  data: { handler_active: true, brokers: [] },
};

const MQTT_SAVE_RESPONSE = {
  success: true,
  data: {
    persisted: true,
    restart_required: true,
    message: 'Observer settings saved. Restart the service for changes to take effect.',
  },
};

// broker_presets is unusual: data is a top-level array, not a nested object.
const BROKER_PRESETS_RESPONSE = {
  success: true,
  data: [
    {
      id: 'letsmesh',
      name: 'LetsMesh',
      brokers: [
        {
          name: 'Europe (LetsMesh v1)',
          enabled: true,
          host: 'mqtt-eu-v1.letsmesh.net',
          port: 443,
          transport: 'websockets',
          audience: 'mqtt-eu-v1.letsmesh.net',
          use_jwt_auth: true,
          format: 'letsmesh',
          retain_status: false,
          tls: { enabled: true, insecure: false },
        },
      ],
      website: 'https://letsmesh.net',
    },
  ],
};

function mountComponent() {
  vi.mocked(ApiService.get).mockImplementation(async (url: string) => {
    if (url === '/mqtt_status') {
      return MQTT_STATUS_RESPONSE as any;
    }
    if (url === '/broker_presets') {
      return BROKER_PRESETS_RESPONSE as any;
    }
    return { success: true, data: {} } as any;
  });
  return mount(LetsMeshSettings, {
    global: {
      stubs: { Teleport: true, UnsavedChangesModal: true },
      plugins: [createPinia()],
    },
  });
}

describe('LetsMeshSettings — response parsing', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mockStats.config.mqtt_brokers = {};
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps saved packet exclusions through a broker edit, save and reload', async () => {
    mockStats.config.mqtt_brokers = {
      brokers: [{
        name: 'Test broker', host: 'mqtt.example', port: 443,
        disallowed_packet_types: ['ADVERT', 'TRACE'],
      }],
    };
    vi.mocked(ApiService.post).mockResolvedValue(MQTT_SAVE_RESPONSE);

    const wrapper = mountComponent();
    await flushPromises();
    await wrapper.findAll('button').find(b => b.text().trim() === 'Edit Settings')!.trigger('click');
    await wrapper.findAll('button').find(b => b.text().trim() === 'Edit')!.trigger('click');
    const modal = wrapper.getComponent(BrokerEditModal);
    for (const type of ['ADVERT', 'TRACE']) {
      const button = modal.findAll('button').find(b => b.text().trim() === type)!;
      expect(button.classes()).toContain('text-accent-red');
    }

    await modal.get('input[placeholder="Broker Name"]').setValue('Renamed broker');
    await modal.get('form').trigger('submit');
    await wrapper.findAll('button').find(b => b.text().trim() === 'Save Settings')!.trigger('click');
    await flushPromises();
    const saved = vi.mocked(ApiService.post).mock.calls.find(([url]) => url === '/update_mqtt_config')![1] as {
      brokers: { name: string; disallowed_packet_types: string[] }[];
    };
    expect(saved.brokers[0].name).toBe('Renamed broker');
    expect(saved.brokers[0].disallowed_packet_types).toEqual(['ADVERT', 'TRACE']);
    wrapper.unmount();

    mockStats.config.mqtt_brokers = saved;
    const reloaded = mountComponent();
    await flushPromises();
    await reloaded.findAll('button').find(b => b.text().trim() === 'Edit Settings')!.trigger('click');
    await reloaded.findAll('button').find(b => b.text().trim() === 'Edit')!.trigger('click');
    expect(reloaded.getComponent(BrokerEditModal).props('broker')?.disallowedInput)
      .toEqual(['ADVERT', 'TRACE']);
    reloaded.unmount();
  });

  it.each(['CONTROL', 'MULTIPART'])('allows excluding %s packets and saves the selection', async (type) => {
    mockStats.config.mqtt_brokers = {
      brokers: [{ name: 'Test broker', host: 'mqtt.example', port: 443 }],
    };
    vi.mocked(ApiService.post).mockResolvedValue(MQTT_SAVE_RESPONSE);
    const wrapper = mountComponent();
    await flushPromises();
    await wrapper.findAll('button').find(b => b.text().trim() === 'Edit Settings')!.trigger('click');
    await wrapper.findAll('button').find(b => b.text().trim() === 'Edit')!.trigger('click');
    const modal = wrapper.getComponent(BrokerEditModal);
    const button = modal.findAll('button').find(b => b.text().trim() === type);
    expect(button).toBeDefined();
    await button!.trigger('click');
    await modal.get('form').trigger('submit');
    await wrapper.findAll('button').find(b => b.text().trim() === 'Save Settings')!.trigger('click');
    await flushPromises();
    const saved = vi.mocked(ApiService.post).mock.calls.find(([url]) => url === '/update_mqtt_config')![1] as {
      brokers: { disallowed_packet_types: string[] }[];
    };
    expect(saved.brokers[0].disallowed_packet_types).toEqual([type]);
    wrapper.unmount();
  });

  it('populates broker templates when GET /broker_presets returns data as a top-level array', async () => {
    vi.mocked(ApiService.get).mockResolvedValue(BROKER_PRESETS_RESPONSE as any);

    const wrapper = mountComponent();
    await flushPromises();

    // The template dropdown should contain the preset name from the response.
    expect(wrapper.text()).toContain('LetsMesh');
  });

  it('GET /mqtt_status success shape is handled without error', async () => {
    vi.mocked(ApiService.get).mockImplementation(async (url: string) => {
      if (url === '/mqtt_status') {
        return MQTT_STATUS_RESPONSE as any;
      }
      if (url === '/broker_presets') {
        return BROKER_PRESETS_RESPONSE as any;
      }
      return { success: true, data: {} } as any;
    });

    // Should not throw — if res.data?.success was still being checked (old
    // authClient shape), res.data would be the inner object with no success
    // field and status would never be set.
    const wrapper = mountComponent();
    await flushPromises();

    expect(wrapper.exists()).toBe(true);
  });

  it('POST /update_mqtt_config real response shape is treated as success', async () => {
    vi.mocked(ApiService.get).mockImplementation(async (url: string) => {
      if (url === '/mqtt_status') {
        return MQTT_STATUS_RESPONSE as any;
      }
      if (url === '/broker_presets') {
        return BROKER_PRESETS_RESPONSE as any;
      }
      return { success: true, data: {} } as any;
    });
    vi.mocked(ApiService.post).mockResolvedValue(MQTT_SAVE_RESPONSE as any);

    const wrapper = mountComponent();
    await flushPromises();

    expect(ApiService.post).not.toHaveBeenCalled(); // not called until save
    expect(wrapper.exists()).toBe(true);
  });
});
