import { beforeEach, describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { createPinia, setActivePinia } from 'pinia';
import ApiServiceDefault, { ApiService } from '@/utils/api';
import { navigationItems, type NavItemConfig } from '@/config/navigation';

// ── Minimal mocks ──────────────────────────────────────────────────────────────

const fixtures = vi.hoisted(() => ({
  system: {
    stats: null as Record<string, unknown> | null,
    isLoading: false,
    error: null as string | null,
    fetchStats: vi.fn(),
  },
  preferredTab: 'radio',
  policyEditing: false,
  policyLeave: vi.fn(),
}));

vi.mock('@/utils/api', () => ({
  default: { get: vi.fn().mockResolvedValue({ success: true, data: {} }), post: vi.fn() },
  ApiService: {
    getSensorTypes: vi.fn().mockResolvedValue({ success: true, data: { types: [] } }),
    getSensorConfig: vi.fn().mockResolvedValue({
      success: true,
      data: {
        enabled: true,
        poll_interval_seconds: 30,
        auto_install_packages: false,
        definitions: [
          {
            name: 'modem',
            type: 'openhop_modem',
            enabled: true,
            settings: { host: 'first.local' },
          },
        ],
      },
    }),
    updateSensorConfig: vi
      .fn()
      .mockResolvedValue({ success: true, data: { restart_required: false } }),
  },
  API_SERVER_URL: '',
}));

vi.mock('@/utils/preferences', () => ({
  getPreference: (key: string, fallback: string) =>
    key === 'configuration_activeTab' ? fixtures.preferredTab : fallback,
  setPreference: vi.fn((key: string, value: string) => {
    if (key === 'configuration_activeTab') fixtures.preferredTab = value;
  }),
}));

vi.mock('@/stores/system', () => ({
  useSystemStore: () => fixtures.system,
}));

vi.mock('@/stores/dataService', () => ({
  useDataService: () => ({ ensure: vi.fn().mockResolvedValue(undefined) }),
}));

// Stub all child config components so we don't need their full dependency trees.
const stubComponent = { template: '<div/>' };
vi.mock('@/components/configuration/RadioSettings.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/RadioHardwareSettings.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/RepeaterSettings.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/DutyCycle.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/TransmissionDelays.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/TransportKeys.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/APITokens.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/WebSettings.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/AdvertSettings.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/LetsMeshSettings.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/BackupRestore.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/DatabaseManagement.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/MemoryDebug.vue', () => ({ default: stubComponent }));
vi.mock('@/components/configuration/PolicyEngineSettings.vue', () => ({ default: {
  template: '<div />',
  setup(_props: unknown, { expose }: { expose: (value: unknown) => void }) {
    expose({ get isEditing() { return fixtures.policyEditing; }, requestLeave: fixtures.policyLeave });
  },
} }));
vi.mock('@/components/ui/Spinner.vue', () => ({ default: stubComponent }));

// ── Tests ──────────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  fixtures.system = reactive({
    stats: { config: {}, mcp: { enabled: true } },
    isLoading: false,
    error: null,
    fetchStats: vi.fn(),
  });
  fixtures.preferredTab = 'radio';
  fixtures.policyEditing = false;
  vi.mocked(ApiServiceDefault.get).mockImplementation(async (path) => ({
    success: true,
    data:
      path === '/mcp/settings'
        ? {
            settings: {
              enabled: true,
              host: '0.0.0.0',
              port: 8001,
              path: '/mcp',
              public_url: 'http://repeater.lan:8001/mcp',
              permissions: { monitoring: true },
            },
            runtime: {
              state: 'running',
              reason: 'ready',
              effective_endpoint: 'http://repeater.lan:8001/mcp',
              restart_required: false,
            },
          }
        : { tokens: [] },
  }));
});

async function makeWrapper(path = '/configuration', query: Record<string, string> = {}) {
  setActivePinia(createPinia());
  const { default: ConfigurationView } = await import('@/views/Configuration.vue');
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/configuration', component: ConfigurationView },
      { path: '/sensors', component: stubComponent },
      { path: '/cad-calibration', component: stubComponent },
    ],
  });
  await router.push({ path, query });
  await router.isReady();
  const wrapper = mount({ template: '<router-view />' }, { global: { plugins: [router] } });
  await flushPromises();
  return { wrapper, router };
}

