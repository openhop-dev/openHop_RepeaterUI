import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import L from 'leaflet';
import AppearanceSettings from '@/components/configuration/AppearanceSettings.vue';
import NeighborTable from '@/components/neighbors/NeighborTable.vue';
import NeighborDetailsModal from '@/components/modals/NeighborDetailsModal.vue';
import NetworkMap from '@/components/neighbors/NetworkMap.vue';
import { useDistanceUnits } from '@/composables/useDistanceUnits';
import { formatDistance } from '@/utils/formatters';
import { setLocale } from '@/i18n';

// Exercise real map popups without requesting external map tiles.
vi.mock('@/utils/mapTiles', () => ({ createMapBaseLayer: () => ({ dispose() {} }) }));

const preference = useDistanceUnits();
const views: VueWrapper[] = [];
function keep<T extends VueWrapper>(view: T): T {
  views.push(view);
  return view;
}
const neighbor = {
  id: 1,
  timestamp: 1,
  pubkey: 'ab'.repeat(32),
  node_name: 'North relay',
  is_repeater: true,
  route_type: 1,
  contact_type: 'Repeater',
  latitude: 52,
  longitude: -1,
  first_seen: 1,
  last_seen: 1,
  rssi: -92,
  snr: 5,
  advert_count: 1,
  is_new_neighbor: false,
  zero_hop: true,
};

beforeEach(() => {
  setActivePinia(createPinia());
  preference.setDistanceUnit('km');
  document.cookie = 'openhop_distance_unit=; path=/; max-age=0';
});
afterEach(() => {
  views.splice(0).forEach((view) => view.unmount());
  preference.setDistanceUnit('km');
  document.cookie = 'openhop_distance_unit=; path=/; max-age=0';
  document.body.style.overflow = '';
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('converts kilometres using the international mile, rounding only the display', () => {
  expect(formatDistance(12.34)).toBe('12.3 km');
  expect(formatDistance(1.609344, 'mi', 2)).toBe('1.00 mi');
  expect(formatDistance(0, 'mi')).toBe('0.0 mi');
  expect(formatDistance(0.1609344, 'mi', 2)).toBe('0.10 mi');
});

it('restores the preference after a fresh app load and ignores invalid saved choices', async () => {
  preference.setDistanceUnit('mi');
  expect(document.cookie).toContain('openhop_distance_unit=mi');
  vi.resetModules();
  const fresh = (await import('@/composables/useDistanceUnits')).useDistanceUnits();
  expect(fresh.distanceUnit.value).toBe('mi');
  expect(fresh.formatDistance(1.609344, 2)).toBe('1.00 mi');
  fresh.setDistanceUnit('invalid');
  expect(fresh.distanceUnit.value).toBe('mi');
  document.cookie = 'openhop_distance_unit=invalid; path=/';
  vi.resetModules();
  expect(
    (await import('@/composables/useDistanceUnits')).useDistanceUnits().distanceUnit.value,
  ).toBe('km');
});

it('updates desktop/mobile neighbour distances and an open details dialog from Appearance', async () => {
  vi.useFakeTimers();
  const appearance = keep(mount(AppearanceSettings));
  const table = keep(
    mount(NeighborTable, {
      props: {
        contactType: 'Repeater',
        contactTypeKey: '2',
        adverts: [neighbor],
        originalCount: 1,
        color: 'green',
        baseLatitude: 51,
        baseLongitude: -1,
      },
    }),
  );
  const details = keep(
    mount(NeighborDetailsModal, {
      props: { neighbor, isOpen: true, baseLatitude: 51, baseLongitude: -1 },
      global: { stubs: { Teleport: true } },
    }),
  );
  expect(table.text()).toContain('111.2 km');
  expect(details.text()).toContain('111.19 km');
  await appearance.get('#distance-unit').setValue('mi');
  expect(table.text()).toContain('69.1 mi');
  expect(table.text()).not.toContain('111.2 km');
  expect(details.text()).toContain('69.09 mi');
  expect(neighbor).toMatchObject({ latitude: 52, longitude: -1 });
  await appearance.get('#distance-unit').setValue('km');
  expect(details.text()).toContain('111.19 km');
});

it('translates the setting without changing the saved unit', async () => {
  const appearance = keep(mount(AppearanceSettings));
  await appearance.get('#distance-unit').setValue('mi');
  setLocale('de');
  await nextTick();
  expect(appearance.text()).toContain('Entfernungseinheiten');
  expect(appearance.get('option[value="mi"]').text()).toBe('Meilen');
  expect(appearance.get('#distance-unit').element).toHaveProperty('value', 'mi');
});

it.each(['marker', 'connection'])(
  'refreshes an open %s distance without rebuilding or panning the map',
  async (kind) => {
    vi.useFakeTimers();
    const maps = vi.spyOn(L, 'map');
    const view = keep(
      mount(NetworkMap, {
        props: { adverts: [neighbor], baseLatitude: 51, baseLongitude: -1 },
        attachTo: document.body,
      }),
    );
    Object.defineProperties(view.get('.leaflet-map-container').element, {
      clientWidth: { value: 800 },
      clientHeight: { value: 600 },
    });
    await vi.advanceTimersByTimeAsync(1500);
    const map = maps.mock.results[0]!.value as L.Map;
    map.setView([51.5, -1], 8, { animate: false });
    await vi.advanceTimersByTimeAsync(500);
    const layers: L.Layer[] = [];
    map.eachLayer((layer) => {
      if (kind === 'marker' ? layer instanceof L.Marker : layer instanceof L.Polyline) {
        if (layer.getPopup()) layers.push(layer);
      }
    });
    const layer = layers[layers.length - 1]!;
    layer.getPopup()!.options.autoPan = false;
    layer.openPopup();
    await vi.advanceTimersByTimeAsync(500);
    expect(view.get('.leaflet-popup-content').text()).toContain('111.19 km');
    const popup = layer.getPopup();
    popup!.options.autoPan = true;
    const center = map.getCenter();
    const zoom = map.getZoom();
    preference.setDistanceUnit('mi');
    await nextTick();
    expect(view.get('.leaflet-popup-content').text()).toContain('69.09 mi');
    expect(layer.getPopup()).toBe(popup);
    expect(layer.isPopupOpen()).toBe(true);
    expect(popup!.options.autoPan).toBe(true);
    expect(map.getCenter()).toEqual(center);
    expect(map.getZoom()).toBe(zoom);
    expect(maps).toHaveBeenCalledTimes(1);
  },
);
