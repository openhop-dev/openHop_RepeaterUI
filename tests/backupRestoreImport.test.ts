import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import BackupRestore from '@/components/configuration/BackupRestore.vue';
import ApiService from '@/utils/api';
import { generatedApiClient } from '@/services/api/generatedClient';
import { i18n } from '@/i18n';

vi.mock('@/services/api/generatedClient', () => ({
  generatedApiClient: { configImport: { configImportCreate: vi.fn() } },
}));
vi.mock('@/utils/auth', () => ({
  getToken: () => undefined,
  isTokenExpired: () => false,
  shouldRefreshToken: () => false,
  setToken: vi.fn(),
  getClientId: () => 'synthetic-import-test',
}));

// Source-grounded fixture: api_endpoints.py:9330–9351, not a captured HTTP response.
const flatResult = {
  success: true,
  message: 'Imported 1 config section(s)',
  sections_updated: ['mcp'],
  saved: true,
  restart_required: true,
};
const importedConfig = { mcp: { enabled: true, permissions: { monitoring: true } } };

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(generatedApiClient.configImport.configImportCreate).mockResolvedValue(
    Object.assign(new Response(), { data: flatResult, error: undefined }),
  );
});
afterEach(() => vi.restoreAllMocks());

describe('flat config-import boundary', () => {
  it.each(['en', 'de'] as const)(
    'keeps the %s restart notice applicable to non-radio imports',
    (locale) => {
      const message = i18n.global.t(
        'settings.BackupRestore.importedRestart',
        { message: flatResult.message },
        { locale },
      );
      expect(message).toContain(flatResult.message);
      expect(message).not.toMatch(/radio|Funkänderungen/i);
    },
  );

  it('preserves the generated flat result through ApiService', async () => {
    const result = await ApiService.importConfig(importedConfig);
    expect(result).toEqual(flatResult);
    expect(result.restart_required).toBe(true);
  });

  it('shows the restart-required notice after importing MCP through the mounted view', async () => {
    vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function (this: FileReader) {
      Object.defineProperty(this, 'result', { value: JSON.stringify(importedConfig) });
      this.dispatchEvent(new ProgressEvent('load'));
    });
    const wrapper = mount(BackupRestore);
    try {
      const input = wrapper.get('input[type="file"]');
      Object.defineProperty(input.element, 'files', {
        value: [
          new File([JSON.stringify(importedConfig)], 'mcp-settings.json', {
            type: 'application/json',
          }),
        ],
      });
      await input.trigger('change');
      await wrapper
        .findAll('button')
        .find((button) => button.text() === 'Review & Import')!
        .trigger('click');
      await wrapper
        .findAll('button')
        .find((button) => /import/i.test(button.text()) && !button.text().includes('Review'))!
        .trigger('click');
      await flushPromises();
      expect(generatedApiClient.configImport.configImportCreate).toHaveBeenCalledWith(
        { config: importedConfig },
        {},
      );
      expect(wrapper.text()).toContain(flatResult.message);
      expect(wrapper.text()).toMatch(/service restart is required/i);
      expect(wrapper.text()).not.toContain('for radio changes');
    } finally {
      wrapper.unmount();
    }
  });
});
