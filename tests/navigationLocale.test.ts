import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createRouter, createMemoryHistory } from 'vue-router';
import { nextTick } from 'vue';
import Sidebar from '@/components/nav/Sidebar.vue';
import { setLocale } from '@/i18n';

let wrapper: VueWrapper | undefined;

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.unstubAllGlobals();
});

describe('translated navigation', () => {
  it('searches German labels and keeps route identities when switching languages', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: ['/', '/neighbors', '/configuration'].map((path) => ({
        path,
        component: { template: '<div />' },
      })),
    });
    await router.push('/');
    await router.isReady();
    wrapper = mount(Sidebar, {
      global: {
        plugins: [createPinia(), router],
        stubs: { NoiseFloorSparkline: true, AdvertModal: true, MeshCoreQrModal: true },
      },
    });

    setLocale('de');
    await nextTick();
    const search = wrapper.find('input[type="text"]');
    expect(search.attributes('placeholder')).toBe('Menü durchsuchen...');
    await search.setValue('Nachbarn');
    const result = wrapper.findAll('button').find((button) => button.text() === 'Nachbarn');
    expect(result).toBeDefined();
    expect(wrapper.text()).not.toContain('Statistiken');
    await result!.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/neighbors');

    setLocale('en');
    await nextTick();
    expect(wrapper.text()).toContain('No menu items match "Nachbarn"');
    await search.setValue('neighbors');
    expect(wrapper.findAll('button').some((button) => button.text() === 'Neighbors')).toBe(true);
  });
});
