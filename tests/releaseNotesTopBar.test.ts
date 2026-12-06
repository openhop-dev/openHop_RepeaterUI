import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import TopBar from '@/components/nav/TopBar.vue';
import { useAppRuntimeStore } from '@/stores/appRuntime';
import { useDataService } from '@/stores/dataService';
import { useSystemStore } from '@/stores/system';
import ApiService from '@/utils/api';

let wrapper: ReturnType<typeof mount>;
afterEach(() => {
  wrapper?.unmount();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});
describe('release notes header integration', () => {
  it('starts only after authenticated bootstrap, ignores repeated stats, and exposes manual reopening', async () => {
    const payload = { success: true, installed: '1.1.5', applicable: false, release: null };
    const get = vi.spyOn(ApiService, 'get').mockResolvedValue(payload);
    vi.spyOn(ApiService, 'post').mockRejectedValue(undefined);
    vi.spyOn(ApiService, 'listPluginCatalogue').mockResolvedValue({ success: true, plugins: [] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const pinia = createPinia();
    const runtime = useAppRuntimeStore(pinia);
    const data = useDataService(pinia);
    const system = useSystemStore(pinia);
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: { template: '<div />' } }],
    });
    await router.push('/');
    await router.isReady();
    wrapper = mount(TopBar, {
      attachTo: document.body,
      global: {
        plugins: [pinia, router],
        stubs: { UpdateModal: true, RestartModal: true, ChangePasswordModal: true },
      },
    });
    await flushPromises();
    expect(get).not.toHaveBeenCalledWith('/update/release_notes');
    runtime.markAuthenticated();
    system.$patch({ stats: { version: '1.1.5' } as never });
    data.isBootstrapping = true;
    await flushPromises();
    expect(get).not.toHaveBeenCalledWith('/update/release_notes');
    Object.keys(data.loadProgress).forEach((key) => {
      if (key !== 'radioConfig') data.loadProgress[key as keyof typeof data.loadProgress] = 'done';
    });
    data.isBootstrapping = false;
    await flushPromises();
    expect(get.mock.calls.filter((call) => call[0] === '/update/release_notes')).toHaveLength(1);
    system.$patch({ stats: { version: '1.1.5', uptime: 60 } as never });
    await flushPromises();
    expect(get.mock.calls.filter((call) => call[0] === '/update/release_notes')).toHaveLength(1);
    await wrapper.get('[title="User menu"]').trigger('click');
    const reopen = [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      button.textContent?.includes('What’s new'),
    );
    expect(reopen).toBeDefined();
    reopen!.focus();
    reopen!.click();
    await flushPromises();
    // A missing endpoint still leaves an accessible dismissible manual dialog.
    await vi.waitFor(() =>
      expect(document.querySelector('[aria-labelledby="release-notes-title"]')).not.toBeNull(),
    );
    document.querySelector<HTMLButtonElement>('[data-test="dismiss-release-notes"]')!.click();
    await flushPromises();
    expect(document.activeElement).toBe(wrapper.get('[title="User menu"]').element);
  });
});
