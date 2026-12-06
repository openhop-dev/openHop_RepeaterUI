import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { setLocale } from '@/i18n';
import { useAppRuntimeStore } from '@/stores/appRuntime';

const chartState = vi.hoisted(() => ({ instances: [] as Array<{
  data: { datasets: Array<{ label: string }> };
  options: { scales: { y: { title?: { text: string } } } };
  update: ReturnType<typeof vi.fn>;
}> }));
vi.mock('chart.js', () => {
  class FakeChart {
    static register = vi.fn();
    data;
    options;
    update = vi.fn();
    destroy = vi.fn();
    constructor(_context: unknown, config: { data: (typeof chartState.instances)[number]['data']; options: (typeof chartState.instances)[number]['options'] }) {
      this.data = config.data;
      this.options = config.options;
      chartState.instances.push(this);
    }
  }
  return { Chart: FakeChart, LinearScale: {}, PointElement: {}, LineElement: {}, LineController: {}, ScatterController: {}, TimeScale: {}, Tooltip: {}, Legend: {}, Title: {} };
});
vi.mock('chartjs-adapter-date-fns', () => ({}));
vi.mock('@/utils/api', () => ({ default: {
  getNeighborLinks: vi.fn(async () => ({ success: true, data: { links: [{ peer_hash: 'AB12', path_hash_size: 2, sample_count: 9, duplicate_sample_count: 2, active: true, ewma_score: 0.8 }], count: 1 } })),
  getNeighborLinkHistory: vi.fn(async () => ({ success: true, data: { rows: [{ timestamp: 1700000050, rssi: -93, snr: 7, score: 0.8, is_duplicate: false }], count: 1 } })),
} }));
import ApiService from '@/utils/api';
import NeighbourLinks from '@/views/NeighbourLinks.vue';

afterEach(() => vi.restoreAllMocks());

describe('loaded analytics locale changes', () => {
  it('relabels cached chart data in place while preserving filters and API request counts', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    const pinia = createPinia();
    setActivePinia(pinia);
    useAppRuntimeStore().markAuthenticated();
    const wrapper = mount(NeighbourLinks, { global: { plugins: [pinia], stubs: { ChartCard: { template: '<div><slot /></div>' } } } });
    try {
      await flushPromises();
      await wrapper.get('[data-testid="search-input"]').setValue('AB12');
      await flushPromises();
      const charts = [...chartState.instances];
      const liveCalls = vi.mocked(ApiService.getNeighborLinks).mock.calls.length;
      const historyCalls = vi.mocked(ApiService.getNeighborLinkHistory).mock.calls.length;
      const scoreChart = charts.find(chart => chart.options.scales.y.title?.text === 'RX score');
      expect(scoreChart).toBeDefined();
      const data = scoreChart!.data.datasets;
      setLocale('de');
      await flushPromises();
      expect(chartState.instances).toEqual(charts);
      expect(scoreChart!.options.scales.y.title?.text).toBe('RX-Wert');
      expect(scoreChart!.data.datasets[0]!.label).toContain('RX-Wert');
      expect(scoreChart!.data.datasets).not.toBe(data);
      expect(scoreChart!.update).toHaveBeenCalledWith('none');
      expect((wrapper.get('[data-testid="search-input"]').element as HTMLInputElement).value).toBe('AB12');
      expect(ApiService.getNeighborLinks).toHaveBeenCalledTimes(liveCalls);
      expect(ApiService.getNeighborLinkHistory).toHaveBeenCalledTimes(historyCalls);
    } finally { wrapper.unmount(); }
  });
});
