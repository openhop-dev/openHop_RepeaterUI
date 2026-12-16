import axios from 'axios';
import { afterEach, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import PasswordHashingModal from '@/components/modals/PasswordHashingModal.vue';
import { apiClient } from '@/utils/api';

const originalAdapter = apiClient.defaults.adapter;
afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
});

it('uses the real API base exactly once for preflight and enable requests', async () => {
  const requests: { url: string; method?: string; body: unknown }[] = [];
  const data = {
    enabled: false,
    can_enable: true,
    credentials: [],
    errors: [],
    warnings: [],
    checks: [
      'configuration',
      'current_credentials',
      'passwords_and_core',
      'live_authentication',
      'writable_storage',
    ].map((code) => ({ code, passed: true })),
  };
  // Keep Axios URL composition, serialization and interceptors; replace only I/O.
  apiClient.defaults.adapter = async (config) => {
    requests.push({ url: axios.getUri(config), method: config.method, body: config.data });
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { success: config.method === 'get', data },
    };
  };
  const wrapper = mount(PasswordHashingModal, { global: { stubs: { Teleport: true } } });
  try {
    await flushPromises();
    await wrapper.get('input').setValue(true);
    await wrapper.get('[data-test="enable"]').trigger('click');
    await flushPromises();
    expect(requests.map((request) => [request.method, request.url])).toEqual([
      ['get', '/api/password_storage'],
      ['post', '/api/password_storage'],
    ]);
    expect(JSON.parse(String(requests[1]?.body))).toEqual({ acknowledge_backups: true });
    expect(wrapper.emitted('enabled')).toBeUndefined();
  } finally {
    wrapper.unmount();
  }
});