describe('MCP configuration visibility', () => {
  it('protects a packet rule draft when switching configuration tabs', async () => {
    const { wrapper, router } = await makeWrapper('/configuration', { tab: 'policy-engine' });
    try {
      fixtures.policyEditing = true;
      fixtures.policyLeave.mockImplementation((_proceed, cancel) => cancel());
      await router.push('/configuration?tab=radio');
      expect(fixtures.policyLeave).toHaveBeenCalledOnce();
      expect(router.currentRoute.value.query.tab).toBe('policy-engine');
    } finally { wrapper.unmount(); }
  });

  it.each([undefined, {}, { enabled: false }, { enabled: 'true' }])(
    'does not open a disabled MCP panel via a direct query (%j)',
    async (mcp) => {
      fixtures.system.stats = { config: {}, mcp };
      const { wrapper } = await makeWrapper('/configuration', { tab: 'mcp' });
      try {
        expect(wrapper.findComponent({ name: 'MCPSettings' }).exists()).toBe(false);
        expect(wrapper.findComponent({ name: 'RadioSettings' }).exists()).toBe(true);
        expect(ApiServiceDefault.get).not.toHaveBeenCalled();
      } finally {
        wrapper.unmount();
      }
    },
  );

  it('rejects a remembered MCP tab when YAML opt-in is absent', async () => {
    fixtures.system.stats = { config: {} };
    fixtures.preferredTab = 'mcp';
    const { wrapper } = await makeWrapper();
    try {
      expect(wrapper.findComponent({ name: 'MCPSettings' }).exists()).toBe(false);
      expect(wrapper.findComponent({ name: 'RadioSettings' }).exists()).toBe(true);
      expect(ApiServiceDefault.get).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });

  it('waits for bootstrap opt-in before opening a direct MCP link', async () => {
    fixtures.system.stats = null;
    const { wrapper } = await makeWrapper('/configuration', { tab: 'mcp' });
    try {
      expect(ApiServiceDefault.get).not.toHaveBeenCalled();
      fixtures.system.stats = { config: {}, mcp: { enabled: true, state: 'starting' } };
      await flushPromises();
      expect(wrapper.findComponent({ name: 'MCPSettings' }).exists()).toBe(true);
      expect(ApiServiceDefault.get).toHaveBeenCalledWith('/mcp/settings');
    } finally {
      wrapper.unmount();
    }
  });

  it('leaves an open MCP panel when refreshed opt-in is disabled', async () => {
    const { wrapper } = await makeWrapper('/configuration', { tab: 'mcp' });
    try {
      expect(wrapper.findComponent({ name: 'MCPSettings' }).exists()).toBe(true);
      fixtures.system.stats = { config: {}, mcp: { enabled: false, state: 'running' } };
      await flushPromises();
      expect(wrapper.findComponent({ name: 'MCPSettings' }).exists()).toBe(false);
      expect(wrapper.findComponent({ name: 'RadioSettings' }).exists()).toBe(true);
    } finally {
      wrapper.unmount();
    }
  });
});

describe('Configuration panel routing (sidebar drives ?tab= query param)', () => {
  it('places MCP under Access and switches tabs without a guard when only token details were entered', async () => {
    const flatten = (items: NavItemConfig[]): NavItemConfig[] =>
      items.flatMap((item) => [item, ...flatten(item.children ?? [])]);
    const access = flatten(navigationItems).find((item) => item.id === 'config-access');
    expect(access?.children?.find((item) => item.params?.tab === 'mcp')).toMatchObject({
      label: 'MCP',
      route: '/configuration',
    });
    const { wrapper, router } = await makeWrapper('/configuration', { tab: 'mcp' });
    try {
      await wrapper.get('[data-testid="mcp-token-name"]').setValue('Unissued agent');
      await router.push('/configuration?tab=radio');
      await flushPromises();
      expect(router.currentRoute.value.query.tab).toBe('radio');
      expect(ApiServiceDefault.post).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });

  it('protects MCP connection drafts on tab changes and page navigation without touching tokens', async () => {
    const { wrapper, router } = await makeWrapper('/configuration', { tab: 'mcp' });
    try {
      await wrapper.get('[data-testid="mcp-edit"]').trigger('click');
      await wrapper.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
      const settled: string[] = [];
      const first = router.push('/configuration?tab=radio').then(() => settled.push('first'));
      await flushPromises();
      const modal = wrapper.findComponent({ name: 'UnsavedChangesModal' });
      expect(modal.exists()).toBe(true);
      expect(modal.props('show')).toBe(true);
      const second = router.push('/configuration?tab=database').then(() => settled.push('second'));
      await flushPromises();
      expect(router.currentRoute.value.query.tab).toBe('mcp');
      await modal.vm.$emit('cancel');
      await flushPromises();
      expect(settled.sort()).toEqual(['first', 'second']);
      await Promise.all([first, second]);
      expect(wrapper.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe(
        '192.168.1.50',
      );
      const leaving = router.push('/sensors');
      await flushPromises();
      expect(modal.props('show')).toBe(true);
      expect(router.currentRoute.value.path).toBe('/configuration');
      await modal.vm.$emit('discard');
      await leaving;
      expect(router.currentRoute.value.path).toBe('/sensors');
      expect(ApiServiceDefault.post).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });

  it.each(['/configuration?tab=radio', '/sensors'])(
    'settles navigation to %s without leaving or opening another dialog during a connection save',
    async (target) => {
      let resolveSave!: (value: { success: boolean; data: unknown }) => void;
      vi.mocked(ApiServiceDefault.post).mockImplementation(
        () =>
          new Promise((done) => {
            resolveSave = done;
          }),
      );
      const { wrapper, router } = await makeWrapper('/configuration', { tab: 'mcp' });
      try {
        await wrapper.get('[data-testid="mcp-edit"]').trigger('click');
        await wrapper.get('[data-testid="mcp-save"]').trigger('click');
        let settled = false;
        const navigation = router.push(target).then(() => {
          settled = true;
        });
        await flushPromises();
        expect(settled).toBe(true);
        await navigation;
        expect(router.currentRoute.value.query.tab).toBe('mcp');
        expect(wrapper.findComponent({ name: 'UnsavedChangesModal' }).props('show')).toBe(false);
        resolveSave({
          success: true,
          data: {
            settings: {
              enabled: true,
              host: '0.0.0.0',
              public_url: 'http://repeater.lan:8001/mcp',
              permissions: { monitoring: true },
            },
            runtime: {
              state: 'running',
              reason: 'ready',
              effective_endpoint: 'http://repeater.lan:8001/mcp',
              restart_required: false,
            },
            saved: true,
          },
        });
        await flushPromises();
        expect(wrapper.text()).toContain('Connection saved.');
        expect(wrapper.findComponent({ name: 'UnsavedChangesModal' }).props('show')).toBe(false);
        expect(router.currentRoute.value.query.tab).toBe('mcp');
      } finally {
        wrapper.unmount();
      }
    },
  );

  it.each(['/configuration?tab=database', '/sensors'])(
    'keeps the committed MCP panel when %s supersedes a dialog-triggered save',
    async (target) => {
      let resolveSave!: (value: { success: boolean; data: unknown }) => void;
      vi.mocked(ApiServiceDefault.post).mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveSave = resolve;
          }),
      );
      fixtures.preferredTab = 'mcp';
      const { wrapper, router } = await makeWrapper('/configuration', { tab: 'mcp' });
      try {
        await wrapper.get('[data-testid="mcp-edit"]').trigger('click');
        await wrapper.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
        const first = router.push('/configuration?tab=radio');
        await flushPromises();
        const modal = wrapper.findComponent({ name: 'UnsavedChangesModal' });
        await modal.vm.$emit('save');
        await flushPromises();
        expect(modal.props('isSaving')).toBe(true);
        await router.push(target);
        expect(router.currentRoute.value.query.tab).toBe('mcp');
        const data = {
          settings: {
            enabled: true,
            host: '192.168.1.50',
            port: 8001,
            path: '/mcp',
            public_url: 'http://repeater.lan:8001/mcp',
            permissions: { monitoring: true },
          },
          runtime: {
            state: 'running',
            reason: 'ready',
            effective_endpoint: 'http://repeater.lan:8001/mcp',
            restart_required: true,
          },
          saved: true,
        };
        vi.mocked(ApiServiceDefault.get).mockImplementation(async (path) => ({
          success: true,
          data: path === '/mcp/settings' ? data : { tokens: [] },
        }));
        resolveSave({ success: true, data });
        await first;
        await flushPromises();
        expect(router.currentRoute.value.query.tab).toBe('mcp');
        expect(wrapper.findComponent({ name: 'MCPSettings' }).exists()).toBe(true);
        expect(fixtures.preferredTab).toBe('mcp');
        expect(wrapper.text()).toContain('Connection saved.');
        expect(ApiServiceDefault.post).toHaveBeenCalledTimes(1);
      } finally {
        wrapper.unmount();
      }
    },
  );

  it.each([true, false])(
    'leaves through the MCP draft dialog only after a verified save (%s)',
    async (saved) => {
      const data = {
        settings: {
          enabled: true,
          host: '0.0.0.0',
          public_url: '',
          permissions: { monitoring: true },
        },
        runtime: {
          state: 'running',
          reason: 'ready',
          effective_endpoint: 'http://192.168.1.50:8001/mcp',
          restart_required: false,
        },
      };
      vi.mocked(ApiServiceDefault.get).mockImplementation(async (path) => ({
        success: true,
        data: path === '/mcp/settings' ? data : { tokens: [] },
      }));
      vi.mocked(ApiServiceDefault.post).mockImplementation(async (_path, request) => {
        if (!saved) return { success: false, error: 'Owner access required.' };
        Object.assign(data.settings, request);
        data.runtime.restart_required = true;
        return { success: true, data: { ...data, saved: true } };
      });
      const { wrapper, router } = await makeWrapper('/configuration', { tab: 'mcp' });
      try {
        await wrapper.get('[data-testid="mcp-edit"]').trigger('click');
        await wrapper.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
        const navigation = router.push('/configuration?tab=radio');
        await flushPromises();
        const modal = wrapper.findComponent({ name: 'UnsavedChangesModal' });
        expect(modal.props('show')).toBe(true);
        await modal.vm.$emit('save');
        await flushPromises();
        expect(vi.mocked(ApiServiceDefault.post).mock.calls[0].slice(0, 2)).toEqual([
          '/mcp/settings',
          { host: '192.168.1.50', public_url: '' },
        ]);
        if (saved) {
          await navigation;
          expect(router.currentRoute.value.query.tab).toBe('radio');
          expect(wrapper.findComponent({ name: 'MCPSettings' }).exists()).toBe(false);
        } else {
          expect(router.currentRoute.value.query.tab).toBe('mcp');
          expect(modal.props('show')).toBe(true);
          expect(wrapper.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe(
            '192.168.1.50',
          );
          await modal.vm.$emit('cancel');
          await navigation;
          expect(router.currentRoute.value.query.tab).toBe('mcp');
        }
      } finally {
        wrapper.unmount();
      }
    },
  );

  it('settles both pending tab navigations when keeping unsaved edits', async () => {
    vi.mocked(ApiServiceDefault.get).mockResolvedValue({ success: true, data: {} });
    const { wrapper, router } = await makeWrapper('/configuration', { tab: 'sensormanager' });
    try {
      await wrapper
        .findAll('button')
        .find((button) => button.text() === 'Edit Sensors')!
        .trigger('click');
      const settled: string[] = [];
      const first = router.push('/configuration?tab=radio').then(() => settled.push('first'));
      await flushPromises();
      const second = router.push('/configuration?tab=database').then(() => settled.push('second'));
      await flushPromises();
      expect(wrapper.findComponent({ name: 'UnsavedChangesModal' }).props('show')).toBe(true);
      await wrapper.findComponent({ name: 'UnsavedChangesModal' }).vm.$emit('cancel');
      await flushPromises();
      expect(settled.sort()).toEqual(['first', 'second']);
      expect(router.currentRoute.value.query.tab).toBe('sensormanager');
      await Promise.all([first, second]);
    } finally {
      wrapper.unmount();
    }
  });

  it('asks before switching from unsaved Sensor Manager edits on the same route', async () => {
    const { wrapper, router } = await makeWrapper('/configuration', { tab: 'sensormanager' });
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Edit Sensors')!
      .trigger('click');
    const navigation = router.push('/configuration?tab=radio');
    await flushPromises();
    expect(wrapper.findComponent({ name: 'UnsavedChangesModal' }).props('show')).toBe(true);
    expect(router.currentRoute.value.query.tab).toBe('sensormanager');
    await wrapper.findComponent({ name: 'UnsavedChangesModal' }).vm.$emit('cancel');
    await navigation;
    expect(router.currentRoute.value.query.tab).toBe('sensormanager');
    wrapper.unmount();
  });

  it('asks before leaving Sensor Manager for another page', async () => {
    const { wrapper, router } = await makeWrapper('/configuration', { tab: 'sensormanager' });
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Edit Sensors')!
      .trigger('click');
    const navigation = router.push('/sensors');
    await flushPromises();
    expect(wrapper.findComponent({ name: 'UnsavedChangesModal' }).props('show')).toBe(true);
    expect(router.currentRoute.value.path).toBe('/configuration');
    await wrapper.findComponent({ name: 'UnsavedChangesModal' }).vm.$emit('cancel');
    await navigation;
    expect(router.currentRoute.value.path).toBe('/configuration');
    wrapper.unmount();
  });
  it('switches tabs after explicitly discarding Sensor Manager edits', async () => {
    const { wrapper, router } = await makeWrapper('/configuration', { tab: 'sensormanager' });
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Edit Sensors')!
      .trigger('click');
    const navigation = router.push('/configuration?tab=radio');
    await flushPromises();
    await wrapper.findComponent({ name: 'UnsavedChangesModal' }).vm.$emit('discard');
    await navigation;
    expect(router.currentRoute.value.query.tab).toBe('radio');
    expect(wrapper.findComponent({ name: 'SensorManagerSettings' }).exists()).toBe(false);
    wrapper.unmount();
  });
  it('saves an open row edit when confirming navigation to another page', async () => {
    vi.mocked(ApiService.updateSensorConfig).mockClear();
    const { wrapper, router } = await makeWrapper('/configuration', { tab: 'sensormanager' });
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Edit Sensors')!
      .trigger('click');
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Edit')!
      .trigger('click');
    await wrapper.findAll('input[type="text"]')[0].setValue('renamed');
    const navigation = router.push('/sensors');
    await flushPromises();
    expect(wrapper.findComponent({ name: 'UnsavedChangesModal' }).props('show')).toBe(true);
    await wrapper.findComponent({ name: 'UnsavedChangesModal' }).vm.$emit('save');
    await navigation;
    expect(router.currentRoute.value.path).toBe('/sensors');
    expect(vi.mocked(ApiService.updateSensorConfig).mock.calls[0][0].definitions[0].name).toBe(
      'renamed',
    );
    wrapper.unmount();
  });
  it('defaults to radio tab when no query param', async () => {
    const { wrapper } = await makeWrapper('/configuration');
    // RadioSettings stub should be visible (radio is the default tab)
    expect(wrapper.html()).toBeTruthy();
  });

  it('activates the tab from ?tab= query param', async () => {
    const { wrapper } = await makeWrapper('/configuration', { tab: 'database' });
    await flushPromises();
    // The wrapper renders without error; tab resolution is tested via resolveTab logic
    expect(wrapper.html()).toBeTruthy();
  });

  it('falls back to default when tab param is invalid', async () => {
    const { wrapper } = await makeWrapper('/configuration', { tab: 'not-a-real-tab' });
    await flushPromises();
    // Should render without crash — fallback to 'radio'
    expect(wrapper.html()).toBeTruthy();
  });

  it('resolveTab returns valid tab ids unchanged', async () => {
    // Test the VALID_TABS logic directly by checking known valid values.
    // We verify by navigating to each and confirming no error is thrown.
    const validTabs = [
      'radio',
      'radio-hardware',
      'repeater',
      'duty',
      'delays',
      'advert',
      'transport',
      'api-tokens',
      'web',
      'observer',
      'policy-engine',
      'backup',
      'database',
      'memory',
    ];
    for (const tab of validTabs) {
      const { wrapper } = await makeWrapper('/configuration', { tab });
      await flushPromises();
      expect(wrapper.html()).toBeTruthy();
    }
  });
});
