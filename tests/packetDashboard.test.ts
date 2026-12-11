import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import PacketTable from '@/components/tables/PacketTable.vue';
import { usePacketStore } from '@/stores/packets';
import { useDataService } from '@/stores/dataService';
import { setLocale } from '@/i18n';
import type { RecentPacket } from '@/types/api';

const sample: RecentPacket = {
  id: 1, timestamp: 1796550896, packet_hash: 'AABB', type: 5, route: 1,
  src_hash: 'A1', dst_hash: 'B2', rssi: -102, snr: 7.5, length: 84,
  payload: 'DEADBEEF', payload_length: 4, header: '09', raw_packet: '09DEADBEEF',
  transported: false, transmitted: true, is_duplicate: false, score: 0.75,
  tx_delay_ms: 146, rx_radio_id: 'local', tx_radio_id: 'local',
  original_path: ['AABBCCDD', '11223344'], forwarded_path: ['AABBCCDD', '11223344', '55667788'],
};
let view: VueWrapper;
beforeEach(() => {
  localStorage.clear();
  setLocale('en');
  setActivePinia(createPinia());
  usePacketStore().recentPackets = [{ ...sample }];
  vi.spyOn(useDataService(), 'ensure').mockResolvedValue(undefined);
  view = mount(PacketTable, { global: { stubs: { PacketDetailsModal: true } } });
});
afterEach(() => { view.unmount(); vi.restoreAllMocks(); localStorage.clear(); });

describe('dashboard packet reading', () => {
  it.each([
    ['array', ['AABBCCDD', '11223344', '55667788']],
    ['legacy JSON', '["AABBCCDD","11223344","55667788"]'],
  ])('freezes the displayed packets and %s paths while collection continues, then resumes with current data', async (_format, path) => {
    usePacketStore().recentPackets[0].forwarded_path = path as RecentPacket['forwarded_path'];
    await view.get('[data-action="pause-packets"]').trigger('click');
    usePacketStore().addRealtimePacket({ ...sample, id: 2, packet_hash: 'CCDD', type: 4, timestamp: sample.timestamp + 1 });
    usePacketStore().recentPackets.find(p => p.id === 1)!.snr = -3;
    const livePath = usePacketStore().recentPackets.find(p => p.id === 1)!.forwarded_path;
    if (Array.isArray(livePath)) livePath.push('FFFFFFFF');
    await nextTick();
    expect(usePacketStore().recentPackets).toHaveLength(2);
    expect(view.findAll('.dashboard-packet-card')).toHaveLength(1);
    expect(view.get('.dashboard-packet-card').text()).toContain('7.5 dB');
    expect(view.get('.dashboard-packet-open').findAll('.dashboard-packet-hop').map(hop => hop.text()))
      .toEqual(['AABBCCDD', '11223344', '55667788']);
    setLocale('de');
    await nextTick();
    expect(view.get('[data-action="pause-packets"]').text()).toContain('Fortsetzen');
    await view.get('[data-action="pause-packets"]').trigger('click');
    expect(view.findAll('.dashboard-packet-card')).toHaveLength(2);
    expect(view.text()).toContain('-3.0 dB');
  });

  it('filters and expands copies without opening details, and preserves full path and packet selection', async () => {
    usePacketStore().addRealtimePacket({ ...sample, id: 2, transmitted: false, is_duplicate: true, drop_reason: 'duplicate hash' });
    usePacketStore().addRealtimePacket({ ...sample, id: 3, packet_hash: 'DDFF', type: 4, timestamp: sample.timestamp + 2 });
    await nextTick();
    await view.get('[data-action="packet-filters"]').trigger('click');
    await view.get('select[aria-label="Type"]').setValue('5');
    expect(view.findAll('.dashboard-packet-card')).toHaveLength(1);
    expect(view.get('[data-action="packet-filters"]').text()).toContain('1');
    await view.get('.dashboard-packet-copies').trigger('click');
    expect(view.findAll('.dashboard-packet-card')).toHaveLength(2);
    expect(view.findComponent({ name: 'PacketDetailsModal' }).props('isOpen')).toBe(false);
    const open = view.get('.dashboard-packet-open');
    expect(open.text()).toContain('AABBCCDD');
    expect(open.text()).toContain('55667788');
    expect(open.text()).toContain('7.5 dB');
    expect(open.text()).toContain('-102 dBm');
    await open.trigger('click');
    expect(view.findComponent({ name: 'PacketDetailsModal' }).props('packet')).toMatchObject({ id: 1 });
    await view.findAll('.dashboard-packet-open')[1].trigger('click');
    expect(view.findComponent({ name: 'PacketDetailsModal' }).props('currentIndex')).toBe(1);
    expect(view.findComponent({ name: 'PacketDetailsModal' }).props('packet')).toMatchObject({ id: 2 });
  });

  it('explains how to receive new packets when the new-only view is paused', async () => {
    await view.get('[data-action="pause-packets"]').trigger('click');
    await view.get('[data-action="packet-filters"]').trigger('click');
    const showNew = view.findAll('button').find(button => button.text() === 'Show New')!;
    await showNew.trigger('click');
    usePacketStore().addRealtimePacket({ ...sample, id: 2, timestamp: Math.floor(Date.now() / 1000) + 1, packet_hash: 'NEW1' });
    await nextTick();
    expect(view.findAll('.dashboard-packet-card')).toHaveLength(0);
    expect(view.text()).toContain('Resume to show new packets');
    await view.get('[data-action="pause-packets"]').trigger('click');
    expect(view.findAll('.dashboard-packet-card')).toHaveLength(1);
  });
});
