import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import L from 'leaflet';
import { setLocale } from '@/i18n';
import DiscoveryModal from '@/components/modals/DiscoveryModal.vue';
import PingResultModal from '@/components/modals/PingResultModal.vue';
import NetworkMap from '@/components/neighbors/NetworkMap.vue';
import Neighbors from '@/views/Neighbors.vue';
import ApiService from '@/utils/api';
import { useNeighborStore } from '@/stores/neighbors';
import { useDataService } from '@/stores/dataService';

// Keep real Leaflet and popup rendering; only remove the external network basemap.
vi.mock('@/utils/mapTiles', () => ({ createMapBaseLayer: () => ({ dispose() {} }) }));
const found = {
  pub_key: 'ab'.repeat(32),
  node_hash: '0xABCD',
  node_name: 'discovery.failed',
  node_type_name: 'Room Server',
  inbound_snr: 3.5,
  response_snr: -2,
  rssi: -92,
};
const ping = {
  target_id: '0xABCD',
  rtt_ms: 1234,
  rssi: -92,
  snr_db: 3.5,
  path: ['AABB', 'CCDD'],
  tag: 7,
  path_hash_mode: 1,
};
const advert = {
  id: 1,
  timestamp: 1,
  pubkey: 'ab'.repeat(32),
  node_name: '<img src=x onerror=alert(1)>',
  is_repeater: true,
  route_type: 1,
  contact_type: 'Room Server',
  latitude: 51,
  longitude: -1,
  first_seen: 1,
  last_seen: 1,
  rssi: -92,
  snr: 3.5,
  advert_count: 1,
  is_new_neighbor: false,
  zero_hop: true,
};
const wrappers: VueWrapper[] = [];
const keep = <T extends VueWrapper>(v: T): T => {
  wrappers.push(v);
  return v;
};
const global = { stubs: { Teleport: true } };
const button = (v: VueWrapper, text: string) => v.findAll('button').find((b) => b.text() === text)!;
async function german() {
  setLocale('de');
  await nextTick();
}
class Stream extends EventTarget {
  static latest: Stream;
  onerror: (() => void) | null = null;
  constructor() {
    super();
    Stream.latest = this;
  }
  close() {}
}
beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
});
afterEach(() => {
  wrappers.splice(0).forEach((v) => v.unmount());
  document.body.style.overflow = '';
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('discovery, ping and map localization', () => {
  it('translates discovery actions while preserving node names, metrics and emitted records', async () => {
    const view = keep(mount(DiscoveryModal, { props: { show: true, results: [found] }, global }));
    await german();
    expect(view.text()).toContain('Repeater-Erkennung');
    expect(view.text()).toContain('Raumserver');
    expect(view.text()).toContain('discovery.failed');
    expect(view.text()).toContain('+3.5 dB');
    await button(view, 'Hinzufügen').trigger('click');
    expect(view.emitted('add')?.[0]).toEqual([found]);
    await button(view, 'Ping').trigger('click');
    expect(view.emitted('ping')?.[0]).toEqual([found]);
    await button(view, 'Erneut suchen').trigger('click');
    await view.get('[aria-label="Erkennungsdialog schließen"]').trigger('click');
    expect(view.emitted('rediscover')).toHaveLength(1);
  });

  it('keeps loading and backend error states reactive without treating diagnostics as message keys', async () => {
    const view = keep(mount(DiscoveryModal, { props: { show: true, loading: true }, global }));
    await german();
    expect(view.text()).toContain('Erkennungsanfrage wird gesendet...');
    await view.setProps({ loading: false, error: 'discovery.failed' });
    expect(view.text()).toContain('discovery.failed');
    expect(view.text()).toContain('Fehler');
  });

  it('translates an existing ping result while retaining hash width, path and measured RTT', async () => {
    vi.useFakeTimers();
    const view = keep(
      mount(PingResultModal, { props: { show: true, result: ping, nodeName: 'Unknown' }, global }),
    );
    await german();
    expect(view.text()).toContain('Ping-Ergebnis');
    expect(view.text()).toContain('Hin- und Rücklaufzeit');
    expect(view.text()).toContain('2-Byte-Pfad-Hashes aktiv');
    expect(view.text()).toContain('Unknown');
    expect(view.text()).toContain('AABB');
    expect(view.text()).toContain('CCDD');
    expect(view.text()).toContain('1234');
    expect(ping.path_hash_mode).toBe(1);
    await view.get('[aria-label="Ping-Ergebnis schließen"]').trigger('click');
    expect(view.emitted('close')).toHaveLength(1);
  });

  it('uses the backend one-byte fallback for an unexpected explicit hash mode', async () => {
    vi.useFakeTimers();
    const view = keep(
      mount(PingResultModal, {
        props: { show: true, result: { ...ping, path_hash_mode: 3, path: ['AA', 'BB'] } },
        global,
      }),
    );
    await german();
    expect(view.text()).not.toContain('4-Byte-Pfad-Hashes');
    expect(view.text()).not.toContain('Dieses Ergebnis verwendet Pfad-Hashes mit mehreren Bytes');
    expect(view.text()).toContain('AA');
    expect(view.text()).toContain('BB');
  });

  it('updates ping loading and raw error states in place', async () => {
    const view = keep(mount(PingResultModal, { props: { show: true, loading: true }, global }));
    await german();
    expect(view.text()).toContain('Warte auf Antwort...');
    await view.setProps({ loading: false, error: 'radio timeout: EIO' });
    expect(view.text()).toContain('Ping fehlgeschlagen');
    expect(view.text()).toContain('radio timeout: EIO');
  });

  it('translates a disconnected discovery stream without sending another discovery request', async () => {
    vi.stubGlobal('EventSource', Stream);
    useNeighborStore().advertsByType = { '2': [{ ...advert, latitude: null, longitude: null }] };
    vi.spyOn(useDataService(), 'ensure').mockResolvedValue(undefined);
    vi.spyOn(ApiService, 'startNeighborDiscovery').mockResolvedValue({
      success: true,
      data: {
        session_id: 'test-session',
        tag: 7,
        status: 'running',
        timeout: 5,
        count: 0,
        error: null,
      },
    } as never);
    vi.spyOn(ApiService, 'getNeighborDiscoveryStreamUrl').mockReturnValue('/mock/discovery');
    const view = keep(
      mount(Neighbors, { global: { stubs: { Teleport: true, NetworkMap: true } } }),
    );
    await button(view, 'Discover Repeaters').trigger('click');
    await flushPromises();
    Stream.latest.onerror?.();
    await nextTick();
    expect(view.text()).toContain('Discovery stream disconnected unexpectedly');
    await german();
    expect(view.text()).toContain('Die Verbindung zur Erkennung wurde unerwartet unterbrochen');
    expect(ApiService.startNeighborDiscovery).toHaveBeenCalledTimes(1);
    expect(ApiService.startNeighborDiscovery).toHaveBeenCalledWith(5, 1 << 2, 0, false);
  });

  it('translates missing-location map guidance', async () => {
    const view = keep(mount(NetworkMap, { props: { adverts: [] } }));
    await german();
    expect(view.text()).toContain('Keine gültigen Koordinaten verfügbar');
  });

  it('updates an open real Leaflet base popup and legend without rebuilding the map', async () => {
    vi.useFakeTimers();
    const view = keep(
      mount(NetworkMap, {
        props: { adverts: [advert], baseLatitude: 51, baseLongitude: -1 },
        attachTo: document.body,
      }),
    );
    Object.defineProperties(view.get('.leaflet-map-container').element, {
      clientWidth: { value: 800 },
      clientHeight: { value: 600 },
    });
    await vi.advanceTimersByTimeAsync(500);
    const pane = view.get('.leaflet-map-pane').element;
    await view.findAll('.leaflet-marker-icon')[0].trigger('click');
    expect(view.get('.leaflet-popup-content').text()).toContain('Base Station');
    await german();
    expect(view.get('.leaflet-popup-content').text()).toContain('Basisstation');
    expect(view.text()).toContain('Knotentypen');
    expect(view.get('.leaflet-map-pane').element).toBe(pane);
  });

  it('keeps an edge popup and the map center stable when its translated content grows', async () => {
    vi.useFakeTimers();
    const maps = vi.spyOn(L, 'map');
    const view = keep(
      mount(NetworkMap, {
        props: { adverts: [advert], baseLatitude: 51, baseLongitude: -1 },
        attachTo: document.body,
      }),
    );
    Object.defineProperties(view.get('.leaflet-map-container').element, {
      clientWidth: { value: 800 },
      clientHeight: { value: 600 },
    });
    await vi.advanceTimersByTimeAsync(1500);
    const map = maps.mock.results[0].value as L.Map;
    const markers: L.Marker[] = [];
    map.eachLayer((layer) => {
      if (layer instanceof L.Marker) markers.push(layer);
    });
    const node = markers[1];
    node.openPopup();
    await vi.advanceTimersByTimeAsync(500);
    const popup = node.getPopup()!;
    Object.defineProperties(popup.getElement()!, {
      offsetWidth: { value: 420 },
      offsetHeight: { value: 200 },
    });
    const autoPan = popup.options.autoPan;
    popup.options.autoPan = false;
    popup.setLatLng(map.containerPointToLatLng([780, 300]));
    popup.options.autoPan = autoPan;
    const center = map.getCenter();
    const zoom = map.getZoom();
    await german();
    await vi.advanceTimersByTimeAsync(600);
    expect(map.getCenter().lat).toBe(center.lat);
    expect(map.getCenter().lng).toBe(center.lng);
    expect(map.getZoom()).toBe(zoom);
    expect(map.hasLayer(node)).toBe(true);
    expect(node.getPopup()).toBe(popup);
    expect(node.isPopupOpen()).toBe(true);
    expect(popup.options.autoPan).toBe(autoPan);
    expect(view.get('.leaflet-popup-content').text()).toContain('Raumserver');
  });

  it('keeps markup-like node names as text in translated real Leaflet popups', async () => {
    vi.useFakeTimers();
    const view = keep(
      mount(NetworkMap, {
        props: { adverts: [advert], baseLatitude: 51, baseLongitude: -1 },
        attachTo: document.body,
      }),
    );
    Object.defineProperties(view.get('.leaflet-map-container').element, {
      clientWidth: { value: 800 },
      clientHeight: { value: 600 },
    });
    await vi.advanceTimersByTimeAsync(500);
    await view.findAll('.leaflet-marker-icon')[1].trigger('click');
    await german();
    const popup = view.get('.leaflet-popup-content');
    expect(popup.text()).toContain(advert.node_name);
    expect(popup.find('img').exists()).toBe(false);
    expect(popup.text()).toContain('Raumserver');
    expect(popup.text()).toContain('Zuletzt gesehen');
  });
});
