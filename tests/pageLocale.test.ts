import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import Dashboard from '@/views/Dashboard.vue';
import { setLocale } from '@/i18n';
import ApiService, { apiClient } from '@/utils/api';
import { AxiosError } from 'axios';
import { streamingGet } from '@/utils/streamingFetch';
import { usePacketStore } from '@/stores/packets';
import { useSystemStore } from '@/stores/system';
import { useDataService } from '@/stores/dataService';
import StatsCards from '@/components/ui/StatsCards.vue';
import ChartCard from '@/components/ui/ChartCard.vue';
import PacketTypesChart from '@/components/charts/PacketTypesChart.vue';
import AirtimeUtilizationChart, {
  __resetAirtimeCache,
} from '@/components/charts/AirtimeUtilizationChart.vue';
import Logs from '@/views/Logs.vue';
import Help from '@/views/Help.vue';

vi.mock('@/utils/streamingFetch', () => ({ streamingGet: vi.fn() }));

// SSE is the external boundary; the real view handles state, filtering and rendering.
class LogStream extends EventTarget {
  static latest: LogStream;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    super();
    LogStream.latest = this;
  }
  close() {}
}
const wrappers: VueWrapper[] = [];
function keep<T extends VueWrapper>(wrapper: T): T {
  wrappers.push(wrapper);
  return wrapper;
}
async function german() {
  setLocale('de');
  await nextTick();
}

