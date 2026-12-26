import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import { pendingPacketRule } from '@/utils/packetPolicyDraft';
import { setLocale } from '@/i18n';
import ApiService from '@/utils/api';
import { usePacketStore } from '@/stores/packets';
import { useDataService } from '@/stores/dataService';
import type { RecentPacket } from '@/types/api';
import PacketTable from '@/components/tables/PacketTable.vue';
import PacketArchive from '@/views/PacketArchive.vue';
import PacketDetailsModal from '@/components/modals/PacketDetailsModal.vue';

const sample: RecentPacket = {
  id: 1,
  timestamp: 1796550896,
  packet_hash: 'AABBCCDDEEFF0011',
  type: 2,
  route: 1,
  src_hash: 'A1',
  dst_hash: 'B2',
  rssi: -92,
  snr: 6,
  length: 7,
  payload: 'DEADBEEF',
  payload_length: 4,
  header: '09',
  raw_packet: '0901AADEADBEEF',
  transported: false,
  transmitted: true,
  is_duplicate: false,
  score: 0.75,
  tx_delay_ms: 12,
  rx_radio_id: 'local',
  tx_radio_id: 'link',
  original_path: ['AA'],
  forwarded_path: ['AA', 'BB'],
};
const wrappers: VueWrapper[] = [];
function keep<T extends VueWrapper>(wrapper: T): T {
  wrappers.push(wrapper);
  return wrapper;
}
async function german() {
  setLocale('de');
  await nextTick();
}
function modal(extra = {}) {
  return keep(
    mount(PacketDetailsModal, {
      props: { packet: sample, isOpen: true, ...extra },
      global: { stubs: { Teleport: true } },
    }),
  );
}
beforeEach(() => {
  pendingPacketRule.value = null;
  localStorage.clear();
  setActivePinia(createPinia());
  usePacketStore().recentPackets = [{ ...sample }];
  vi.spyOn(useDataService(), 'ensure').mockResolvedValue(undefined);
  vi.spyOn(usePacketStore(), 'fetchFilteredPackets').mockResolvedValue([{ ...sample }]);
  vi.spyOn(ApiService, 'get').mockResolvedValue({ success: true, data: [] });
});
afterEach(() => {
  wrappers.splice(0).forEach((view) => view.unmount());
  document.body.style.overflow = '';
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('packet view localization', () => {
  it.each([false, true])('opens an unsaved packet rule only after successful navigation (blocked: %s)', async (blocked) => {
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/packets', component: { template: '<div />' } },
      { path: '/configuration', name: 'configuration', component: { template: '<div />' } },
    ] });
    await router.push('/packets');
    if (blocked) router.beforeEach(() => false);
    const post = vi.spyOn(ApiService, 'post');
    const view = keep(mount(PacketDetailsModal, { props: { packet: sample, isOpen: true },
      global: { plugins: [router], stubs: { Teleport: true } } }));
    await view.get('button[data-action="packet-rule"]').trigger('click');
    await flushPromises();
    const guidance = view.get('[data-testid="packet-rule-guidance"]');
    expect(guidance.text()).toContain('one-byte channel ID');
    expect(guidance.text()).toContain('any available policy key');
    expect(guidance.text()).toContain('Group Data');
    expect(guidance.text()).toContain('first matching rule');
    expect(router.currentRoute.value.path).toBe('/packets');
    expect(pendingPacketRule.value).toBeNull();
    expect(post).not.toHaveBeenCalled();
    await guidance.get('[data-action="review-packet-rule"]').trigger('click');
    await flushPromises();
    if (blocked) {
      expect(router.currentRoute.value.path).toBe('/packets');
      expect(pendingPacketRule.value).toBeNull();
      expect(view.emitted('close')).toBeUndefined();
      expect(view.text()).toContain('Could not open the policy editor');
    } else {
      expect(router.currentRoute.value.fullPath).toBe('/configuration?tab=policy-engine');
      expect(pendingPacketRule.value).toMatchObject({ name: 'Rule from packet 1', enabled: false });
      expect(view.emitted('close')).toHaveLength(1);
      expect(JSON.stringify(localStorage)).not.toContain(sample.payload);
    }
  });

  it.each(['button', 'escape', 'backdrop'])('returns from rule guidance without a draft or navigation: %s', async (method) => {
    const post = vi.spyOn(ApiService, 'post');
    const view = keep(mount(PacketDetailsModal, { attachTo: document.body,
      props: { packet: sample, isOpen: true }, global: { stubs: { Teleport: true } } }));
    const button = view.get<HTMLButtonElement>('[data-action="packet-rule"]');
    button.element.focus();
    await button.trigger('click');
    await flushPromises();
    const guidance = view.get('[data-testid="packet-rule-guidance"]');
    expect(document.activeElement?.id).toBe('packet-rule-guidance-title');
    expect(view.find('[data-action="packet-rule"]').exists()).toBe(false);
    if (method === 'button') await guidance.get('[data-action="cancel-packet-rule"]').trigger('click');
    if (method === 'escape') await guidance.trigger('keydown', { key: 'Escape' });
    if (method === 'backdrop') await view.get('.modal-backdrop').trigger('click');
    await flushPromises();
    expect(view.find('[data-testid="packet-rule-guidance"]').exists()).toBe(false);
    expect(document.activeElement).toBe(view.get('[data-action="packet-rule"]').element);
    expect(pendingPacketRule.value).toBeNull();
    expect(view.emitted('close')).toBeUndefined();
    expect(post).not.toHaveBeenCalled();
  });

  it('retranslates guidance and cancels it if the selected packet changes', async () => {
    const view = modal();
    await view.get('[data-action="packet-rule"]').trigger('click');
    await german();
    const guidance = view.get('[data-testid="packet-rule-guidance"]');
    expect(guidance.text()).toContain('Ein-Byte-Kanalkennung');
    expect(guidance.text()).toContain('Gruppendaten');
    await view.setProps({ packet: { ...sample, id: 2, packet_hash: 'ccdd' } });
    expect(view.find('[data-testid="packet-rule-guidance"]').exists()).toBe(false);
    expect(pendingPacketRule.value).toBeNull();
  });

  it.each(['en', 'de'] as const)('keeps browser timestamp formatting with %s interface labels', (language) => {
    setLocale(language);
    const date = new Date(sample.timestamp * 1000);
    const view = keep(mount(PacketTable));
    expect(view.get('.dashboard-packet-time').text()).toBe(date.toLocaleTimeString());
    expect(view.get('.packet-row').text()).toContain(date.toLocaleTimeString());
    expect(view.get('h3').text()).toBe(language === 'de' ? 'Letzte Pakete' : 'Recent Packets');
    expect(modal().text()).toContain(date.toLocaleString());
  });

  it('changes table labels while preserving a selected protocol filter and packet bytes', async () => {
    const view = keep(mount(PacketTable));
    await view.findAll('select')[0].setValue('2');
    await german();
    expect(view.get('h3').text()).toBe('Letzte Pakete');
    expect(view.text()).toContain('Weitergeleitet');
    expect(view.text()).toContain('TXT_MSG');
    expect(view.text()).toContain('flood');
    expect((view.findAll('select')[0].element as HTMLSelectElement).value).toBe('2');
    expect(localStorage.getItem('pymc_pref_packetTable_selectedType')).toBe('"2"');
    expect(usePacketStore().recentPackets[0].payload).toBe('DEADBEEF');
  });

  it('keeps custom table titles literal', async () => {
    const view = keep(mount(PacketTable, { props: { title: 'My RX station' } }));
    await german();
    expect(view.get('h3').text()).toBe('My RX station');
  });

  it('shows total packet size separately from payload length in packet details', async () => {
    const view = modal();
    const size = () => view.findAll('.packet-field-row').find(row => row.text().includes('Size'));
    expect(size()?.text()).toContain('7 bytes');
    expect(view.text()).toContain('4 bytes');
    await german();
    const translated = view.findAll('.packet-field-row').find(row => row.text().includes('Größe'));
    expect(translated?.text()).toContain('7 Bytes');
  });

  it('keeps legacy encoded hop IDs intact when inspecting linked copies', () => {
    const path = JSON.stringify(JSON.stringify(['AABBCCDD', '11223344']));
    const legacy = { ...sample, original_path: path, forwarded_path: path } as unknown as RecentPacket;
    const copy = { ...legacy, id: 2, transmitted: false, original_path: JSON.stringify(JSON.stringify(['AABBCCDD', '99887766'])) } as unknown as RecentPacket;
    const view = modal({ packet: legacy, linkedDuplicatePackets: [legacy, copy] });
    expect(view.text()).toContain('AABBCCDD');
    expect(view.text()).toContain('11223344');
    expect(view.text()).toContain('99887766');
  });

  it('localizes archive filters without changing server query values or backend drop reasons', async () => {
    usePacketStore().recentPackets = [
      { ...sample, drop_reason: 'Policy blocked packet: test-rule' },
    ];
    const view = keep(mount(PacketArchive));
    await flushPromises();
    const selects = view.findAll('select');
    await selects[0].setValue('2');
    await selects[1].setValue('1');
    await german();
    expect(view.get('h3').text()).toBe('Paketarchiv');
    expect(view.text()).toContain('Alle Verwerfungsgründe');
    expect(view.text()).toContain('Policy blocked packet: test-rule');
    expect(view.find('input[placeholder="Hash, Quelle, Ziel, Nutzdaten..."]').exists()).toBe(true);
    const fetches = vi.mocked(usePacketStore().fetchFilteredPackets).mock.calls;
    expect(fetches[fetches.length - 1][0]).toMatchObject({ type: 2, route: 1, limit: 100 });
    const before = fetches.length;
    setLocale('en');
    await nextTick();
    expect(vi.mocked(usePacketStore().fetchFilteredPackets).mock.calls).toHaveLength(before);
  });

  it('keeps duplicate expansion and plural status summaries when switching languages', async () => {
    usePacketStore().recentPackets = [
      { ...sample },
      {
        ...sample,
        id: 2,
        timestamp: sample.timestamp - 1,
        transmitted: false,
        is_duplicate: true,
        drop_reason: 'duplicate hash',
      },
    ];
    const view = keep(mount(PacketTable));
    await view.find('[aria-label="Show 1 duplicate"]').trigger('click');
    await german();
    expect(view.findAll('.packet-row')).toHaveLength(2);
    expect(view.text()).toContain('Weitergeleitet – 1 Duplikat verworfen');
    expect(view.find('[aria-label="1 Duplikat ausblenden"]').exists()).toBe(true);
    usePacketStore().recentPackets.push({
      ...sample,
      id: 3,
      timestamp: sample.timestamp - 2,
      transmitted: false,
      is_duplicate: true,
      drop_reason: 'duplicate hash',
    });
    await nextTick();
    expect(view.text()).toContain('Weitergeleitet – 2 Duplikate verworfen');
    expect(view.find('[aria-label="2 Duplikate ausblenden"]').exists()).toBe(true);
  });

  it('updates an open decoder and keeps binary toggle, raw bytes and protocol values', async () => {
    const view = modal();
    await view.get('[title="Show binary values"]').trigger('click');
    await german();
    expect(view.get('h2').text()).toBe('Paketdetails');
    expect(view.text()).toContain('Grundinformationen');
    expect(view.text()).toContain('Enthält Routingtyp, Nutzdatentyp und Nutzdatenversion');
    expect(view.text()).toContain('Anwendungsdaten');
    expect(view.find('[title="Binärwerte ausblenden"]').exists()).toBe(true);
    expect(view.text()).toContain('Plain Text Message');
    expect(view.text()).toContain('TXT_MSG');
    expect(view.text()).toContain('DE AD BE EF');
    expect(view.text()).toContain('000001');
    expect(view.text()).toContain('local');
    expect(view.text()).toContain('link');
    expect(sample.raw_packet).toBe('0901AADEADBEEF');
    const lookups = vi
      .mocked(ApiService.get)
      .mock.calls.filter(([endpoint]) => endpoint === '/adverts_by_contact_type');
    expect(lookups.map(([, params]) => params?.contact_type)).toEqual([
      'Unknown',
      'Chat Node',
      'Repeater',
      'Room Server',
      'Hybrid Node',
    ]);
  });

  it.each(['None', 'Keine'])('compares raw duplicate reasons before translating fallbacks: %s', async (reason) => {
    const view = modal({ linkedDuplicatePackets: [{ ...sample, id: 2, transmitted: false, drop_reason: reason, rx_radio_id: 'Unknown', timestamp: sample.timestamp - 1 }] });
    const englishRow = view.findAll('span').find((span) => span.text() === 'Drop Reason');
    expect(englishRow, 'distinct raw reasons must be shown in English').toBeDefined();
    expect(englishRow?.element.parentElement?.textContent).toContain(reason);
    await german();
    expect(view.text()).toContain('Verknüpfte Duplikate (1)');
    const germanRow = view.findAll('span').find((span) => span.text() === 'Verwerfungsgrund');
    expect(germanRow, 'distinct raw reasons must remain visible in German').toBeDefined();
    expect(germanRow?.element.parentElement?.textContent).toContain(reason);
    expect(view.text()).toContain('Unknown');
  });

  it('keeps modal navigation and close controls usable after changing language', async () => {
    const view = modal({
      packets: [sample, { ...sample, id: 2 }],
      currentIndex: 0,
      canGoNext: true,
    });
    await german();
    const previous = view.get('[title="Vorheriges Paket (↑)"]');
    expect(previous.attributes('disabled')).toBeDefined();
    expect(previous.attributes('aria-label')).toBe('Vorheriges Paket (↑)');
    await view.get('[title="Nächstes Paket (↓)"]').trigger('click');
    expect(view.emitted('next')).toHaveLength(1);
    await view.find('[aria-label="Paketdetails schließen"]').trigger('click');
    expect(view.emitted('close')).toHaveLength(1);
  });
});
