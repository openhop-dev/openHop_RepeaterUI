import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import PacketTypesChart from '@/components/charts/PacketTypesChart.vue';
import AirtimeUtilizationChart, {
  __resetAirtimeCache,
} from '@/components/charts/AirtimeUtilizationChart.vue';
import { toRadioPanels } from '@/composables/useAirtimeSeries';
import { usePacketStore } from '@/stores/packets';
import { streamingGet } from '@/utils/streamingFetch';
vi.mock('@/utils/streamingFetch', () => ({ streamingGet: vi.fn() }));
const get = vi.mocked(streamingGet);
const emptyAirtime = { success: true, data: { buckets: [], rx_total: 0, tx_total: 0 } };
const distribution = (name: string, count: number) => ({
  success: true,
  data: { series: [{ name, type: name, data: [[0, count]] }] },
});
const wrappers: ReturnType<typeof mount>[] = [];
afterEach(() => wrappers.splice(0).forEach((w) => w.unmount()));
beforeEach(() => {
  setActivePinia(createPinia());
  __resetAirtimeCache();
  get.mockReset();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
});

describe('dashboard chart windows', () => {
  it('requests the selected airtime window and ignores an older response arriving last', async () => {
    let release!: (value: unknown) => void;
    get.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }) as never,
    );
    const wrapper = mount(AirtimeUtilizationChart, { props: { hours: 24 } });
    wrappers.push(wrapper);
    get.mockResolvedValueOnce(emptyAirtime as never);
    get.mockResolvedValueOnce({
      success: true,
      data: { total_packets: 0, transmitted_packets: null, dropped_packets: null },
    });
    await wrapper.setProps({ hours: 1 });
    await flushPromises();
    const requests = get.mock.calls.filter(([path]) => path === '/airtime_chart_data');
    const params = requests[requests.length - 1]![1]!;
    expect(get).toHaveBeenCalledWith('/packet_stats', { hours: 1 });
    expect(Number(params.end_timestamp) - Number(params.start_timestamp)).toBeGreaterThanOrEqual(
      3600,
    );
    expect(Number(params.end_timestamp) - Number(params.start_timestamp)).toBeLessThan(3660);
    release({ success: false, error: 'Old window failed' });
    await flushPromises();
    expect(wrapper.text()).not.toContain('Old window failed');
  });

  it('keeps a shorter packet window independent of realtime 24h totals and ignores stale responses', async () => {
    let release!: (value: unknown) => void;
    get.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }) as never,
    );
    const wrapper = mount(PacketTypesChart, { props: { hours: 24 } });
    wrappers.push(wrapper);
    get.mockResolvedValueOnce(distribution('Custom Packet', 7) as never);
    await wrapper.setProps({ hours: 6 });
    await flushPromises();
    expect(get.mock.calls[get.mock.calls.length - 1]![1]).toEqual({ hours: 6 });
    usePacketStore().packetStats = { packet_types: [{ type: 4, count: 999 }] } as never;
    await flushPromises();
    release(distribution('Node Advertisement', 100));
    await flushPromises();
    const rows = wrapper.find('[data-testid="mobile-packet-types"]');
    expect(rows.text()).toContain('Custom Packet');
    expect(rows.text()).toContain('7');
    expect(rows.text()).not.toContain('999');
    expect(rows.text()).not.toContain('100');
  });

  it('shows every packet type and its count without hover, including custom types', async () => {
    get.mockResolvedValue({
      success: true,
      data: {
        series: [
          { name: 'Custom Packet', type: 'custom_packet', data: [[0, 7]] },
          { name: 'Node Advertisement', type: 'node_advertisement', data: [[0, 30]] },
        ],
      },
    } as never);
    const wrapper = mount(PacketTypesChart);
    wrappers.push(wrapper);
    await flushPromises();
    const rows = wrapper.find('[data-testid="mobile-packet-types"]').findAll('li');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain('30');
    expect(rows[1].text()).toContain('Custom Packet');
    expect(rows[1].text()).toContain('7');
    expect(wrapper.text()).toContain('Total: 37 packets');
  });

  it('keeps the selected radio while changing range, and falls back if it is removed', async () => {
    const radios = ['local', 'link'].map((radio_id) => ({
      radio_id,
      profile: null,
      buckets: [],
      rx_total: 0,
      tx_total: 0,
    }));
    get.mockResolvedValue({
      success: true,
      data: { buckets: [], radios, rx_total: 0, tx_total: 0 },
    } as never);
    const wrapper = mount(AirtimeUtilizationChart);
    wrappers.push(wrapper);
    await flushPromises();
    await wrapper.find('select').setValue('link');
    await wrapper.setProps({ hours: 1 });
    await flushPromises();
    expect(wrapper.find('select').element.value).toBe('link');
    expect(get.mock.calls.map(([path]) => path)).toEqual([
      '/airtime_chart_data',
      '/airtime_chart_data',
    ]);
    get.mockResolvedValue({
      success: true,
      data: {
        buckets: [],
        radios: [radios[0], { ...radios[1], radio_id: 'new' }],
        rx_total: 0,
        tx_total: 0,
      },
    } as never);
    await wrapper.setProps({ hours: 6 });
    await flushPromises();
    expect(wrapper.find('select').element.value).toBe('local');
  });

  it('computes window averages before smoothing and includes idle buckets', () => {
    const [panel] = toRadioPanels(
      {
        bucket_seconds: 60,
        buckets: [{ timestamp: 0, rx_ms: 30_000, tx_ms: 6000, rx_count: 1, tx_count: 1 }],
        rx_total: 1,
        tx_total: 1,
      },
      { startTime: 0, bucketSeconds: 60, bucketCount: 2 },
      { radioId: 'local', profile: null },
    );
    expect(panel.averageRx).toBe(25);
    expect(panel.averageTx).toBe(5);
  });
});
