import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { nextTick } from 'vue';
import ObserverBrokerAlert from '@/components/ui/ObserverBrokerAlert.vue';
import ApiService from '@/utils/api';
import { useAppRuntimeStore } from '@/stores/appRuntime';
import { setLocale } from '@/i18n';

vi.mock('@/utils/api', () => ({
  default: { get: vi.fn() },
  API_SERVER_URL: '',
}));

const get = vi.mocked(ApiService.get);

function mountAlert() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const runtime = useAppRuntimeStore();
  runtime.markAuthenticated();
  runtime.setOnline(true);
  runtime.setDocumentVisible(true);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/configuration', component: { template: '<div />' } },
    ],
  });
  return mount(ObserverBrokerAlert, { global: { plugins: [pinia, router] } });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  setLocale('en');
});

afterEach(() => {
  vi.useRealTimers();
  setLocale('en');
});

describe('observer broker dashboard alert', () => {
  it('lists only enabled disconnected brokers and links to observer settings', async () => {
    get.mockResolvedValue({
      success: true,
      data: {
        handler_active: true,
        brokers: [
          {
            enabled: true,
            name: 'Europe',
            host: 'eu.example',
            status: { connected: false, reconnecting: true },
          },
          {
            enabled: true,
            name: 'US',
            host: 'us.example',
            status: { connected: true, reconnecting: false },
          },
          {
            enabled: false,
            name: 'Disabled',
            host: 'off.example',
            status: { connected: false, reconnecting: false },
          },
        ],
      },
    } as never);

    const wrapper = mountAlert();
    await flushPromises();

    const alert = wrapper.get('[data-testid="observer-broker-alert"]');
    expect(alert.text()).toContain('Observer broker connection is down');
    expect(alert.text()).toContain('Europe');
    expect(alert.text()).toContain('Reconnecting…');
    expect(alert.text()).not.toContain('US');
    expect(alert.text()).not.toContain('Disabled');
    expect(wrapper.get('a').attributes('href')).toBe('/configuration?tab=observer');
    wrapper.unmount();
  });

  it('refreshes the dashboard alert while mounted and clears it after reconnect', async () => {
    get.mockResolvedValueOnce({
      success: true,
      data: {
        handler_active: true,
        brokers: [
          {
            enabled: true,
            host: 'one.example',
            status: { connected: false, reconnecting: false },
          },
          {
            enabled: true,
            host: 'two.example',
            status: { connected: false, reconnecting: false },
          },
        ],
      },
    } as never);
    get.mockResolvedValue({
      success: true,
      data: {
        handler_active: true,
        brokers: [{ enabled: true, name: 'Recovered', status: { connected: true } }],
      },
    } as never);

    const wrapper = mountAlert();
    await flushPromises();
    const alert = wrapper.get('[data-testid="observer-broker-alert"]');
    expect(alert.text()).toContain('Observer broker connections are down');
    expect(alert.text()).toContain('one.example');
    expect(alert.text()).toContain('Disconnected');

    await vi.advanceTimersByTimeAsync(5_000);
    await flushPromises();
    expect(wrapper.find('[data-testid="observer-broker-alert"]').exists()).toBe(false);
    expect(get).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it('ignores inactive handlers and translates the alert live', async () => {
    get.mockResolvedValue({
      success: true,
      data: {
        handler_active: false,
        brokers: [{ enabled: true, name: 'Inactive', status: { connected: false } }],
      },
    } as never);
    const inactive = mountAlert();
    await flushPromises();
    expect(inactive.find('[data-testid="observer-broker-alert"]').exists()).toBe(false);
    inactive.unmount();

    get.mockResolvedValue({
      success: true,
      data: {
        handler_active: true,
        brokers: [{ enabled: true, status: { connected: false } }],
      },
    } as never);
    const wrapper = mountAlert();
    await flushPromises();
    setLocale('de');
    await nextTick();
    const alert = wrapper.get('[data-testid="observer-broker-alert"]');
    expect(alert.text()).toContain('Verbindung zum Observer-Broker unterbrochen');
    expect(alert.text()).toContain('(unbenannt)');
    expect(alert.text()).toContain('Observer-Einstellungen öffnen');
    wrapper.unmount();
  });
});
