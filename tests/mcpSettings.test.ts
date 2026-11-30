import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import MCPSettings from '@/components/configuration/MCPSettings.vue';
import ApiService from '@/utils/api';

vi.mock('@/utils/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('@/components/modals/RestartModal.vue', () => ({
  default: { name: 'RestartModal', props: ['modelValue', 'message'], template: '<div />' },
}));

// Design fixtures for the parent-frozen NEW contract, not captured live responses.
const settings = (overrides = {}) => ({
  enabled: false,
  host: '0.0.0.0',
  port: 8001,
  path: '/mcp',
  public_url: '',
  auth: { mode: 'token' },
  permissions: { monitoring: true },
  ...overrides,
});
const runtime = (overrides = {}) => ({
  state: 'disabled',
  reason: 'MCP is disabled.',
  effective_endpoint: null,
  auth_mode: null,
  restart_required: false,
  ...overrides,
});
const ok = (data: unknown) => ({ success: true, data });
let current = { settings: settings(), runtime: runtime() };
const wrappers: VueWrapper[] = [];
const hosts: HTMLElement[] = [];

async function panel() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: MCPSettings },
      { path: '/elsewhere', component: { template: '<div>Another page</div>' } },
    ],
  });
  await router.push('/');
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const wrapper = mount(
    { template: '<router-view />' },
    { attachTo: host, global: { plugins: [router] } },
  );
  wrappers.push(wrapper);
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  vi.clearAllMocks();
  current = { settings: settings(), runtime: runtime() };
  vi.mocked(ApiService.get).mockImplementation(async (path) =>
    ok(path === '/mcp/settings' ? current : { tokens: [] }),
  );
});
afterEach(() => {
  wrappers.splice(0).forEach((w) => w.unmount());
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const tokenInfo = {
  id: 'agent-1',
  name: 'Desk agent',
  scope: 'openhop:read',
  created_at: 1795700000.125,
  expires_at: 1827236000.75,
  last_used_at: null,
};
function running() {
  current = {
    settings: settings({ enabled: true, public_url: 'http://repeater.lan:8001/mcp' }),
    runtime: runtime({
      state: 'running',
      effective_endpoint: 'http://effective.lan:8001/mcp',
      auth_mode: 'token',
    }),
  };
}

describe('MCP settings (new API design fixtures)', () => {
  it('leaves YAML opt-in out of the WebUI settings editor and save payload', async () => {
    running();
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({ ...current, saved: true, restart_required: true }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect(w.find('[data-testid="mcp-enabled"]').exists()).toBe(false);
    expect(w.text()).toContain('config.yaml');
    await w.get('[data-testid="mcp-port"]').setValue(9001);
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledWith('/mcp/settings', { port: 9001 });
  });

  it('focuses safe revoke action, contains keyboard focus, and returns focus on Escape or cancel', async () => {
    vi.mocked(ApiService.get).mockImplementation(async (path) =>
      ok(path === '/mcp/settings' ? current : { tokens: [tokenInfo] }),
    );
    const w = await panel();
    const trigger = w.get('[data-testid="mcp-token-agent-1"] button');
    (trigger.element as HTMLButtonElement).focus();
    await trigger.trigger('click');
    await flushPromises();
    const cancel = document.querySelector<HTMLButtonElement>('[data-testid="mcp-cancel-revoke"]')!;
    const confirm = document.querySelector<HTMLButtonElement>(
      '[data-testid="mcp-confirm-revoke"]',
    )!;
    expect(document.activeElement).toBe(cancel);
    cancel.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(confirm);
    confirm.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(cancel);
    (w.get('[data-testid="mcp-refresh"]').element as HTMLButtonElement).focus();
    expect(document.activeElement).toBe(cancel);
    cancel.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await flushPromises();
    expect(document.querySelector('[aria-labelledby="mcp-revoke-title"]')).toBeNull();
    expect(document.activeElement).toBe(trigger.element);
    await trigger.trigger('click');
    await flushPromises();
    document.querySelector<HTMLButtonElement>('[data-testid="mcp-cancel-revoke"]')!.click();
    await flushPromises();
    expect(document.activeElement).toBe(trigger.element);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('keeps the selected one-time token inside a keyboard-contained modal', async () => {
    running();
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({ token: 'synthetic-focused-secret', token_info: tokenInfo }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    await w.get('[data-testid="mcp-create"]').trigger('click');
    await flushPromises();
    const input = document.querySelector<HTMLInputElement>('[data-testid="mcp-raw-token"]')!;
    const close = document.querySelector<HTMLButtonElement>('[data-testid="mcp-dismiss-token"]')!;
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(close);
    close.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(input);
    (w.get('[data-testid="mcp-refresh"]').element as HTMLButtonElement).focus();
    expect(document.activeElement).toBe(input);
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await flushPromises();
    expect(document.querySelector('[data-testid="mcp-raw-token"]')).toBeNull();
  });

  it('does not offer tokens or onboarding when monitoring permission is disabled', async () => {
    running();
    current.settings = { ...current.settings, permissions: { monitoring: false } };
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
    expect(w.text()).toContain('monitoring permission');
    expect(w.find('textarea').exists()).toBe(false);
  });

  it('accepts the API-supported 128-character agent name without truncating the request', async () => {
    running();
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({ token: 'synthetic-long-name-secret', token_info: tokenInfo }),
    );
    const w = await panel();
    const name = 'a'.repeat(128);
    const input = w.get('[data-testid="mcp-token-name"]');
    expect(input.attributes('maxlength')).toBe('128');
    await input.setValue(name);
    await w.get('[data-testid="mcp-create"]').trigger('click');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledWith('/mcp/create_token', { name, expires_days: 365 });
  });

  it('names exactly the five read-only tools and permits bounded future monitoring', async () => {
    running();
    const w = await panel();
    const prompt = (w.get('textarea').element as HTMLTextAreaElement).value;
    for (const tool of [
      'get_repeater_status',
      'get_sensor_readings',
      'get_neighbor_links',
      'query_packets',
      'get_traffic_summary',
    ]) {
      expect(prompt).toContain(tool);
    }
    expect(prompt).toContain('Do not install background polling during setup');
    expect(prompt).toContain('Normal bounded future monitoring is allowed');
    expect(prompt).not.toContain('no polling and');
  });

  it('characterizes guarded page leave with cancel and successful save', async () => {
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({ ...current, saved: true, restart_required: true }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-port"]').setValue(9003);
    const first = w.vm.$router.push('/elsewhere');
    await flushPromises();
    expect(w.findComponent({ name: 'UnsavedChangesModal' }).props('show')).toBe(true);
    await w.findComponent({ name: 'UnsavedChangesModal' }).vm.$emit('cancel');
    await first;
    expect(w.vm.$route.path).toBe('/');
    const second = w.vm.$router.push('/elsewhere');
    await flushPromises();
    await w.findComponent({ name: 'UnsavedChangesModal' }).vm.$emit('save');
    await second;
    expect(w.vm.$route.path).toBe('/elsewhere');
    expect(ApiService.post).toHaveBeenCalledWith(
      '/mcp/settings',
      expect.objectContaining({ port: 9003 }),
    );
  });

  it('does not render refresh guidance for a healthy runtime with an empty reason', async () => {
    running();
    current.runtime = { ...current.runtime, reason: '' };
    const w = await panel();
    expect(w.get('[data-testid="mcp-runtime"]').text()).not.toContain('Refresh status to check');
  });

  it('distinguishes token loading and a failed settings envelope from empty data', async () => {
    let resolve!: (value: ReturnType<typeof ok>) => void;
    const failure = { success: false, error: 'Settings unavailable', error_code: 'unavailable' };
    vi.mocked(ApiService.get).mockImplementation(async (path) =>
      path === '/mcp/settings'
        ? failure
        : new Promise((done) => {
            resolve = done;
          }),
    );
    const w = await panel();
    expect(w.text()).toContain('Settings unavailable');
    expect(w.text()).toContain('Loading agent tokens');
    expect(w.text()).not.toContain('No agent tokens.');
    expect(w.get('[data-testid="mcp-refresh-tokens"]').attributes('disabled')).toBeDefined();
    resolve(ok({ tokens: [] }));
    await flushPromises();
    expect(w.text()).toContain('No agent tokens.');
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
  });

  it.each([0, 366, 1.5])('does not submit an invalid token lifetime of %s days', async (days) => {
    running();
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    await w.get('[data-testid="mcp-token-days"]').setValue(days);
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    await w.get('[data-testid="mcp-create"]').trigger('click');
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('removes an already-displayed raw token when unmounted', async () => {
    running();
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({ token: 'synthetic-unmount-secret', token_info: tokenInfo }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    await w.get('[data-testid="mcp-create"]').trigger('click');
    await flushPromises();
    expect(document.querySelector<HTMLInputElement>('[data-testid="mcp-raw-token"]')?.value).toBe(
      'synthetic-unmount-secret',
    );
    w.unmount();
    expect(document.querySelector('[data-testid="mcp-raw-token"]')).toBeNull();
  });

  it('offers an explicit IPv6-safe LAN URL using the draft port and path', async () => {
    vi.stubGlobal('location', { hostname: '[fd00::25]' });
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-port"]').setValue(9010);
    await w.get('[data-testid="mcp-path"]').setValue('/agent');
    await w.get('[data-testid="mcp-suggest-url"]').trigger('click');
    expect((w.get('[data-testid="mcp-url"]').element as HTMLInputElement).value).toBe(
      'http://[fd00::25]:9010/agent',
    );
  });

  it('keeps all settings controls and leave-modal actions disabled during save', async () => {
    let resolve!: (value: ReturnType<typeof ok>) => void;
    vi.mocked(ApiService.post).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await w.get('[data-testid="mcp-save"]').trigger('click');
    expect(ApiService.post).toHaveBeenCalledTimes(1);
    expect(w.get('fieldset').attributes('disabled')).toBeDefined();
    expect(w.findComponent({ name: 'UnsavedChangesModal' }).props('isSaving')).toBe(true);
    resolve(ok({ ...current, saved: true, restart_required: true }));
    await flushPromises();
  });

  it('offers manual prompt copying without a false copied label if both clipboard methods fail', async () => {
    running();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn().mockReturnValue(false),
    });
    const w = await panel();
    await w.get('[data-testid="mcp-copy-prompt"]').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Copy was blocked');
    expect(w.get('[data-testid="mcp-copy-prompt"]').text()).not.toContain('Copied!');
    expect((w.get('textarea').element as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it('disables onboarding when a running token server requires restart', async () => {
    running();
    current.runtime = runtime({
      state: 'running',
      effective_endpoint: 'http://old.lan:8001/mcp',
      auth_mode: 'token',
      restart_required: true,
    });
    const w = await panel();
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
  });
  it('creates once while in flight, shows the secret once, and copies a separate secret-free prompt', async () => {
    running();
    let resolve!: (value: ReturnType<typeof ok>) => void;
    vi.mocked(ApiService.post).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    const logging = vi.spyOn(console, 'log');
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    const button = w.get('[data-testid="mcp-create"]');
    await button.trigger('click');
    await button.trigger('click');
    expect(ApiService.post).toHaveBeenCalledTimes(1);
    expect(ApiService.post).toHaveBeenCalledWith('/mcp/create_token', {
      name: 'Desk agent',
      expires_days: 365,
    });
    expect(button.attributes('disabled')).toBeDefined();
    resolve(ok({ token: 'synthetic-one-time-credential', token_info: tokenInfo }));
    await flushPromises();
    const raw = document.querySelector<HTMLInputElement>('[data-testid="mcp-raw-token"]')!;
    expect(raw.value).toBe('synthetic-one-time-credential');
    expect(raw.readOnly).toBe(true);
    expect(storage).not.toHaveBeenCalled();
    expect(logging).not.toHaveBeenCalled();
    (document.querySelector('[data-testid="mcp-copy-token"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('synthetic-one-time-credential');
    (document.querySelector('[data-testid="mcp-dismiss-token"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(document.querySelector('[data-testid="mcp-raw-token"]')).toBeNull();
    await w.get('[data-testid="mcp-copy-prompt"]').trigger('click');
    await flushPromises();
    const calls = vi.mocked(navigator.clipboard.writeText).mock.calls;
    const prompt = calls[calls.length - 1][0];
    expect(prompt).toContain('http://effective.lan:8001/mcp');
    expect(prompt).not.toContain('http://repeater.lan:8001/mcp');
    expect(prompt).toContain('Streamable HTTP');
    expect(prompt).toContain('OPENHOP_MCP_TOKEN');
    expect(prompt).toContain('Authorization: Bearer');
    expect(prompt).toContain('get_repeater_status');
    expect(prompt).toContain('five');
    expect(prompt).not.toContain('synthetic-one-time-credential');
    expect(w.html()).not.toContain('synthetic-one-time-credential');
    w.unmount();
    expect(document.body.textContent).not.toContain('synthetic-one-time-credential');
  });

  it.each(['absent', 'present', 'failed'])(
    'checks idempotent revocation against fresh %s readback',
    async (readback) => {
      let reads = 0;
      vi.mocked(ApiService.get).mockImplementation(async (path) => {
        if (path === '/mcp/settings') return ok(current);
        if (++reads === 1) return ok({ tokens: [tokenInfo] });
        return readback === 'failed'
          ? { success: false, error: 'Storage unavailable' }
          : ok({ tokens: readback === 'absent' ? [] : [tokenInfo] });
      });
      vi.mocked(ApiService.post).mockResolvedValue(ok({ revoked: false }));
      const w = await panel();
      await w.get('[data-testid="mcp-token-agent-1"] button').trigger('click');
      (document.querySelector('[data-testid="mcp-confirm-revoke"]') as HTMLButtonElement).click();
      await flushPromises();
      expect(reads).toBe(2);
      if (readback === 'absent') {
        expect(w.text()).toContain('Token already revoked.');
        expect(w.find('[data-testid="mcp-token-agent-1"]').exists()).toBe(false);
      } else {
        expect(w.text()).toContain('could not be confirmed');
        expect(w.text()).not.toContain('Token already revoked.');
        expect(w.text()).not.toContain('Token revoked.');
      }
    },
  );

  it('lists fractional UTC timestamps while disabled and confirms revoke only after readback', async () => {
    let resolveList!: (value: ReturnType<typeof ok>) => void;
    let listReads = 0;
    vi.mocked(ApiService.get).mockImplementation(async (path) => {
      if (path === '/mcp/settings') return ok(current);
      if (++listReads === 1) return ok({ tokens: [tokenInfo] });
      return new Promise((done) => {
        resolveList = done;
      });
    });
    vi.mocked(ApiService.post).mockResolvedValue(ok({ revoked: true }));
    const w = await panel();
    const row = w.get('[data-testid="mcp-token-agent-1"]');
    expect(row.text()).toContain('Desk agent');
    expect(row.text()).toContain('Never used');
    expect(row.get('time').attributes('datetime')).toBe(
      new Date(tokenInfo.created_at * 1000).toISOString(),
    );
    await row.get('button').trigger('click');
    expect(ApiService.post).not.toHaveBeenCalled();
    (document.querySelector('[data-testid="mcp-cancel-revoke"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(ApiService.post).not.toHaveBeenCalled();
    await row.get('button').trigger('click');
    (document.querySelector('[data-testid="mcp-confirm-revoke"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledWith('/mcp/revoke_token', { id: 'agent-1' });
    expect(w.text()).not.toContain('Token revoked.');
    expect(
      (document.querySelector('[data-testid="mcp-confirm-revoke"]') as HTMLButtonElement).disabled,
    ).toBe(true);
    resolveList(ok({ tokens: [] }));
    await flushPromises();
    expect(w.text()).toContain('Token revoked.');
    expect(w.find('[data-testid="mcp-token-agent-1"]').exists()).toBe(false);
  });

  it('does not report revoke completed if readback still contains the token', async () => {
    vi.mocked(ApiService.get).mockImplementation(async (path) =>
      ok(path === '/mcp/settings' ? current : { tokens: [tokenInfo] }),
    );
    vi.mocked(ApiService.post).mockResolvedValue(ok({ revoked: true }));
    const w = await panel();
    await w.get('[data-testid="mcp-token-agent-1"] button').trigger('click');
    (document.querySelector('[data-testid="mcp-confirm-revoke"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(w.text()).not.toContain('Token revoked.');
    expect(w.text()).toContain('could not be confirmed');
    expect(w.find('[data-testid="mcp-token-agent-1"]').exists()).toBe(true);
  });

  it('shows a failed token-list envelope instead of a misleading empty list', async () => {
    vi.mocked(ApiService.get).mockImplementation(async (path) =>
      path === '/mcp/settings'
        ? ok(current)
        : { success: false, error: 'Token storage unavailable', error_code: 'storage_error' },
    );
    const w = await panel();
    expect(w.text()).toContain('Token storage unavailable');
    expect(w.text()).not.toContain('No agent tokens.');
  });

  it('never retries token creation after a network failure', async () => {
    running();
    vi.mocked(ApiService.post).mockRejectedValue(new Error('network'));
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    await w.get('[data-testid="mcp-create"]').trigger('click');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledTimes(1);
    expect(w.text()).toContain('may have been created');
    expect(document.querySelector('[data-testid="mcp-raw-token"]')).toBeNull();
  });

  it('blocks creation when desired and effective auth differ', async () => {
    running();
    current.settings = settings({ enabled: true, auth: { mode: 'oauth' } });
    const w = await panel();
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    expect(w.text()).toContain('token mode');
  });

  it('clears one-time results on unmount, including a late creation response', async () => {
    running();
    let resolve!: (value: ReturnType<typeof ok>) => void;
    vi.mocked(ApiService.post).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    await w.get('[data-testid="mcp-create"]').trigger('click');
    w.unmount();
    resolve(ok({ token: 'synthetic-late-secret', token_info: tokenInfo }));
    await flushPromises();
    expect(document.querySelector('[data-testid="mcp-raw-token"]')).toBeNull();
  });
  it('saves a partial edit without switching OAuth and separates saved from effective', async () => {
    current = {
      settings: settings({
        auth: { mode: 'oauth', issuer: 'https://identity.invalid' },
        public_url: 'https://existing.invalid/mcp',
        advanced: { keep: true },
      }),
      runtime: runtime(),
    };
    vi.mocked(ApiService.post).mockImplementation(async (_path, body) =>
      ok({
        settings: { ...current.settings, ...(body as object) },
        runtime: runtime({ restart_required: true }),
        saved: true,
        restart_required: true,
      }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect((w.get('[data-testid="mcp-auth"]').element as HTMLSelectElement).value).toBe('oauth');
    await w.get('[data-testid="mcp-port"]').setValue(9001);
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledWith('/mcp/settings', { port: 9001 });
    expect(w.text()).toContain('Saved');
    expect(w.text()).toContain('Restart required');
    expect(w.get('[data-testid="mcp-runtime"]').text()).toContain('disabled');
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
    await w.get('[data-testid="mcp-restart"]').trigger('click');
    expect(w.findComponent({ name: 'RestartModal' }).props('modelValue')).toBe(true);
    expect(w.findComponent({ name: 'RestartModal' }).props('message')).toContain('saved');
  });

  it('clears legacy transport flags only on an explicit switch to token mode', async () => {
    current.settings = settings({
      auth: { mode: 'oauth' },
      public_url: 'http://repeater.lan:8001/mcp',
    });
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({ ...current, saved: true, restart_required: true }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-auth"]').setValue('token');
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledWith('/mcp/settings', {
      auth: { mode: 'token' },
      allow_insecure_loopback: false,
      trusted_proxy_cidrs: [],
    });
  });

  it('retains a failed save draft and does not offer restart or report success', async () => {
    const failure = { success: false, error: 'Port unavailable', error_code: 'invalid_config' };
    vi.mocked(ApiService.post).mockResolvedValue(failure);
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-port"]').setValue(9002);
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Port unavailable');
    expect((w.get('[data-testid="mcp-port"]').element as HTMLInputElement).value).toBe('9002');
    expect(w.find('[data-testid="mcp-restart"]').exists()).toBe(false);
  });

  it('suggests a new LAN URL on edit but does not overwrite a draft on refresh', async () => {
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect((w.get('[data-testid="mcp-url"]').element as HTMLInputElement).value).toContain(
      ':8001/mcp',
    );
    await w.get('[data-testid="mcp-url"]').setValue('http://operator.lan:8001/mcp');
    await w.get('[data-testid="mcp-refresh"]').trigger('click');
    await flushPromises();
    expect((w.get('[data-testid="mcp-url"]').element as HTMLInputElement).value).toBe(
      'http://operator.lan:8001/mcp',
    );
    await w.get('[data-testid="mcp-discard"]').trigger('click');
    expect(w.find('[data-testid="mcp-save"]').exists()).toBe(false);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('loads disabled token defaults without writing or treating desired URL as running', async () => {
    const w = await panel();
    expect(ApiService.get).toHaveBeenCalledWith('/mcp/settings');
    expect(ApiService.get).toHaveBeenCalledWith('/mcp/tokens');
    expect(ApiService.post).not.toHaveBeenCalled();
    expect(w.text()).toContain('MCP');
    expect(w.get('[data-testid="mcp-runtime"]').text()).toContain('disabled');
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect((w.get('[data-testid="mcp-port"]').element as HTMLInputElement).value).toBe('8001');
    expect((w.get('[data-testid="mcp-auth"]').element as HTMLSelectElement).value).toBe('token');
  });
});
