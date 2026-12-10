import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import Sidebar from '@/components/nav/Sidebar.vue';
import { useSystemStore } from '@/stores/system';
import type { NavItemConfig } from '@/config/navigation';
import type { SystemStats } from '@/types/api';

vi.mock('@/utils/api', () => ({
  default: { get: vi.fn(), post: vi.fn() },
  apiClient: { streamingGet: vi.fn() },
}));

const wrappers: VueWrapper[] = [];
function flatten(items: NavItemConfig[]): NavItemConfig[] {
  return items.flatMap((item) => [item, ...flatten(item.children ?? [])]);
}

async function sidebar(mcp: unknown, mobileOpen = false) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const system = useSystemStore();
  // Deliberately include missing/malformed opt-in values from an older or invalid wire payload.
  system.stats = { version: '1.0.0', core_version: '1.0.0', config: {}, mcp } as SystemStats;
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/configuration', component: { template: '<div />' } }],
  });
  await router.push('/configuration?tab=radio');
  const wrapper = shallowMount(Sidebar, {
    props: { mobileOpen },
    global: {
      plugins: [pinia, router],
      stubs: { NavItem: { name: 'NavItem', props: ['item'], template: '<span />' } },
    },
  });
  wrappers.push(wrapper);
  await flushPromises();
  const items = () =>
    flatten(wrapper.findAllComponents({ name: 'NavItem' }).map((node) => node.props('item')));
  return { wrapper, system, items };
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MCP navigation requires explicit loaded YAML opt-in', () => {
  it.each([undefined, {}, { enabled: false }, { enabled: 'true' }, { enabled: 1 }])(
    'hides MCP for non-enabled configuration %j, including menu search',
    async (mcp) => {
      const { wrapper, items } = await sidebar(mcp);
      expect(items().some((item) => item.id === 'config-mcp')).toBe(false);
      await wrapper.get('input[placeholder="Search menu..."]').setValue('MCP');
      expect(items().some((item) => item.id === 'config-mcp')).toBe(false);
    },
  );

  it.each([false, true])('shows enabled MCP in desktop/mobile navigation (%s)', async (mobile) => {
    const { items } = await sidebar({ enabled: true, state: 'running' }, mobile);
    expect(items().find((item) => item.id === 'config-mcp')).toMatchObject({
      route: '/configuration',
      params: { tab: 'mcp' },
      enabledWhen: 'mcp',
    });
  });

  it('keeps an opted-in failed listener discoverable for diagnosis', async () => {
    const { items } = await sidebar({ enabled: true, state: 'failed', reason: 'bind_failed' });
    expect(items().some((item) => item.id === 'config-mcp')).toBe(true);
  });

  it('reacts to refreshed configured enablement without using runtime readiness as opt-in', async () => {
    const { system, items } = await sidebar({ enabled: false, state: 'running' });
    expect(items().some((item) => item.id === 'config-mcp')).toBe(false);
    system.stats!.mcp = {
      enabled: true,
      state: 'starting',
      reason: 'starting',
      effective_endpoint: null,
      capability_groups: [],
    };
    await flushPromises();
    expect(items().some((item) => item.id === 'config-mcp')).toBe(true);
    system.stats!.mcp = {
      enabled: false,
      state: 'stopping',
      reason: 'stopping',
      effective_endpoint: null,
      capability_groups: [],
    };
    await flushPromises();
    expect(items().some((item) => item.id === 'config-mcp')).toBe(false);
  });
});
