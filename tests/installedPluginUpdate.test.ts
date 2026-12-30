import { flushPromises, mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import Plugins from '@/views/Plugins.vue';
import ApiService from '@/utils/api';

vi.mock('@/utils/api', () => ({
  default: {
    listPlugins: vi.fn(),
    listPluginCatalogue: vi.fn(),
    openPluginProgressStream: vi.fn(() => ({ close: vi.fn() })),
    updatePlugin: vi.fn(),
  },
}));

it('updates only the outdated installed plugin and refreshes both lists', async () => {
  const current = {
    id: 'current',
    version: '3.0.0',
    latestVersion: '2.0.0',
    updateAvailable: false,
  };
  const plugin = { id: 'example', version: '1.0.0', enabled: true };
  vi.mocked(ApiService.listPlugins)
    .mockResolvedValueOnce({ success: true, plugins: [current, plugin] })
    .mockResolvedValue({ success: true, plugins: [current, { ...plugin, version: '2.0.0' }] });
  const entry = {
    id: plugin.id,
    name: 'Example',
    repository: 'example/plugin',
    latestVersion: '2.0.0',
  };
  vi.mocked(ApiService.listPluginCatalogue)
    .mockResolvedValueOnce({ success: true, plugins: [{ ...entry, updateAvailable: true }] })
    .mockResolvedValue({ success: true, plugins: [{ ...entry, updateAvailable: false }] });
  vi.mocked(ApiService.updatePlugin).mockResolvedValue({ success: true });
  const wrapper = mount(Plugins, { global: { stubs: { teleport: true } } });
  try {
    await flushPromises();
    const updates = () => wrapper.findAll('tbody button').filter((btn) => btn.text() === 'Update');
    expect(updates()).toHaveLength(1);
    await updates()[0]!.trigger('click');
    await flushPromises();
    expect(ApiService.updatePlugin).toHaveBeenCalledExactlyOnceWith(plugin.id);
    expect(ApiService.listPlugins).toHaveBeenCalledTimes(2);
    expect(ApiService.listPluginCatalogue).toHaveBeenLastCalledWith(true);
    expect(updates()).toHaveLength(0);
  } finally {
    wrapper.unmount();
  }
});
