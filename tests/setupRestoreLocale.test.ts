import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { setLocale } from '@/i18n';
import { useSetupStore } from '@/stores/setup';

vi.mock('@/utils/api', () => ({ ApiService: {
  getSerialPorts: vi.fn(async () => ({ success: true, data: [] })),
  importConfig: vi.fn(),
} }));
import { ApiService } from '@/utils/api';
import Setup from '@/views/Setup.vue';

let wrapper: VueWrapper | undefined;
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function selectBackup(raw: string) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const store = useSetupStore();
  vi.spyOn(store, 'fetchHardwareOptions').mockResolvedValue(undefined);
  vi.spyOn(store, 'fetchRadioPresets').mockResolvedValue(undefined);
  wrapper = mount(Setup, { global: { plugins: [pinia], stubs: {
    ThemeToggle: true, RestartModal: true, TxPowerNoticeModal: true,
  } } });
  await flushPromises();
  await wrapper.findAll('button').find(button => button.text().includes('Restore Backup'))!.trigger('click');
  const file = new File([raw], 'local-backup.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: vi.fn(async () => raw) });
  const input = wrapper.get('input[type="file"]');
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
  await input.trigger('change');
  await wrapper.findAll('button').find(button => button.text() === 'Restore Backup')!.trigger('click');
  await flushPromises();
  return { store, file };
}

describe('setup backup restore presentation errors', () => {
  it('keeps local invalid-JSON identity reactive without importing or clearing the selected file', async () => {
    const { store } = await selectBackup('{broken-json');
    const name = store.nodeName;
    expect(wrapper!.text()).toContain('Backup file is not valid JSON.');
    expect(wrapper!.text()).not.toContain('screens.Setup.backup_file_is_not_valid_json');
    expect(store.error).toBeNull();
    expect(ApiService.importConfig).not.toHaveBeenCalled();
    setLocale('de');
    await flushPromises();
    expect(wrapper!.text()).toContain('Sicherungsdatei enthält kein gültiges JSON.');
    expect(wrapper!.text()).toContain('local-backup.json');
    expect(store.nodeName).toBe(name);
    expect(ApiService.importConfig).not.toHaveBeenCalled();
  });

  it('keeps a raw backend error literal even when it equals a UI catalog key', async () => {
    const backendError = 'screens.Setup.backup_file_is_not_valid_json';
    vi.mocked(ApiService.importConfig).mockResolvedValue({ success: false, error: backendError });
    await selectBackup('{"config":{"repeater":{"name":"local-test"}}}');
    expect(wrapper!.text()).toContain(backendError);
    expect(ApiService.importConfig).toHaveBeenCalledTimes(1);
    setLocale('de');
    await flushPromises();
    expect(wrapper!.text()).toContain(backendError);
    expect(wrapper!.text()).not.toContain('Sicherungsdatei enthält kein gültiges JSON.');
    expect(ApiService.importConfig).toHaveBeenCalledTimes(1);
  });
});
