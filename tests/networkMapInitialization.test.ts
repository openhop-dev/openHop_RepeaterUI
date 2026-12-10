import { afterEach, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';
import NetworkMap from '@/components/neighbors/NetworkMap.vue';

// Keep real Leaflet rendering; only omit the external basemap/network layer.
vi.mock('@/utils/mapTiles', () => ({
  createMapBaseLayer: () => ({ dispose() {} }),
}));

const advert = {
  id: 1,
  timestamp: 1,
  pubkey: 'a'.repeat(64),
  node_name: 'Delayed neighbour',
  is_repeater: true,
  route_type: 1,
  contact_type: 'Repeater',
  latitude: 51,
  longitude: -1,
  first_seen: 1,
  last_seen: 1,
  rssi: -90,
  snr: 5,
  advert_count: 1,
  is_new_neighbor: false,
};

let wrapper: VueWrapper | undefined;
afterEach(() => {
  wrapper?.unmount();
  vi.clearAllTimers();
  vi.useRealTimers();
});

it.each(['replace', 'append'])(
  'renders late adverts after an array %s, then clears removed neighbours',
  async (arrival) => {
    vi.useFakeTimers();
    const adverts = ref<(typeof advert)[]>([]);
    wrapper = mount(
      defineComponent({
        setup: () => () =>
          h(NetworkMap, {
            adverts: adverts.value,
            baseLatitude: 51,
            baseLongitude: -1,
          }),
      }),
      { attachTo: document.body },
    );
    Object.defineProperties(wrapper.get('.leaflet-map-container').element, {
      clientWidth: { value: 800 },
      clientHeight: { value: 600 },
    });

    await vi.advanceTimersByTimeAsync(400);
    expect(wrapper.find('.leaflet-pane').exists()).toBe(false);

    if (arrival === 'replace') adverts.value = [{ ...advert }];
    else adverts.value.push({ ...advert });
    await nextTick();
    await vi.advanceTimersByTimeAsync(300);

    expect(wrapper.find('.leaflet-pane').exists()).toBe(true);
    expect(wrapper.findAll('.leaflet-marker-icon')).toHaveLength(2);

    adverts.value = [];
    await nextTick();
    await vi.advanceTimersByTimeAsync(300);
    expect(wrapper.findAll('.leaflet-marker-icon')).toHaveLength(1);
  },
);