beforeEach(() => {
  setActivePinia(createPinia());
  __resetAirtimeCache();
  vi.stubGlobal('EventSource', LogStream);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('localized pages', () => {
  it('switches summary labels without changing packet counters or uptime', async () => {
    vi.spyOn(useDataService(), 'ensure').mockResolvedValue(undefined);
    const packets = usePacketStore();
    packets.$patch({
      packetStats: { total_packets: 42, transmitted_packets: 7, dropped_packets: 2 },
    } as never);
    useSystemStore().stats = { uptime_seconds: 90000 } as never;
    const view = keep(mount(StatsCards));
    expect(view.text()).toContain('RX Packets');
    await german();
    expect(view.text()).toContain('Empfangene Pakete');
    expect(view.text()).toContain('Laufzeit');
    expect(view.text()).toContain('1 T 1 Std.');
    expect(view.text()).toContain('42');
    expect(packets.packetStats?.total_packets).toBe(42);
  });

  it('switches chart retry controls while preserving a backend diagnostic and countdown', async () => {
    vi.useFakeTimers();
    const view = keep(mount(ChartCard, { props: { isLoading: false, error: null } }));
    await view.setProps({ error: 'USB radio0 unavailable: EIO' });
    await vi.advanceTimersByTimeAsync(2000);
    await german();
    expect(view.text()).toContain('Laden fehlgeschlagen');
    expect(view.text()).toContain('USB radio0 unavailable: EIO');
    expect(view.text()).toContain('Erneuter Versuch in 28 s');
    await view.get('button').trigger('click');
    expect(view.emitted('retry')).toHaveLength(1);
  });

  it('translates chart groups and packet totals without translating protocol names', async () => {
    vi.mocked(streamingGet).mockResolvedValue({
      success: true,
      data: {
        series: [{ name: 'Plain Text Message', type: '2', data: [[100, 1]] }],
      },
    } as never);
    const view = keep(mount(PacketTypesChart));
    await flushPromises();
    await german();
    expect(view.text()).toContain('Pakettypen');
    expect(view.text()).toContain('Nutzdaten');
    expect(view.text()).toContain('Plain Text Message');
    expect(view.text()).toContain('Insgesamt: 1 Paket');
    usePacketStore().$patch({ packetStats: { packet_types: [{ type: 2, count: 3 }] } } as never);
    await nextTick();
    expect(view.text()).toContain('Insgesamt: 3 Pakete');
    expect(view.text()).toContain('Plain Text Message');
  });

  it('translates an existing frontend chart error without resetting its retry countdown', async () => {
    vi.useFakeTimers();
    vi.mocked(streamingGet).mockResolvedValue({ success: true, data: {} } as never);
    const view = keep(mount(PacketTypesChart));
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.text()).toContain('Retrying in 28s');
    expect(view.text()).toContain('No series data in server response');
    await german();
    expect(view.text()).toContain('Die Serverantwort enthält keine Datenreihen');
    expect(view.text()).toContain('Erneuter Versuch in 28 s');
    const attempts = vi.mocked(streamingGet).mock.calls.length;
    await vi.advanceTimersByTimeAsync(28000);
    expect(vi.mocked(streamingGet).mock.calls.length).toBe(attempts + 1);
  });

  it('preserves unsuccessful packet-chart backend diagnostics when switching language', async () => {
    vi.mocked(streamingGet).mockResolvedValue({
      success: false,
      error: 'storage database is locked',
    } as never);
    const view = keep(mount(PacketTypesChart));
    await flushPromises();
    expect(view.text()).toContain('storage database is locked');
    await german();
    expect(view.text()).toContain('storage database is locked');
  });

  it('translates normalized network failures without changing the English API error contract', async () => {
    vi.spyOn(apiClient, 'get').mockRejectedValue(
      new AxiosError('no response', 'ERR_NETWORK', undefined, {}),
    );
    let normalized: unknown;
    try {
      await ApiService.get('/packet_type_graph_data');
    } catch (error) {
      normalized = error;
    }
    expect(normalized).toBeInstanceOf(Error);
    expect((normalized as Error).message).toBe('Network error - no response received');
    vi.mocked(streamingGet).mockRejectedValue(normalized);
    const view = keep(mount(PacketTypesChart));
    await flushPromises();
    expect(view.text()).toContain('Network error - no response received');
    await german();
    expect(view.text()).toContain('Netzwerkfehler – keine Antwort erhalten');
  });

  it('translates airtime labels and screen-reader descriptions with radio identities intact', async () => {
    vi.mocked(streamingGet).mockResolvedValue({
      success: true,
      data: {
        bucket_seconds: 60,
        radios: ['local', 'link'].map((radio_id) => ({
          radio_id,
          profile: {
            frequency_hz: 869618000,
            bandwidth_hz: 62500,
            spreading_factor: 8,
            coding_rate: 8,
            preamble_length: 32,
          },
          buckets: [],
          rx_total: 2,
          tx_total: 1,
        })),
      },
    } as never);
    const view = keep(mount(AirtimeUtilizationChart));
    await flushPromises();
    await german();
    expect(view.text()).toContain('Funkzeitauslastung');
    expect(view.text()).toContain('Keine Aktivität auf diesem Funkmodul');
    expect(view.get('canvas').attributes('aria-label')).toBe(
      'Funkzeitauslastung für Funkmodul local',
    );
    expect(view.findAll('.sr-only')[0].text()).toContain('2 empfangen, 1 gesendet');
    expect(view.findAll('.sr-only')[0].text()).toContain('Präambel: 32 Symbole');
    expect(view.get('[title]').attributes('title')).toContain('Präambel: 32 Symbole');
    expect(view.text()).toContain('RX/Std. (24 Std.)');
    expect(view.text()).toContain('link');
  });

  it('switches log controls and stream state while preserving raw logs, filters and details', async () => {
    vi.spyOn(ApiService, 'getLogs').mockResolvedValue({
      logs: [
        {
          id: 1,
          timestamp: '2026-12-06T12:34:56Z',
          level: 'WARNING',
          logger: 'radio.ch341',
          message: 'RX state timeout',
          module: 'radio_driver',
          line: 42,
          exception: 'EIO: read failed',
        },
      ],
    } as never);
    const view = keep(mount(Logs));
    await flushPromises();
    LogStream.latest.onopen?.();
    await nextTick();
    expect(view.text()).toContain('System Logs');
    await view
      .get('input[placeholder="Search logger, message, exception, module..."]')
      .setValue('timeout');
    await german();
    expect(view.text()).toContain('Systemprotokolle');
    expect(view.text()).toContain('Live pausieren');
    expect(view.text()).toContain('RX state timeout');
    expect(view.text()).toContain('WARNING');
    expect(view.text()).toContain('radio.ch341');
    const search = view.get('input[placeholder="Logger, Meldung, Ausnahme, Modul durchsuchen..."]');
    expect((search.element as HTMLInputElement).value).toBe('timeout');
    await view.get('.cursor-pointer.px-3').trigger('click');
    expect(view.text()).toContain('Vollständige Meldung');
    expect(view.text()).toContain('EIO: read failed');
    await search.setValue('no match');
    expect(view.text()).toContain('Keine Protokolleinträge anzuzeigen');
    const pause = view.findAll('button').find((button) => button.text() === 'Live pausieren')!;
    await pause.trigger('click');
    expect(view.text()).toContain('Pausiert');
    setLocale('en');
    await nextTick();
    expect(view.text()).toContain('Paused');
    expect(view.text()).toContain('Resume Live');
  });

  it('keeps pending log counts reactive across language changes and follows the latest entry', async () => {
    vi.spyOn(ApiService, 'getLogs').mockResolvedValue({ logs: [] } as never);
    const view = keep(mount(Logs));
    await flushPromises();
    await view
      .findAll('button')
      .find((button) => button.text() === 'Following Tail')!
      .trigger('click');
    const send = (id: number) =>
      LogStream.latest.dispatchEvent(
        new MessageEvent('log', {
          data: JSON.stringify({
            entry: {
              id,
              timestamp: '2026-12-06T12:34:56Z',
              level: 'INFO',
              logger: 'radio.ch341',
              message: `RX ${id}`,
            },
          }),
        }),
      );
    send(1);
    await nextTick();
    expect(view.text()).toContain('1 new line waiting');
    await german();
    expect(view.text()).toContain('1 neue Zeile wartet');
    send(2);
    await nextTick();
    expect(view.text()).toContain('2 neue Zeilen warten');
    await view
      .findAll('button')
      .find((button) => button.text() === 'Zu den neuesten (2)')!
      .trigger('click');
    await nextTick();
    expect(view.text()).toContain('Aktuell');
    expect(view.text()).not.toContain('neue Zeilen warten');
  });

  it('updates in-flight chart status without refetching or changing the request', async () => {
    vi.mocked(streamingGet).mockReturnValue(new Promise(() => {}));
    const view = keep(mount(PacketTypesChart));
    expect(view.text()).toContain('Connecting...');
    const callsBefore = vi.mocked(streamingGet).mock.calls.length;
    const calls = vi.mocked(streamingGet).mock.calls;
    const call = calls[calls.length - 1]!;
    call[2]?.onPhaseChange?.('receiving');
    await german();
    expect(view.text()).toContain('Daten werden empfangen...');
    expect(vi.mocked(streamingGet).mock.calls.length).toBe(callsBefore);
  });

  it('translates the dashboard warning while preserving service names, commands and diagnostics', async () => {
    vi.spyOn(ApiService, 'listPlugins').mockResolvedValue({
      success: false,
      error: '503 service unavailable',
    } as never);
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: Dashboard }],
    });
    const view = keep(
      mount(Dashboard, {
        global: {
          plugins: [router],
          stubs: {
            StatsCards: true,
            PacketTypesChart: true,
            AirtimeUtilizationChart: true,
            PacketTable: true,
          },
        },
      }),
    );
    await flushPromises();
    await german();
    const alert = view.get('[role="alert"]');
    expect(alert.text()).toContain('Die Plugin-Verwaltung ist nicht verfügbar');
    expect(alert.text()).toContain('Der Repeater läuft weiterhin');
    expect(alert.text()).toContain('openhop-plugin-manager');
    expect(alert.text()).toContain('sudo bash ./manage.sh upgrade');
    expect(alert.text()).toContain('503 service unavailable');
    expect(alert.findAll('code')).toHaveLength(2);
  });

  it('translates Help while retaining the official documentation link', async () => {
    const view = keep(mount(Help));
    await german();
    expect(view.text()).toContain('Hilfe und Dokumentation');
    expect(view.get('a').text()).toContain('Dokumentation öffnen');
    expect(view.get('a').attributes('href')).toBe(
      'https://docs.openhop.dev/projects/openhop-repeater/',
    );
    expect(view.get('a').attributes('rel')).toBe('noopener noreferrer');
  });
});
