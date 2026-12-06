import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { setLocale } from '@/i18n';
import ApiService from '@/utils/api';
import { useNeighborStore, type Advert } from '@/stores/neighbors';
import { useDataService } from '@/stores/dataService';
import Neighbors from '@/views/Neighbors.vue';
import NeighborTable from '@/components/neighbors/NeighborTable.vue';
import NeighborDetailsModal from '@/components/modals/NeighborDetailsModal.vue';
import NeighborScopesModal from '@/components/modals/NeighborScopesModal.vue';
import DeleteNeighborModal from '@/components/modals/DeleteNeighborModal.vue';
import MeshCoreQrModal from '@/components/modals/MeshCoreQrModal.vue';
import NeighborMenu from '@/components/ui/NeighborMenu.vue';

const now = Math.floor(Date.now() / 1000);
const neighbor: Advert = {
  id: 101,
  timestamp: now,
  pubkey: 'ab'.repeat(32),
  node_name: 'Unknown',
  is_repeater: true,
  route_type: 2,
  contact_type: 'Repeater',
  latitude: null,
  longitude: null,
  first_seen: now - 86400,
  last_seen: now - 300,
  rssi: -92,
  snr: 6,
  advert_count: 42,
  is_new_neighbor: false,
  zero_hop: true,
};
const wrappers: VueWrapper[] = [];
function keep<T extends VueWrapper>(view: T): T {
  wrappers.push(view);
  return view;
}
const globals = { stubs: { Teleport: true, NetworkMap: true } };
async function german() {
  setLocale('de');
  await nextTick();
}
function byText(view: VueWrapper, text: string) {
  return view.findAll('button').find((b) => b.text() === text)!;
}
beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  useNeighborStore().advertsByType = { '2': [{ ...neighbor }] };
  vi.spyOn(useDataService(), 'ensure').mockResolvedValue(undefined);
  vi.spyOn(useNeighborStore(), 'fetchAll').mockResolvedValue(undefined);
  vi.spyOn(ApiService, 'get').mockResolvedValue({ success: true, data: [] });
});
afterEach(() => {
  wrappers.splice(0).forEach((v) => v.unmount());
  document.body.style.overflow = '';
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Neighbors localization', () => {
  it('keeps stored numeric time filters and raw search text when switching languages', async () => {
    const view = keep(mount(Neighbors, { global: globals }));
    await view.findAll('select')[0].setValue('168');
    await view
      .findAll('button')
      .find((b) => b.text().startsWith('Filters'))!
      .trigger('click');
    await view.get('input[placeholder="Node name or pubkey..."]').setValue('Unknown');
    await german();
    expect(view.text()).toContain('Repeater entdecken');
    expect((view.findAll('select')[0].element as HTMLSelectElement).value).toBe('168');
    expect(
      view.get('input[placeholder="Knotenname oder öffentlicher Schlüssel..."]').element,
    ).toHaveProperty('value', 'Unknown');
    expect(vi.mocked(useNeighborStore().fetchAll)).toHaveBeenLastCalledWith(168);
    const calls = vi.mocked(useNeighborStore().fetchAll).mock.calls.length;
    setLocale('en');
    await nextTick();
    expect(vi.mocked(useNeighborStore().fetchAll).mock.calls).toHaveLength(calls);
  });

  it('translates table labels and stale scope tooltips while retaining literal node/scope names', async () => {
    const view = keep(
      mount(NeighborTable, {
        props: {
          contactType: 'Room Server',
          contactTypeKey: '3',
          adverts: [neighbor],
          originalCount: 1,
          color: 'blue',
          showScopes: true,
          scopes: {
            [neighbor.pubkey]: {
              scopes: 'Green,Keine',
              status: 'timeout',
              queried_at: now,
              responded_at: now - 60,
            },
          },
        },
        global: globals,
      }),
    );
    await german();
    expect(view.text()).toContain('Raumserver');
    expect(view.text()).toContain('Knotenname');
    expect(view.text()).toContain('Unknown');
    expect(view.text()).toContain('vor 5 Min.');
    const scope = view
      .findAll('[title]')
      .find((e) => e.attributes('title')?.includes('Green, Keine.'))!;
    expect(scope.attributes('title')).toContain('letzte Abfrage: keine Antwort');
    expect(view.text()).toContain('Green, Keine');
    await view.get('[title="MeshCore-Kontakt-QR anzeigen"]').trigger('click');
    expect(view.emitted('show-qr')?.[0][0]).toMatchObject({
      pubkey: neighbor.pubkey,
      contact_type: 'Repeater',
    });
  });

  it('preserves an unknown contact category that matches an object property', async () => {
    const view = keep(
      mount(NeighborTable, {
        props: {
          contactType: 'constructor',
          contactTypeKey: '9',
          adverts: [neighbor],
          originalCount: 1,
          color: 'blue',
        },
        global: globals,
      }),
    );
    await german();
    expect(view.get('h3').text()).toBe('constructor');
  });

  it('keeps scoped names and add/query payloads exact across a language switch', async () => {
    const view = keep(
      mount(NeighborScopesModal, {
        props: {
          show: true,
          neighbor,
          servedScopes: ['Green'],
          record: {
            scopes: 'Green,Keine',
            status: 'responded',
            queried_at: now,
            responded_at: now,
          },
        },
        global: globals,
      }),
    );
    await german();
    expect(view.text()).toContain('Regionsbereiche');
    expect(view.text()).toContain('Green');
    expect(view.text()).toContain('Keine');
    await view.get('[aria-label="Keine zu diesem Repeater hinzufügen"]').trigger('click');
    expect(view.emitted('add-scope')?.[0]).toEqual(['Keine']);
    await byText(view, 'Erneut abfragen').trigger('click');
    expect(view.emitted('query')?.[0][0]).toMatchObject({ pubkey: neighbor.pubkey });
  });

  it('reacts to unknown and failed scope states while keeping backend diagnostics raw', async () => {
    const view = keep(
      mount(NeighborScopesModal, {
        props: { show: true, neighbor, error: 'neighbors.scopeFailed' },
        global: globals,
      }),
    );
    await german();
    expect(view.text()).toContain(
      'Dieser Repeater wurde noch nicht nach seinen Bereichen gefragt.',
    );
    expect(view.text()).toContain('neighbors.scopeFailed');
    await view.setProps({
      record: { scopes: '', status: 'timeout', queried_at: now, responded_at: null },
    });
    expect(view.text()).toContain('keine Antwort');
    expect(view.text()).not.toContain('Unscoped traffic only');
  });

  it('updates a visible scope timeout without issuing another query', async () => {
    vi.spyOn(ApiService, 'queryNeighborScopes').mockResolvedValue({
      success: true,
      data: {
        pubkey: neighbor.pubkey,
        scopes: '',
        status: 'timeout',
        queried_at: now,
        responded_at: null,
      },
    } as never);
    const view = keep(mount(Neighbors, { global: globals }));
    view.findComponent(NeighborTable).vm.$emit('query-scopes', neighbor);
    await flushPromises();
    expect(view.text()).toContain('No reply. The repeater must be in direct radio range');
    await german();
    expect(view.text()).toContain(
      'Keine Antwort. Der Repeater muss in direkter Funkreichweite sein',
    );
    expect(ApiService.queryNeighborScopes).toHaveBeenCalledTimes(1);
    expect(ApiService.queryNeighborScopes).toHaveBeenCalledWith(neighbor.pubkey);
  });

  it('translates details and delete controls without changing the neighbor identity', async () => {
    const details = keep(
      mount(NeighborDetailsModal, { props: { neighbor, isOpen: true }, global: globals }),
    );
    const deletion = keep(
      mount(DeleteNeighborModal, {
        props: { neighbor: { ...neighbor, contact_type: 'Room Server' }, show: true },
        global: globals,
      }),
    );
    await german();
    expect(details.text()).toContain('Grundinformationen');
    expect(details.text()).toContain('Kontakttyp');
    expect(details.text()).toContain('Unknown');
    expect(details.get('[aria-label="Nachbardetails schließen"]').attributes('type')).toBe(
      'button',
    );
    expect(deletion.text()).toContain('Nachbarn löschen');
    expect(deletion.text()).toContain('Raumserver');
    await byText(deletion, 'Löschen').trigger('click');
    expect(deletion.emitted('delete')?.[0]).toEqual([101]);
    expect(neighbor.pubkey).toBe('ab'.repeat(32));
  });

  it('keeps an open menu reactive and emits the original neighbor', async () => {
    const view = keep(
      mount(NeighborMenu, { props: { neighbor, canQueryScopes: true }, global: globals }),
    );
    await view.get('button').trigger('click');
    await german();
    expect(view.text()).toContain('Details anzeigen');
    await byText(view, 'Bereiche abfragen').trigger('click');
    expect(view.emitted('query-scopes')?.[0][0]).toMatchObject({ pubkey: neighbor.pubkey });
  });

  it('translates a visible QR fallback without replacing a custom title', async () => {
    const view = keep(
      mount(MeshCoreQrModal, {
        props: { isOpen: true, title: 'My contact', value: '' },
        global: globals,
      }),
    );
    await flushPromises();
    await german();
    expect(view.text()).toContain('My contact');
    expect(view.text()).toContain('Für diese Identität ist kein QR-Inhalt verfügbar.');
    await view.get('[aria-label="QR-Dialog schließen"]').trigger('click');
    expect(view.emitted('close')).toHaveLength(1);
  });
});
