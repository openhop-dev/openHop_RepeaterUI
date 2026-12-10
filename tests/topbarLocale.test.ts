import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import TopBar from '@/components/nav/TopBar.vue';
import ApiService from '@/utils/api';
import { setLocale } from '@/i18n';

afterEach(() => vi.restoreAllMocks());

describe('header localization', () => {
  it('translates an already-visible frontend update error after changing language', async () => {
    vi.spyOn(ApiService, 'post').mockRejectedValue(undefined);
    vi.spyOn(ApiService, 'listPluginCatalogue').mockResolvedValue({ success: true, plugins: [] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: { template: '<div />' } }],
    });
    await router.push('/');
    await router.isReady();
    const wrapper = mount(TopBar, {
      attachTo: document.body,
      global: {
        plugins: [createPinia(), router],
        stubs: { UpdateModal: true, RestartModal: true, ChangePasswordModal: true },
      },
    });
    try {
      await flushPromises();
      await wrapper.find('button.topbar-icon-btn.relative').trigger('click');
      expect(document.body.textContent).toContain('Failed to check for updates');
      setLocale('de');
      await nextTick();
      expect(document.body.textContent).toContain('Updates konnten nicht geprüft werden');
    } finally {
      wrapper.unmount();
    }
  });
});
