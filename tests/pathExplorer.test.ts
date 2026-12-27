import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import type { Ref } from 'vue';
import PathExplorer from '@/views/PathExplorer.vue';
import { graphConnections, layoutPaths } from '@/utils/pathExplorer';
import type { PathReport, PathStats } from '@/types/pathExplorer';
const api = vi.hoisted(() => ({ get: vi.fn() }));
const radios = vi.hoisted(() => ({ scope: null as unknown as Ref<string> }));
vi.mock('@/utils/api', () => ({
  default: api,
  ApiService: api,
  apiClient: {},
  API_SERVER_URL: '',
}));
vi.mock('@/composables/useRadioProfiles', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const { ref } = await import('vue');
  radios.scope = ref('all');
  return {
    ...original,
    useRadioScope: () => ({
      profiles: ref([
        { radioId: 'a', profile: null },
        { radioId: 'b', profile: null },
      ]),
      scope: radios.scope,
    }),
  };
});
const stats: PathStats = {
  observations: 3,
  unique_packets: 2,
  repeated_observations: 1,
  unidentified_observations: 0,
  flagged_duplicates: 1,
  first_seen: 100,
  last_seen: 200,
};
function fixture(): PathReport {
  return {
    start_timestamp: 1000,
    end_timestamp: 4600,
    hours: 1,
    radio_id: null,
    summary: { ...stats, path_count: 1 },
    coverage: {
      scanned_rows: 4,
      max_rows: 50000,
      limited: null,
      oldest_scanned_timestamp: 1000,
      excluded: { trace: 1 },
      shown_paths: 1,
      omitted_paths: 0,
      identity_catalog_limited: false,
    },
    nodes: [
      {
        ...stats,
        id: '1:AA',
        hash: 'AA',
        hash_bytes: 1,
        name: 'Actual stored relay',
        resolution: 'matched',
        candidate_count: 1,
        candidates: [{ public_key: 'AA' + '11'.repeat(31), name: 'Actual stored relay' }],
      },
      {
        ...stats,
        id: '1:BB',
        hash: 'BB',
        hash_bytes: 1,
        name: null,
        resolution: 'ambiguous',
        candidate_count: 2,
        candidates: [
          { public_key: 'BB' + '22'.repeat(31), name: 'Candidate one' },
          { public_key: 'BB' + '33'.repeat(31), name: 'Candidate two' },
        ],
      },
    ],
    paths: [
      {
        ...stats,
        id: 'stored-path',
        hops: ['1:AA', '1:BB'],
        radio_id: 'a',
        samples: [
          { id: 42, timestamp: 2000, type: 5, packet_hash: '11'.repeat(8), is_duplicate: false },
        ],
      },
    ],
    edges: [
      { ...stats, source: '1:AA', target: '1:BB', kind: 'sequence' },
      {
        ...stats,
        source: '1:BB',
        target: 'observer:radio:a',
        kind: 'last_hop',
        rssi_mean: -92,
        snr_mean: -2,
      },
    ],
    timeline: Array.from({ length: 60 }, (_, i) => ({ ...stats, timestamp: 1000 + i * 60 })),
  };
}
const wrappers: ReturnType<typeof mount>[] = [];
function page() {
  const wrapper = mount(PathExplorer, {
    global: { plugins: [createPinia()], stubs: { PacketDetailsModal: true } },
  });
  wrappers.push(wrapper);
  return wrapper;
}
beforeEach(() => {
  vi.clearAllMocks();
  radios.scope.value = 'all';
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  api.get.mockImplementation(async (endpoint: string) => ({
    success: true,
    data:
      endpoint === 'packet_by_id'
        ? {
            id: 42,
            packet_hash: '11'.repeat(8),
            timestamp: 2000,
            type: 5,
            route: 1,
            transmitted: false,
            rssi: -92,
            snr: -2,
            score: 0,
            tx_delay_ms: 0,
            src_hash: '',
            dst_hash: '',
            length: 30,
            original_path: '["AA","BB"]',
          }
        : fixture(),
  }));
});
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  vi.useRealTimers();
});
describe('Path Explorer stored evidence', () => {
  it('renders backend names, paths and final-hop readings with no example data', async () => {
    const wrapper = page();
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith(
      'path_explorer',
      { hours: 1, radio_id: 'all' },
      expect.anything(),
    );
    expect(wrapper.text()).toContain('Actual stored relay');
    expect(wrapper.text()).toContain('AA');
    expect(wrapper.text()).toContain('Ambiguous identity');
    expect(wrapper.text()).not.toContain('Town Centre');
    expect(wrapper.text()).not.toContain('Example data');
    expect(wrapper.find('.path-inspector details').attributes('open')).toBeUndefined();
    expect(wrapper.text()).toContain('-92.0 dBm');
    expect(wrapper.text()).toContain('final hop only');
  });
  it('remote identifiers do not acquire the last-hop RF measurements', async () => {
    const wrapper = page();
    await flushPromises();
    await wrapper
      .findAll('.path-node')
      .find((b) => b.text().includes('Actual stored relay'))!
      .trigger('click');
    expect(wrapper.findAll('.path-rf')).toHaveLength(0);
    expect(wrapper.text()).toContain('No remote-hop RSSI');
  });
  it('scopes to the chosen radio and reports limits and missing identities', async () => {
    const data = fixture();
    data.coverage.limited = 'row_limit';
    data.summary.unique_packets = null;
    data.summary.unidentified_observations = 1;
    api.get.mockResolvedValue({ success: true, data });
    const wrapper = page();
    await flushPromises();
    expect(wrapper.text()).toContain('Partial report');
    expect(wrapper.text()).toContain('Unique/repeat totals are unavailable');
    await wrapper.get('[data-testid="radio-scope-a"]').trigger('click');
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith(
      'path_explorer',
      { hours: 1, radio_id: 'a' },
      expect.anything(),
    );
  });
  it('loads supporting packet details through the existing read API', async () => {
    const wrapper = page();
    await flushPromises();
    await wrapper.findAll('.path-samples button')[0]!.trigger('click');
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith('packet_by_id', { packet_id: 42 });
    expect(wrapper.findComponent({ name: 'PacketDetailsModal' }).exists()).toBe(true);
  });
  it('does not substitute fake nodes for empty or failed history', async () => {
    api.get.mockResolvedValueOnce({
      success: true,
      data: {
        ...fixture(),
        nodes: [],
        paths: [],
        edges: [],
        summary: { ...stats, observations: 0, unique_packets: 0, path_count: 0 },
      },
    });
    const wrapper = page();
    await flushPromises();
    expect(wrapper.text()).toContain('No recorded flood paths');
    expect(wrapper.findAll('.path-node')).toHaveLength(0);
    api.get.mockRejectedValueOnce(new Error('private DB detail'));
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Latest')!
      .trigger('click');
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('could not be loaded');
    expect(wrapper.text()).not.toContain('private DB detail');
  });
  it('scrubs a fixed stored window without sending or overlapping requests', async () => {
    const wrapper = page();
    await flushPromises();
    vi.useFakeTimers();
    const slider = wrapper.get('input[type="range"]');
    await slider.setValue('30');
    await vi.advanceTimersByTimeAsync(360);
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith(
      'path_explorer',
      { hours: 1, radio_id: 'all', start_timestamp: 1000, end_timestamp: 2800 },
      expect.anything(),
    );
    expect(api.get.mock.calls.every((c) => ['path_explorer', 'packet_by_id'].includes(c[0]))).toBe(
      true,
    );
  });
});
describe('Path layout', () => {
  it.each([280, 340, 800])('keeps native node targets within a %spx graph', (width) => {
    const data = fixture();
    const { points } = layoutPaths(data.paths, width, width < 600);
    expect(points.every((p) => p.x >= 56 && p.x + 56 <= width)).toBe(true);
    expect(new Set(points.map((p) => p.id)).size).toBe(points.length);
    expect(graphConnections(data.paths, points)).toHaveLength(2);
  });
  it('shows a labelled last-four-hop scope without changing the stored path', () => {
    const data = fixture();
    data.paths[0]!.hops = ['1:11', '1:22', '1:33', '1:44', '1:55', '1:66'];
    const { points } = layoutPaths(data.paths, 800, false);
    expect(points).toHaveLength(5);
    expect(data.paths[0]!.hops).toHaveLength(6);
    expect(points.some((p) => p.id === '1:11')).toBe(false);
  });
});
