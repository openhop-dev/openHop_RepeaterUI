import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { defineComponent, h, nextTick } from 'vue';
import GPSDiagnostics from '@/views/GPSDiagnostics.vue';
import { setLocale } from '@/i18n';
import ApiService from '@/utils/api';
import { useAppRuntimeStore } from '@/stores/appRuntime';
import type { GPSDiagnostics as Snapshot } from '@/types/api';

// SSE is the external boundary; the real view handles state and rendering.
class GpsStream {
  static all: GpsStream[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    GpsStream.all.push(this);
  }
  static get open() {
    return GpsStream.all.filter((stream) => !stream.closed);
  }
  send(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
  close() {
    this.closed = true;
  }
}

// The WebGL globe is replaced by a probe that shows what the page hands it.
const GlobeProbe = defineComponent({
  name: 'GnssGlobe',
  props: ['satellites', 'receiver', 'time', 'selectedKey', 'stale'],
  setup(props, { slots }) {
    return () =>
      h('div', { 'data-test': 'globe', 'data-receiver': JSON.stringify(props.receiver), 'data-plotted': props.satellites.length }, [
        slots.status?.(),
        slots.readout?.(),
      ]);
  },
});

const fix = (overrides: Partial<Snapshot> = {}): Snapshot => ({
  enabled: true,
  running: true,
  source: { type: 'serial', device: '/dev/ttyACM0', stale_after_seconds: 10 },
  status: { state: 'valid_fix', fix_valid: true, stale: false, age_seconds: 0.4 },
  fix: { valid: true, quality: 1, gsa_fix_type: 3 },
  position: { latitude: 42.3601, longitude: -71.0589, altitude_m: 43.2 },
  gps_position: { latitude: 42.3601, longitude: -71.0589, altitude_m: 43.2 },
  position_meta: { source: 'gps', policy: 'fallback_to_config' },
  accuracy: { hdop: 0.8 },
  time: { datetime_utc: '2026-12-10T15:45:12+00:00' },
  satellites: {
    used_count: 1,
    used_prns: ['05'],
    in_view_count: 2,
    in_view: [
      { prn: '05', elevation_degrees: 60, azimuth_degrees: 120, snr_db: 41 },
      { prn: '70', elevation_degrees: null, azimuth_degrees: null, snr_db: null },
    ],
  },
  ...overrides,
});

const wrappers: VueWrapper[] = [];
function show() {
  const wrapper = mount(GPSDiagnostics, { global: { stubs: { GnssGlobe: GlobeProbe } } });
  wrappers.push(wrapper);
  return wrapper;
}
const receiver = (wrapper: VueWrapper) =>
  JSON.parse(wrapper.get('[data-test="globe"]').attributes('data-receiver') ?? 'null');

beforeEach(() => {
  setActivePinia(createPinia());
  setLocale('en');
  GpsStream.all = [];
  vi.stubGlobal('EventSource', GpsStream);
  useAppRuntimeStore().markAuthenticated();
});
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('GPS diagnostics page', () => {
  it.each(['en', 'de'] as const)('uses the browser clock format while retaining UTC with %s interface labels', async (language) => {
    setLocale(language);
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockResolvedValue({ success: true, data: fix() });
    const view = show();
    await flushPromises();
    const expected = new Date('2026-12-10T15:45:12Z').toLocaleTimeString(undefined, {
      hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC',
    });
    expect(view.get('.hud-detail').text()).toContain(`${expected} UTC`);
  });

  it('loads a snapshot, then follows the documented stream', async () => {
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockResolvedValue({ success: true, data: fix() });
    const view = show();
    await flushPromises();
    expect(GpsStream.open).toHaveLength(1);
    expect(GpsStream.open[0].url).toContain('/api/gps_stream');
    expect(view.text()).toContain('Valid fix');
    expect(view.text()).toContain('42.36010° N');
    expect(view.text()).toContain('71.05890° W');
    expect(view.text()).toContain('FN42li');

    GpsStream.open[0].send({ type: 'snapshot', data: fix({ accuracy: { hdop: 3.2 } }) });
    await nextTick();
    expect(view.text()).toContain('3.2');
    expect(view.text()).toContain('Good');
  });

  it('never draws a receiver without a position at latitude 0, longitude 0', async () => {
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockResolvedValue({
      success: true,
      data: fix({
        status: { state: 'invalid_fix', fix_valid: false, age_seconds: 1 },
        fix: { valid: false },
        position: { latitude: null, longitude: null },
        gps_position: { latitude: null, longitude: null },
      }),
    });
    const view = show();
    await flushPromises();
    expect(receiver(view)).toBeNull();
    expect(view.text()).toContain('No fix');
    expect(view.text()).toContain('Waiting for receiver position');
  });

  it('lists a satellite with no reported angles or signal without inventing zeros', async () => {
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockResolvedValue({ success: true, data: fix() });
    const view = show();
    await flushPromises();
    await view.get('#gps-tab-satellites').trigger('click');
    const rows = view.findAll('.satellite-table tbody tr');
    expect(rows).toHaveLength(2);
    const unknown = rows[1].text();
    expect(unknown).toContain('R06');
    expect(unknown).toContain('n/a');
    expect(unknown).not.toContain('0°');
    expect(view.text()).toContain('2 listed · 1 with a sky position');
  });

  it('marks a configured location as approximate and names its source', async () => {
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockResolvedValue({
      success: true,
      data: fix({
        status: { state: 'invalid_fix', fix_valid: false, age_seconds: 1 },
        position: { latitude: 42.37, longitude: -71.04 },
        gps_position: { latitude: null, longitude: null },
        manual_position: { latitude: 42.37, longitude: -71.04 },
        position_meta: { source: 'manual_config', policy: 'fallback_to_config' },
      }),
    });
    const view = show();
    await flushPromises();
    expect(receiver(view)).toMatchObject({ approximate: true, label: 'Configured site' });
    expect(view.text()).toContain('Configured location');
  });

  it('shows a fix as stale once the receiver has been quiet for too long', async () => {
    vi.useFakeTimers();
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockResolvedValue({ success: true, data: fix() });
    const view = show();
    await flushPromises();
    expect(view.text()).toContain('Valid fix');
    await vi.advanceTimersByTimeAsync(12_000);
    expect(view.text()).toContain('Stale');
    expect(view.text()).not.toContain('Valid fix');
    expect(receiver(view)).toMatchObject({ approximate: true, label: 'Last position' });
  });

  it('keeps a newer stream snapshot when an older refresh answers late', async () => {
    let release: (value: { success: true; data: Snapshot }) => void = () => {};
    const request = vi
      .spyOn(ApiService, 'getGpsDiagnostics')
      .mockResolvedValueOnce({ success: true, data: fix() })
      .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const view = show();
    await flushPromises();
    await view.get('button.btn-secondary').trigger('click');
    expect(request).toHaveBeenCalledTimes(2);
    GpsStream.open[0].send({ type: 'snapshot', data: fix({ accuracy: { hdop: 1.5 } }) });
    release({ success: true, data: fix({ accuracy: { hdop: 9.5 } }) });
    await flushPromises();
    expect(view.text()).toContain('1.5');
    expect(view.text()).not.toContain('9.5');
  });

  it('opens no stream when the page is left before the first answer arrives', async () => {
    let release: (value: { success: true; data: Snapshot }) => void = () => {};
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockImplementation(
      () => new Promise((resolve) => { release = resolve; }),
    );
    const view = show();
    view.unmount();
    release({ success: true, data: fix() });
    await flushPromises();
    expect(GpsStream.all).toHaveLength(0);
  });

  it('closes the stream when leaving and when connections must stop', async () => {
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockResolvedValue({ success: true, data: fix() });
    const view = show();
    await flushPromises();
    const runtime = useAppRuntimeStore();
    runtime.setDocumentVisible(false);
    await nextTick();
    expect(GpsStream.open).toHaveLength(0);
    expect(view.text()).toContain('Paused');
    runtime.setDocumentVisible(true);
    await nextTick();
    expect(GpsStream.open).toHaveLength(1);
    view.unmount();
    expect(GpsStream.open).toHaveLength(0);
  });

  it('reconnects with a new stream after an error and reports stream errors', async () => {
    vi.useFakeTimers();
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockResolvedValue({ success: true, data: fix() });
    const view = show();
    await flushPromises();
    const first = GpsStream.open[0];
    first.send({ type: 'error', error: 'serial port vanished' });
    await nextTick();
    expect(view.get('[role="alert"]').text()).toBe('serial port vanished');
    first.onerror?.();
    await nextTick();
    expect(first.closed).toBe(true);
    expect(view.text()).toContain('Reconnecting');
    await vi.advanceTimersByTimeAsync(1100);
    expect(GpsStream.open).toHaveLength(1);
    expect(GpsStream.open[0]).not.toBe(first);
  });

  it('translates receiver states and labels in German', async () => {
    vi.spyOn(ApiService, 'getGpsDiagnostics').mockResolvedValue({ success: true, data: fix() });
    const view = show();
    await flushPromises();
    setLocale('de');
    await nextTick();
    expect(view.text()).toContain('Position gültig');
    expect(view.text()).toContain('3D-Position');
    expect(view.text()).toContain('42,36010° N');
    expect(view.text()).toContain('71,05890° W');
  });
});
