import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import MCPSettings from '@/components/configuration/MCPSettings.vue';
import ApiService from '@/utils/api';

vi.mock('@/utils/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

// Design fixtures for the parent-frozen NEW contract, not captured live responses.
const settings = (overrides = {}) => ({
  enabled: false,
  host: '0.0.0.0',
  port: 8001,
  path: '/mcp',
  public_url: '',
  allowed_origins: [],
  additional_lan_cidrs: [],
  permissions: { monitoring: true },
  limits: {
    max_concurrent_calls: 4,
    max_pending_calls: 4,
    request_timeout_seconds: 15,
    auth_request_timeout_seconds: 8,
    max_concurrent_auth_requests: 4,
    max_agent_tokens: 128,
    max_rows: 200,
    max_history_hours: 168,
    max_request_bytes: 65536,
    max_response_bytes: 65536,
  },
  ...overrides,
});
const runtime = (overrides = {}) => ({
  state: 'disabled',
  reason: 'MCP is disabled.',
  effective_endpoint: null,
  restart_required: false,
  ...overrides,
});
const ok = (data: unknown) => ({ success: true, data });
const keepsRejections = expect.objectContaining({ validateStatus: expect.any(Function) });
// Same key and payload shape as src/utils/auth.ts; the signature is never checked client-side.
const SESSION_KEY = 'pymc_jwt_token';
const sessionJwt = (expiresInSeconds = 3600) =>
  `header.${btoa(
    JSON.stringify({
      sub: 'admin',
      iat: 0,
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
      client_id: 'test',
    }),
  )}.signature`;
// What another tab's logout or login looks like from this one.
function storageEvent(newValue: string | null) {
  if (newValue === null) localStorage.removeItem(SESSION_KEY);
  else localStorage.setItem(SESSION_KEY, newValue);
  window.dispatchEvent(new StorageEvent('storage', { key: SESSION_KEY, newValue }));
}
// Answers like ApiService over Axios: a status the request's validateStatus accepts
// resolves with the body; any other status loses the body and rejects.
function respondWithStatus(status: number, body: unknown) {
  vi.mocked(ApiService.post).mockImplementation(async (_path, _data, config) => {
    const accepted = config?.validateStatus
      ? config.validateStatus(status)
      : status >= 200 && status < 300;
    if (!accepted) throw new Error(`Request failed with status code ${status}`);
    return body as never;
  });
}
const rawTokenField = () =>
  document.querySelector<HTMLInputElement>('[data-testid="mcp-raw-token"]');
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
  localStorage.setItem(SESSION_KEY, sessionJwt());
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
  vi.useRealTimers();
  localStorage.removeItem(SESSION_KEY);
});

const tokenInfo = {
  id: 'agent-1',
  name: 'Desk agent',
  access: 'read_only',
  scope: 'openhop:read',
  created_at: 1795700000.125,
  expires_at: 1827236000.75,
  last_used_at: null,
};
const writableTokenInfo = {
  ...tokenInfo,
  id: 'agent-2',
  name: 'Control agent',
  access: 'read_write',
  scope: 'openhop:read openhop:write',
  last_used_at: 1795700001.375,
};
function running() {
  current = {
    settings: settings({ enabled: true, public_url: 'http://repeater.lan:8001/mcp' }),
    runtime: runtime({
      state: 'running',
      effective_endpoint: 'http://effective.lan:8001/mcp',
    }),
  };
}

async function copiedSetupPrompt(wrapper: VueWrapper): Promise<string> {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  await wrapper.get('[data-testid="mcp-copy-prompt"]').trigger('click');
  await flushPromises();
  expect(writeText).toHaveBeenCalledTimes(1);
  const prompt = writeText.mock.calls[0][0];
  expect(prompt).toBe(wrapper.get<HTMLTextAreaElement>('textarea').element.value);
  return prompt;
}

describe('MCP settings (new API design fixtures)', () => {
  it('keeps only compact connection overrides behind Edit with server-resolved automatic URL', async () => {
    running();
    current.settings.public_url = '';
    const w = await panel();
    expect(w.get('[data-testid="mcp-runtime"]').text()).toContain(
      'Running URL: http://effective.lan:8001/mcp',
    );
    expect(w.get('[data-testid="mcp-connection-url"]').text()).toContain('Automatic');
    expect(w.get('[data-testid="mcp-connection-url"]').text()).toContain(
      'http://effective.lan:8001/mcp',
    );
    expect(w.get('[data-testid="mcp-bind-address"]').text()).toContain('0.0.0.0');
    expect(w.get('[data-testid="mcp-token-access"]').attributes('disabled')).toBeUndefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeUndefined();
    expect(w.find('[data-testid="mcp-host"]').exists()).toBe(false);
    expect(w.find('[data-testid="mcp-url"]').exists()).toBe(false);
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe('0.0.0.0');
    const url = w.get<HTMLInputElement>('[data-testid="mcp-url"]');
    expect(url.element.value).toBe('');
    expect(url.element.labels?.[0]?.textContent).toContain('Connection URL');
    await url.setValue('http://manual.lan:8001/mcp');
    await w.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
    await w.get('[data-testid="mcp-discard"]').trigger('click');
    expect(w.find('[data-testid="mcp-host"]').exists()).toBe(false);
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-url"]').element.value).toBe('');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe('0.0.0.0');
    for (const control of ['enabled', 'auth', 'port', 'path', 'permissions', 'limits', 'restart']) {
      expect(w.find(`[data-testid="mcp-${control}"]`).exists()).toBe(false);
    }
    expect(w.findComponent({ name: 'RestartModal' }).exists()).toBe(false);
    expect(w.text()).not.toContain('Server settings');
    expect(w.text()).not.toContain('Authentication');
    expect(w.text()).not.toContain('config.yaml');
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it.each(['read_only', 'read_write'])(
    'explains discovered radio management without adding controls for %s',
    async (access) => {
      running();
      const w = await panel();
      await w.get('[data-testid="mcp-token-access"]').setValue(access);
      const help = w.get('[data-testid="mcp-management-help"]').text();
      expect(help).toContain('Discover available native tools');
      expect(help).toContain('saved configuration');
      expect(help).toContain('running topology');
      expect(help).toContain('per-radio diagnostics');
      expect(help).toContain('Read/write');
      expect(help).toContain('your request');
      expect(help).toContain('actual grant');
      expect(help).toContain('read-only preview');
      expect(help).toContain('saving for restart');
      expect(w.findAll('select')).toHaveLength(1);
      expect(w.find('input[type="password"]').exists()).toBe(false);
      expect(
        w
          .findAll('button')
          .some((button) => /add radio|remove radio|preview topology/i.test(button.text())),
      ).toBe(false);
      expect(ApiService.post).not.toHaveBeenCalled();
    },
  );

  it('warns about replacement tokens only when the connection URL override changes', async () => {
    running();
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect(w.find('[data-testid="mcp-token-resource-warning"]').exists()).toBe(false);
    await w.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
    expect(w.find('[data-testid="mcp-token-resource-warning"]').exists()).toBe(false);
    await w.get('[data-testid="mcp-url"]').setValue('');
    expect(w.get('[data-testid="mcp-token-resource-warning"]').text()).toContain(
      'create replacement tokens',
    );
    await w.get('[data-testid="mcp-discard"]').trigger('click');
    expect(w.find('[data-testid="mcp-token-resource-warning"]').exists()).toBe(false);
  });

  it('saves only connection overrides, verifies fresh readback and preserves the running URL until restart', async () => {
    running();
    let resolveSave!: (value: ReturnType<typeof ok>) => void;
    let resolveReadback!: (value: ReturnType<typeof ok>) => void;
    let settingsReads = 0;
    vi.mocked(ApiService.get).mockImplementation(async (path) => {
      if (path !== '/mcp/settings') return ok({ tokens: [tokenInfo] });
      if (++settingsReads === 1) return ok(current);
      return new Promise((done) => {
        resolveReadback = done;
      });
    });
    vi.mocked(ApiService.post).mockImplementation(
      () =>
        new Promise((done) => {
          resolveSave = done;
        }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
    await w.get('[data-testid="mcp-url"]').setValue('');
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await w.get('[data-testid="mcp-save"]').trigger('click');
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
      '/mcp/settings',
      {
        host: '192.168.1.50',
        public_url: '',
      },
      expect.objectContaining({ validateStatus: expect.any(Function) }),
    );
    for (const selector of [
      'mcp-save',
      'mcp-discard',
      'mcp-host',
      'mcp-url',
      'mcp-refresh',
      'mcp-create',
      'mcp-token-access',
      'mcp-token-name',
      'mcp-token-days',
      'mcp-copy-prompt',
    ]) {
      expect(w.get(`[data-testid="${selector}"]`).attributes('disabled')).toBeDefined();
    }
    expect(w.get('[data-testid="mcp-token-agent-1"] button').attributes('disabled')).toBeDefined();
    expect(w.text()).not.toContain('Connection saved.');
    current = {
      settings: settings({ enabled: true, host: '192.168.1.50', public_url: '' }),
      runtime: { ...current.runtime, restart_required: true },
    };
    resolveSave(ok({ ...current, saved: true }));
    await flushPromises();
    expect(settingsReads).toBe(2);
    expect(w.text()).not.toContain('Connection saved.');
    expect(w.get('[data-testid="mcp-save"]').attributes('disabled')).toBeDefined();
    resolveReadback(ok(current));
    await flushPromises();
    expect(w.text()).toContain('Connection saved.');
    expect(w.find('[data-testid="mcp-save"]').exists()).toBe(false);
    expect(w.get('[data-testid="mcp-runtime"]').text()).toContain(
      'Running URL: http://effective.lan:8001/mcp',
    );
    expect(w.get('[data-testid="mcp-bind-address"]').text()).toContain('192.168.1.50');
    expect(w.get('[data-testid="mcp-connection-url"]').text()).toContain('Automatic');
    expect(w.get('[data-testid="mcp-blocker"]').text()).toContain('Restart required.');
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
    expect(ApiService.post).toHaveBeenCalledTimes(1);
  });

  it('retains an uncertain save draft and requires fresh status before an explicit retry', async () => {
    running();
    current.settings.public_url = '';
    vi.mocked(ApiService.post).mockRejectedValue(new Error('timeout: internal detail'));
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('may have been saved');
    expect(w.text()).toContain('not retried');
    expect(w.text()).not.toContain('internal detail');
    expect(w.text()).not.toContain('Connection saved.');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe('192.168.1.50');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-url"]').element.value).toBe('');
    expect(w.get('[data-testid="mcp-save"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    await w.get('[data-testid="mcp-save"]').trigger('click');
    expect(ApiService.post).toHaveBeenCalledTimes(1);
    current = {
      settings: settings({ enabled: true, host: '192.168.1.50', public_url: '' }),
      runtime: { ...current.runtime, restart_required: true },
    };
    await w.get('[data-testid="mcp-refresh"]').trigger('click');
    await flushPromises();
    expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe('192.168.1.50');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-url"]').element.value).toBe('');
    expect(w.get('[data-testid="mcp-save"]').attributes('disabled')).toBeUndefined();
    expect(w.get('[data-testid="mcp-blocker"]').text()).toContain('Restart required.');
    expect(w.text()).not.toContain('Connection saved.');
    expect(ApiService.post).toHaveBeenCalledTimes(1);
  });

  it.each([
    { status: 400, error_code: 'validation_error', error: 'Bind address is invalid.' },
    { status: 403, error_code: 'owner_required', error: 'Owner access required.' },
    { status: 409, error_code: 'config_conflict', error: 'Configuration changed. Refresh status.' },
    { status: 503, error_code: 'persist_failed', error: 'Could not persist configuration.' },
  ])(
    'shows the safe $status rejection without discarding the draft or claiming a save',
    async (failure) => {
      running();
      const response = { success: false, error: failure.error, error_code: failure.error_code };
      vi.mocked(ApiService.post).mockResolvedValue(response);
      const w = await panel();
      await w.get('[data-testid="mcp-edit"]').trigger('click');
      await w.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
      await w.get('[data-testid="mcp-save"]').trigger('click');
      await flushPromises();
      const options = vi.mocked(ApiService.post).mock.calls[0][2];
      // Normal ApiService exceptions erase HTTP envelopes; admit known safe failures here.
      expect(options?.validateStatus?.(failure.status)).toBe(true);
      expect(options?.validateStatus?.(200)).toBe(true);
      expect(options?.validateStatus?.(500)).toBe(false);
      expect(w.text()).toContain(failure.error);
      expect(w.text()).not.toContain('Connection saved.');
      expect(w.text()).not.toContain('may have been saved');
      expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe(
        '192.168.1.50',
      );
      expect(ApiService.post).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    { label: 'missing saved flag', data: { saved: undefined } },
    { label: 'false saved flag', data: { saved: false } },
    { label: 'string saved flag', data: { saved: 'true' } },
    { label: 'missing settings', data: { settings: undefined } },
    { label: 'wrong host', data: { settings: settings({ enabled: true, host: 'other.lan' }) } },
    {
      label: 'wrong URL',
      data: { settings: settings({ enabled: true, public_url: 'http://other.lan:8001/mcp' }) },
    },
    { label: 'disabled opt-in', data: { settings: settings() } },
    { label: 'missing runtime', data: { runtime: undefined } },
    { label: 'invalid runtime flag', data: { runtime: runtime({ restart_required: 'false' }) } },
    { label: 'unconfirmed error with known persistence', success: false, data: {} },
    {
      label: 'invalid fresh runtime',
      data: {},
      readback: { runtime: runtime({ restart_required: 'false' }) },
    },
    {
      label: 'mismatching fresh settings',
      data: {},
      readback: { settings: settings({ enabled: true, host: 'other.lan' }) },
    },
  ])('withholds save confirmation for $label and keeps the draft for review', async (overrides) => {
    running();
    current.settings.public_url = '';
    const response = {
      success: overrides.success ?? true,
      data: { ...current, saved: true, ...overrides.data },
    };
    vi.mocked(ApiService.post).mockResolvedValue(response);
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    if (overrides.readback) {
      vi.mocked(ApiService.get).mockImplementation(async (path) =>
        ok(path === '/mcp/settings' ? { ...current, ...overrides.readback } : { tokens: [] }),
      );
    }
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    expect(w.text()).not.toContain('Connection saved.');
    expect(w.text()).toContain('could not be verified');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe('0.0.0.0');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-url"]').element.value).toBe('');
    expect(w.get('[data-testid="mcp-save"]').attributes('disabled')).toBeDefined();
    expect(ApiService.post).toHaveBeenCalledTimes(1);
  });

  it('keeps uncertain-save guidance visible after canceling and reopening the connection editor', async () => {
    running();
    vi.mocked(ApiService.post).mockRejectedValue(new Error('timeout'));
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    await w.get('[data-testid="mcp-discard"]').trigger('click');
    expect(w.text()).toContain('may have been saved');
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect(w.text()).toContain('Refresh status before saving again');
    expect(w.get('[data-testid="mcp-save"]').attributes('disabled')).toBeDefined();
    expect(ApiService.post).toHaveBeenCalledTimes(1);
  });

  it('preserves a dirty connection draft across GET refresh and cancels back to the refreshed settings', async () => {
    running();
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
    await w.get('[data-testid="mcp-url"]').setValue('');
    current.settings = settings({
      enabled: true,
      host: '192.168.1.60',
      public_url: 'http://changed.lan:8001/mcp',
    });
    await w.get('[data-testid="mcp-refresh"]').trigger('click');
    await flushPromises();
    expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe('192.168.1.50');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-url"]').element.value).toBe('');
    expect((w.get('textarea').element as HTMLTextAreaElement).value).toContain(
      'http://effective.lan:8001/mcp',
    );
    await w.get('[data-testid="mcp-discard"]').trigger('click');
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe('192.168.1.60');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-url"]').element.value).toBe(
      'http://changed.lan:8001/mcp',
    );
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('confirms a no-op automatic save without inventing a restart or replacing the blank override', async () => {
    running();
    current.settings.public_url = '';
    vi.mocked(ApiService.post).mockResolvedValue(ok({ ...current, saved: true }));
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Connection saved.');
    expect(w.find('[data-testid="mcp-blocker"]').exists()).toBe(false);
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeUndefined();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-url"]').element.value).toBe('');
    expect(vi.mocked(ApiService.post).mock.calls[0][1]).toEqual({
      host: '0.0.0.0',
      public_url: '',
    });
  });

  it('retains the draft when a successful save response cannot be read back', async () => {
    running();
    vi.mocked(ApiService.post).mockResolvedValue(ok({ ...current, saved: true }));
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    vi.mocked(ApiService.get).mockRejectedValue(new Error('offline'));
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    expect(w.text()).not.toContain('Connection saved.');
    expect(w.text()).toContain('could not be verified');
    expect(w.get<HTMLInputElement>('[data-testid="mcp-url"]').element.value).toBe(
      current.settings.public_url,
    );
    expect(w.get('[data-testid="mcp-save"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
    expect(ApiService.post).toHaveBeenCalledTimes(1);
  });

  it('does not hide a real listener failure behind restart-required after a verified connection save', async () => {
    running();
    const w = await panel();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-host"]').setValue('192.168.1.50');
    current = {
      settings: { ...current.settings, host: '192.168.1.50' },
      runtime: runtime({ state: 'failed', reason: 'bind_failed', restart_required: true }),
    };
    vi.mocked(ApiService.post).mockResolvedValue(ok({ ...current, saved: true }));
    await w.get('[data-testid="mcp-save"]').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Connection saved.');
    expect(w.get('[data-testid="mcp-blocker"]').text()).toContain('MCP failed to start.');
    expect(w.get('[data-testid="mcp-blocker"]').text()).not.toContain('Restart required.');
    expect(w.text()).toContain('bind_failed');
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
  });

  it('defaults the native token type to Read-only and explicitly sends that grant', async () => {
    running();
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({
        token: 'synthetic-default-secret',
        token_info: { ...tokenInfo, expires_at: tokenInfo.created_at + 7 * 86400 },
      }),
    );
    const w = await panel();
    const select = w.get<HTMLSelectElement>('[data-testid="mcp-token-access"]');
    expect(select.element.tagName).toBe('SELECT');
    expect(select.classes()).toContain('cfg-select');
    expect(select.element.labels?.[0]?.textContent).toContain('Token type');
    expect(select.findAll('option').map((option) => [option.element.value, option.text()])).toEqual(
      [
        ['read_only', 'Read-only'],
        ['read_write', 'Read/write'],
      ],
    );
    expect(select.element.value).toBe('read_only');
    await w.get('[data-testid="mcp-token-name"]').setValue('  Desk agent  ');
    await w.get('[data-testid="mcp-token-days"]').setValue(7);
    await w.get('[data-testid="mcp-create"]').trigger('click');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledWith(
      '/mcp/create_token',
      {
        name: 'Desk agent',
        expires_days: 7,
        access: 'read_only',
      },
      keepsRejections,
    );
    expect(document.querySelector('label[for="mcp-token-value"]')?.textContent).toBe(
      'Read-only token',
    );
  });

  it('sends explicit Read/write access and labels the one-time result with the issued grant', async () => {
    running();
    let resolve!: (value: ReturnType<typeof ok>) => void;
    vi.mocked(ApiService.post).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-token-access"]').setValue('read_write');
    await w.get('[data-testid="mcp-token-name"]').setValue('Control agent');
    await w.get('[data-testid="mcp-token-days"]').setValue(30);
    await w.get('[data-testid="mcp-create"]').trigger('click');
    expect(ApiService.post).toHaveBeenCalledWith(
      '/mcp/create_token',
      {
        name: 'Control agent',
        expires_days: 30,
        access: 'read_write',
      },
      keepsRejections,
    );
    // A later form value is not evidence of what was actually granted.
    await w.get('[data-testid="mcp-token-access"]').setValue('read_only');
    await w.get('[data-testid="mcp-token-days"]').setValue(365);
    resolve(
      ok({
        token: 'synthetic-writable-secret',
        token_info: { ...writableTokenInfo, expires_at: writableTokenInfo.created_at + 30 * 86400 },
      }),
    );
    await flushPromises();
    const dialog = document.querySelector('[aria-labelledby="mcp-token-title"]')!;
    expect(dialog.querySelector('label[for="mcp-token-value"]')?.textContent).toBe(
      'Read/write token',
    );
    expect(dialog.textContent).toContain('openhop:read openhop:write');
    expect(dialog.textContent).toContain('configuration and control');
    expect(dialog.textContent).toContain('radio transmissions');
    expect(dialog.textContent).toContain('restart the repeater');
    expect(dialog.textContent).not.toContain('Read-only token');
  });

  it.each([1, 365])('does not reveal a token with an unconfirmed %i-day lifetime', async (days) => {
    running();
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({
        token: 'synthetic-wrong-lifetime-secret',
        token_info: { ...tokenInfo, expires_at: tokenInfo.created_at + days * 86400 },
      }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    await w.get('[data-testid="mcp-token-days"]').setValue(7);
    await w.get('[data-testid="mcp-create"]').trigger('click');
    await flushPromises();
    expect(document.querySelector('[data-testid="mcp-raw-token"]')).toBeNull();
    expect(w.text()).toContain('may have been created');
    expect(ApiService.post).toHaveBeenCalledTimes(1);
  });

  it('shows each token type and actual scope independently in a mixed token list', async () => {
    vi.mocked(ApiService.get).mockImplementation(async (path) =>
      ok(path === '/mcp/settings' ? current : { tokens: [tokenInfo, writableTokenInfo] }),
    );
    const w = await panel();
    const readOnly = w.get('[data-testid="mcp-token-agent-1"]');
    const readWrite = w.get('[data-testid="mcp-token-agent-2"]');
    expect(readOnly.text()).toContain('Read-only');
    expect(readOnly.text()).toContain('openhop:read');
    expect(readOnly.text()).not.toContain('openhop:write');
    expect(readWrite.text()).toContain('Read/write');
    expect(readWrite.text()).toContain('openhop:read openhop:write');
    expect(readWrite.findAll('time')[2]?.attributes('datetime')).toBe(
      new Date(writableTokenInfo.last_used_at * 1000).toISOString(),
    );
    expect(w.text()).not.toContain('Every token is read-only');
    expect(w.text()).not.toContain('Read-only access for agents');
  });

  it('warns about configuration, radio transmissions and restart for Read/write selection', async () => {
    running();
    const w = await panel();
    expect(w.text()).toContain('Read-only for monitoring');
    expect(w.text()).toContain("owner's WebUI");
    await w.get('[data-testid="mcp-token-access"]').setValue('read_write');
    const warning = w.get('[data-testid="mcp-access-help"]');
    expect(warning.text()).toContain('configuration and control');
    expect(warning.text()).toContain('radio transmissions');
    expect(warning.text()).toContain('restart the repeater');
    await w.get('[data-testid="mcp-token-access"]').setValue('read_only');
    expect(w.get('[data-testid="mcp-access-help"]').text()).toContain('monitoring only');
  });

  it.each(['', 'write', 'read-only', 'READ_WRITE', 'read_write ', 'admin'])(
    'blocks unsupported token selection %j instead of falling back to a grant',
    async (access) => {
      running();
      const w = await panel();
      const select = w.get<HTMLSelectElement>('[data-testid="mcp-token-access"]');
      const unsupported = document.createElement('option');
      unsupported.value = access;
      unsupported.textContent = 'Unsupported';
      select.element.appendChild(unsupported);
      await select.setValue(access);
      await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
      expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
      expect(w.get('[data-testid="mcp-access-help"]').text()).toBe(
        'Choose Read-only or Read/write.',
      );
      await w.get('[data-testid="mcp-create"]').trigger('click');
      expect(ApiService.post).not.toHaveBeenCalled();
    },
  );

  it.each(['   ', 'a'.repeat(129)])(
    'blocks invalid token name %j before issuance',
    async (name) => {
      running();
      const w = await panel();
      await w.get('[data-testid="mcp-token-name"]').setValue(name);
      expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
      await w.get('[data-testid="mcp-create"]').trigger('click');
      expect(ApiService.post).not.toHaveBeenCalled();
    },
  );

  it('disables token type selection while status or token metadata is loading and during issuance', async () => {
    running();
    let resolveSettings!: (value: ReturnType<typeof ok>) => void;
    let resolveTokens!: (value: ReturnType<typeof ok>) => void;
    let resolveCreate!: (value: ReturnType<typeof ok>) => void;
    vi.mocked(ApiService.get).mockImplementation(
      async (path) =>
        new Promise((done) => {
          if (path === '/mcp/settings') resolveSettings = done;
          else resolveTokens = done;
        }),
    );
    vi.mocked(ApiService.post).mockImplementation(
      () =>
        new Promise((done) => {
          resolveCreate = done;
        }),
    );
    const w = await panel();
    const select = w.get('[data-testid="mcp-token-access"]');
    expect(select.attributes('disabled')).toBeDefined();
    resolveSettings(ok(current));
    await flushPromises();
    expect(select.attributes('disabled')).toBeDefined();
    resolveTokens(ok({ tokens: [] }));
    await flushPromises();
    expect(select.attributes('disabled')).toBeUndefined();
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    await w.get('[data-testid="mcp-create"]').trigger('click');
    expect(select.attributes('disabled')).toBeDefined();
    resolveCreate(ok({ token: 'synthetic-disabled-secret', token_info: tokenInfo }));
    await flushPromises();
    expect(select.attributes('disabled')).toBeDefined();
    document.querySelector<HTMLButtonElement>('[data-testid="mcp-dismiss-token"]')!.click();
    await flushPromises();
    // Issuance also refreshes metadata; finishing the dialog is not a completed readback.
    expect(select.attributes('disabled')).toBeDefined();
    resolveTokens(ok({ tokens: [tokenInfo] }));
    await flushPromises();
    expect(select.attributes('disabled')).toBeUndefined();
  });

  it.each([
    { label: 'disabled YAML opt-in', settings: { enabled: false }, runtime: {} },
    { label: 'disabled monitoring', settings: { permissions: { monitoring: false } }, runtime: {} },

    { label: 'restart pending', settings: {}, runtime: { restart_required: true } },
    {
      label: 'startup failure',
      settings: {},
      runtime: { state: 'failed', reason: 'Listener failed.' },
    },
    { label: 'missing endpoint', settings: {}, runtime: { effective_endpoint: null } },
  ])('disables token type selection when not ready: $label', async (overrides) => {
    running();
    current.settings = { ...current.settings, ...overrides.settings };
    current.runtime = runtime({ ...current.runtime, ...overrides.runtime });
    const w = await panel();
    expect(w.get('[data-testid="mcp-token-access"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
    if (overrides.runtime.reason) expect(w.text()).toContain(overrides.runtime.reason);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'missing data', data: undefined },
    { label: 'missing token_info', data: { token: 'synthetic-invalid-secret' } },
    { label: 'null token_info', data: { token: 'synthetic-invalid-secret', token_info: null } },
    { label: 'empty raw token', data: { token: '', token_info: tokenInfo } },
    { label: 'non-string raw token', data: { token: 1, token_info: tokenInfo } },
    ...[
      { label: 'missing access', info: { ...tokenInfo, access: undefined } },
      { label: 'alias access', info: { ...tokenInfo, access: 'read-only' } },
      { label: 'unknown access', info: { ...tokenInfo, access: 'admin' } },
      { label: 'missing scope', info: { ...tokenInfo, scope: undefined } },
      { label: 'escalated scope', info: { ...tokenInfo, scope: 'openhop:read openhop:write' } },
      { label: 'unrequested grant', info: { ...writableTokenInfo, name: tokenInfo.name } },
      { label: 'unexpected name', info: { ...tokenInfo, name: 'Different agent' } },
      { label: 'empty id', info: { ...tokenInfo, id: '' } },
      { label: 'string creation time', info: { ...tokenInfo, created_at: '1795700000.125' } },
      { label: 'null expiry', info: { ...tokenInfo, expires_at: null } },
      {
        label: 'expiry before creation',
        info: { ...tokenInfo, expires_at: tokenInfo.created_at - 1 },
      },
      { label: 'missing last use', info: { ...tokenInfo, last_used_at: undefined } },
      { label: 'string last use', info: { ...tokenInfo, last_used_at: '1795700001.375' } },
    ].map(({ label, info }) => ({
      label,
      data: { token: 'synthetic-invalid-secret', token_info: info },
    })),
  ])(
    'treats an unverified issuance response as uncertain without retry: $label',
    async ({ data }) => {
      running();
      vi.mocked(ApiService.post).mockResolvedValue(ok(data));
      const storage = vi.spyOn(Storage.prototype, 'setItem');
      const logging = vi.spyOn(console, 'log');
      const w = await panel();
      await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
      await w.get('[data-testid="mcp-create"]').trigger('click');
      await flushPromises();
      expect(w.text()).toContain('may have been created');
      expect(w.text()).toContain('could not be verified');
      expect(w.text()).toContain('Refresh the token list and revoke that entry');
      expect(w.text()).toContain('not retried');
      expect(ApiService.post).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[data-testid="mcp-raw-token"]')).toBeNull();
      expect(w.html()).not.toContain('synthetic-invalid-secret');
      expect(storage).not.toHaveBeenCalled();
      expect(logging).not.toHaveBeenCalled();
    },
  );

  it('does not mislabel a downgraded Read/write issuance response as the selected grant', async () => {
    running();
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({ token: 'synthetic-downgraded-secret', token_info: tokenInfo }),
    );
    const w = await panel();
    await w.get('[data-testid="mcp-token-access"]').setValue('read_write');
    await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
    await w.get('[data-testid="mcp-create"]').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('could not be verified');
    expect(ApiService.post).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[aria-labelledby="mcp-token-title"]')).toBeNull();
  });

  it.each([
    { label: 'missing access', info: { ...tokenInfo, access: undefined } },
    { label: 'unsupported access', info: { ...tokenInfo, access: 'admin' } },
    { label: 'legacy alias', info: { ...tokenInfo, access: 'read-only' } },
    { label: 'missing scope', info: { ...tokenInfo, scope: undefined } },
    {
      label: 'unexpected read-only scope',
      info: { ...tokenInfo, scope: 'openhop:read openhop:write' },
    },
    { label: 'unexpected read/write scope', info: { ...writableTokenInfo, scope: 'openhop:read' } },
    {
      label: 'additional scope',
      info: { ...writableTokenInfo, scope: 'openhop:read openhop:write owner' },
    },
    { label: 'empty id', info: { ...tokenInfo, id: '' } },
    { label: 'empty name', info: { ...tokenInfo, name: '' } },
    { label: 'string creation time', info: { ...tokenInfo, created_at: '1795700000.125' } },
    { label: 'missing last use', info: { ...tokenInfo, last_used_at: undefined } },
  ])(
    'does not present token metadata as a verified grant when the list contains $label',
    async ({ info }) => {
      vi.mocked(ApiService.get).mockImplementation(async (path) =>
        ok(path === '/mcp/settings' ? current : { tokens: [info] }),
      );
      const w = await panel();
      expect(w.text()).toContain('Token metadata could not be verified');
      expect(w.findAll('li[data-testid^="mcp-token-"]')).toHaveLength(0);
      expect(w.text()).not.toContain('No agent tokens.');
    },
  );

  it('does not confirm revocation from malformed fresh metadata that happens to omit the target', async () => {
    let reads = 0;
    vi.mocked(ApiService.get).mockImplementation(async (path) => {
      if (path === '/mcp/settings') return ok(current);
      return ok({
        tokens: ++reads === 1 ? [tokenInfo] : [{ ...writableTokenInfo, access: 'admin' }],
      });
    });
    vi.mocked(ApiService.post).mockResolvedValue(ok({ revoked: true }));
    const w = await panel();
    await w.get('[data-testid="mcp-token-agent-1"] button').trigger('click');
    document.querySelector<HTMLButtonElement>('[data-testid="mcp-confirm-revoke"]')!.click();
    await flushPromises();
    expect(reads).toBe(2);
    expect(w.text()).toContain('Revocation could not be confirmed');
    expect(w.text()).not.toContain('Token revoked.');
    expect(w.find('[data-testid="mcp-token-agent-1"]').exists()).toBe(true);
  });

  it.each([
    { label: 'absent token list', data: {} },
    { label: 'non-array token list', data: { tokens: {} } },
    { label: 'null record', data: { tokens: [null] } },
    { label: 'out-of-range expiry', data: { tokens: [{ ...tokenInfo, expires_at: 9e20 }] } },
    { label: 'negative creation time', data: { tokens: [{ ...tokenInfo, created_at: -1 }] } },
    { label: 'invalid last use', data: { tokens: [{ ...tokenInfo, last_used_at: 'yesterday' }] } },
  ])(
    'rejects malformed list boundaries without rendering invalid dates: $label',
    async ({ data }) => {
      vi.mocked(ApiService.get).mockImplementation(async (path) =>
        ok(path === '/mcp/settings' ? current : data),
      );
      const w = await panel();
      expect(w.text()).toContain('Token metadata could not be verified');
      expect(w.findAll('li[data-testid^="mcp-token-"]')).toHaveLength(0);
    },
  );

  it.each([tokenInfo, writableTokenInfo])(
    'retains manual one-time token copying when clipboard access fails: $access',
    async (info) => {
      running();
      const secret = 'synthetic-manual-secret';
      vi.mocked(ApiService.post).mockResolvedValue(ok({ token: secret, token_info: info }));
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: vi.fn().mockReturnValue(false),
      });
      const storage = vi.spyOn(Storage.prototype, 'setItem');
      const logging = ['log', 'warn', 'error', 'info', 'debug'].map((method) =>
        vi.spyOn(console, method as 'log'),
      );
      const w = await panel();
      await w.get('[data-testid="mcp-token-access"]').setValue(info.access);
      await w.get('[data-testid="mcp-token-name"]').setValue(info.name);
      await w.get('[data-testid="mcp-create"]').trigger('click');
      await flushPromises();
      const input = document.querySelector<HTMLInputElement>('[data-testid="mcp-raw-token"]')!;
      document.querySelector<HTMLButtonElement>('[data-testid="mcp-copy-token"]')!.click();
      await flushPromises();
      const dialog = document.querySelector('[aria-labelledby="mcp-token-title"]')!;
      expect(dialog.textContent).toContain('Select the token field and copy it manually');
      expect(dialog.querySelector('[data-testid="mcp-copy-token"]')?.textContent).not.toContain(
        'Copied!',
      );
      expect(input.readOnly).toBe(true);
      expect(input.disabled).toBe(false);
      expect(input.value).toBe(secret);
      expect(document.activeElement).toBe(input);
      expect(
        Array.from(
          document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'),
        ).filter((element) => element.value.includes(secret)),
      ).toEqual([input]);
      expect((w.get('textarea').element as HTMLTextAreaElement).value).not.toContain(secret);
      expect(storage).not.toHaveBeenCalled();
      for (const log of logging) expect(log).not.toHaveBeenCalled();
      document.querySelector<HTMLButtonElement>('[data-testid="mcp-dismiss-token"]')!.click();
      await flushPromises();
      expect(document.querySelector('[data-testid="mcp-raw-token"]')).toBeNull();
      w.unmount();
      await panel();
      expect(document.querySelector('[data-testid="mcp-raw-token"]')).toBeNull();
    },
  );

  it('revokes only the selected Read/write token while keeping the other agent grant intact', async () => {
    running();
    let reads = 0;
    let resolve!: (value: ReturnType<typeof ok>) => void;
    vi.mocked(ApiService.get).mockImplementation(async (path) =>
      ok(
        path === '/mcp/settings'
          ? current
          : { tokens: ++reads === 1 ? [tokenInfo, writableTokenInfo] : [tokenInfo] },
      ),
    );
    vi.mocked(ApiService.post).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const w = await panel();
    expect(w.get('[data-testid="mcp-token-access"]').attributes('disabled')).toBeUndefined();
    await w.get('[data-testid="mcp-token-agent-2"] button').trigger('click');
    document.querySelector<HTMLButtonElement>('[data-testid="mcp-confirm-revoke"]')!.click();
    await flushPromises();
    expect(w.get('[data-testid="mcp-token-access"]').attributes('disabled')).toBeDefined();
    expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
      '/mcp/revoke_token',
      { id: 'agent-2' },
      keepsRejections,
    );
    resolve(ok({ revoked: true }));
    await flushPromises();
    expect(w.text()).toContain('Token revoked.');
    expect(w.find('[data-testid="mcp-token-agent-2"]').exists()).toBe(false);
    expect(w.get('[data-testid="mcp-token-agent-1"]').text()).toContain('Read-only');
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
    const name = 'a'.repeat(128);
    vi.mocked(ApiService.post).mockResolvedValue(
      ok({ token: 'synthetic-long-name-secret', token_info: { ...tokenInfo, name } }),
    );
    const w = await panel();
    const input = w.get('[data-testid="mcp-token-name"]');
    // Room for 128 code points of any width; the code-point check enforces the real limit.
    expect(input.attributes('maxlength')).toBe('256');
    await input.setValue(name);
    await w.get('[data-testid="mcp-create"]').trigger('click');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledWith(
      '/mcp/create_token',
      {
        name,
        expires_days: 365,
        access: 'read_only',
      },
      keepsRejections,
    );
  });

  it.each([
    'http://192.168.55.9:8001/mcp',
    'http://[fd00::42]:8001/mcp',
    'https://repeater.example.test/agent/mcp',
  ])('copies only the runtime-resolved endpoint without rewriting it: %s', async (endpoint) => {
    running();
    current.runtime = runtime({ ...current.runtime, effective_endpoint: endpoint });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const w = await panel();
    const prompt = w.get<HTMLTextAreaElement>('textarea').element.value;
    expect(prompt.match(/https?:\/\/\S+/g)).toEqual([endpoint]);
    expect(prompt).not.toContain(current.settings.public_url);
    expect(prompt).not.toContain('0.0.0.0');
    await w.get('[data-testid="mcp-copy-prompt"]').trigger('click');
    await flushPromises();
    expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(prompt);
  });

  it('refreshes the generated prompt from runtime instead of keeping a stale or draft endpoint', async () => {
    running();
    current.settings.public_url = '';
    const w = await panel();
    const previous = current.runtime.effective_endpoint;
    current.runtime = runtime({
      ...current.runtime,
      effective_endpoint: 'http://192.168.55.10:8001/mcp',
    });
    await w.get('[data-testid="mcp-refresh"]').trigger('click');
    await flushPromises();
    await w.get('[data-testid="mcp-edit"]').trigger('click');
    await w.get('[data-testid="mcp-url"]').setValue('http://unsaved.example.test/mcp');
    const prompt = await copiedSetupPrompt(w);
    expect(prompt.match(/https?:\/\/\S+/g)).toEqual([current.runtime.effective_endpoint]);
    expect(prompt).not.toContain(previous!);
    expect(prompt).not.toContain('http://unsaved.example.test/mcp');
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('requests native, idempotent client configuration for an already-running server', async () => {
    running();
    const w = await panel();
    const prompt = w.get<HTMLTextAreaElement>('textarea').element.value;
    expect(prompt).toContain('The server is already running');
    expect(prompt).toContain('configure only your client connection');
    expect(prompt).toContain('Do not install, start, upgrade, restart, or reconfigure the server');
    expect(prompt).toContain('Identify your own agent harness/client and version');
    expect(prompt).toContain('installed help or official documentation');
    expect(prompt).toContain('native MCP configuration mechanism');
    expect(prompt).toContain('Do not assume an operating system');
    expect(prompt).toContain('configuration path, command, file format, or installation method');
    expect(prompt).toContain('reuse or update an existing entry for this repeater');
    expect(prompt).toContain('rather than creating duplicate entries');
    expect(prompt).toContain('Preserve unrelated settings and tool restrictions');
    expect(prompt).not.toMatch(
      /\.hermes|\.claude|\.codex|mcp\.json|config\.toml|(?:hermes|claude|codex|opencode) mcp|npx |uvx /i,
    );
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('requires secure runtime credentials and a secret-free manual handoff instead of plaintext fallback', async () => {
    running();
    const w = await panel();
    const prompt = w.get<HTMLTextAreaElement>('textarea').element.value;
    expect(prompt).toContain('operator through a secure credential-entry flow');
    expect(prompt).toContain('existing authorized credential store');
    expect(prompt).toContain("harness's native secret management");
    expect(prompt).toContain('supported secret references');
    expect(prompt).toContain('OPENHOP_MCP_TOKEN');
    expect(prompt).toContain('resolve it securely at runtime without saving its value');
    expect(prompt).toContain('Authorization: Bearer');
    expect(prompt).toContain('never put a literal token in the saved client entry');
    expect(prompt).toContain('Never ask for a token in chat');
    expect(prompt).toContain(
      'Keep tokens out of chat, logs, URLs, command arguments or output, source files, shell history, and plaintext configuration',
    );
    expect(prompt).toContain('Do not dump secrets or credential-bearing diagnostics');
    expect(prompt).toContain('Do not request or store the repeater admin password');
    expect(prompt).toContain('If secure credential handling is unsupported, stop automatic setup');
    expect(prompt).toContain('secret-free manual configuration instructions');
    expect(prompt).toContain('setup is blocked rather than offering a plaintext workaround');
  });

  it('stops on unsupported client capabilities without automatically changing transport or infrastructure', async () => {
    running();
    const w = await panel();
    const prompt = w.get<HTMLTextAreaElement>('textarea').element.value;
    expect(prompt).toContain('Before changing client entries or requesting credentials');
    expect(prompt).toContain('Streamable HTTP, custom Authorization headers');
    expect(prompt).toContain('secure credential injection');
    expect(prompt).toContain(
      "private LAN connectivity from the client's actual execution environment",
    );
    expect(prompt).toContain('report the specific limitation and stop automatic setup');
    expect(prompt).toContain(
      'Do not automatically install bridges, proxies, tunnels, OAuth services, or alternative transports',
    );
    expect(prompt).toContain('Use the supplied endpoint as-is');
    expect(prompt).toContain('If it uses plain HTTP');
    expect(prompt).toContain('credentials and MCP data are unencrypted in transit');
    expect(prompt).not.toContain('a proxy, HTTPS');
  });

  it('uses discovered schemas for a bounded read check and preserves operator-controlled write scope', async () => {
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
      expect(prompt).not.toContain(tool);
    }
    expect(prompt).toContain('MCP-native discovery');
    expect(prompt).toContain('server-advertised tool descriptions and input schemas');
    expect(prompt).toContain('Do not assume tool names, availability, or arguments');
    expect(prompt).toContain('one bounded, harmless read-only tool call');
    expect(prompt).toContain('If no suitable read tool is advertised, report that limitation');
    expect(prompt).toContain(
      'configured, authenticated, tools discovered, and verified by a real read',
    );
    expect(prompt).toContain('concise result or sanitized error');
    expect(prompt).toContain('Do not install background polling during setup');
    expect(prompt).toContain('Normal bounded future monitoring is allowed');
    expect(prompt).not.toContain('no polling and');
    expect(prompt).toContain('During initial verification');
    expect(prompt).toContain('Read-only credentials cannot write');
    expect(prompt).toContain('writes only when the operator explicitly requests');
    expect(prompt).toContain('the token grants openhop:write');
    expect(prompt).toContain('never upgrade credentials');
    await w.get('[data-testid="mcp-token-access"]').setValue('read_write');
    expect((w.get('textarea').element as HTMLTextAreaElement).value).toBe(prompt);
  });

  it.each(['read_only', 'read_write'])(
    'copies discovery-led topology preview instructions without granting draft %s authority',
    async (access) => {
      running();
      const w = await panel();
      await w.get('[data-testid="mcp-token-access"]').setValue(access);
      await w.get('[data-testid="mcp-token-name"]').setValue('Unissued management agent');
      const prompt = await copiedSetupPrompt(w);
      expect(prompt).toContain(
        'During connection setup: Do not install, start, upgrade, restart, or reconfigure the server',
      );
      expect(prompt).toContain(
        'During initial verification do not change configuration, send radio traffic, restart the repeater, or invoke administrative APIs',
      );
      expect(prompt).toContain('Read-only credentials cannot write');
      expect(prompt).toContain('writes only when the operator explicitly requests them');
      expect(prompt).toContain('the token grants openhop:write');
      expect(prompt).toContain('For later operator-requested topology changes');
      expect(prompt).toContain(
        'inspect saved radio/fabric configuration separately from loaded/running topology',
      );
      expect(prompt).toContain('opaque current revision');
      expect(prompt).toContain('bounded typed edits');
      expect(prompt).toContain('add, remove or rename radios');
      expect(prompt).toContain('default radio, fabric routing or RF settings');
      expect(prompt).toContain('advertised non-mutating topology preview');
      expect(prompt).toContain('without persistence, hardware I/O, restarts or transmissions');
      expect(prompt).toContain('Review validation results');
      expect(prompt).toContain('current expected revision');
      expect(prompt).toContain('pass the inspected revision unchanged');
      expect(prompt).toContain('persist for restart without silently changing live routing');
      expect(prompt).toContain('Renames must update references');
      expect(prompt).toContain('Stale or concurrent changes must fail without mutation');
      expect(prompt).toContain('report the gap and request an explicitly authorized alternative');
      expect(prompt).toContain('never silently fall back to shell, raw YAML or owner APIs');
      expect(prompt).toContain('separately authorized recovery or simple mode controls');
      expect(prompt).toContain('do not require a topology preview for unrelated controls');
      expect(prompt).not.toContain('Unissued management agent');
      expect(prompt).not.toMatch(/\b(?:get|inspect|preview|apply|update|set|restart)_[a-z_]+\b/);
      await w
        .get('[data-testid="mcp-token-access"]')
        .setValue(access === 'read_only' ? 'read_write' : 'read_only');
      expect(await copiedSetupPrompt(w)).toBe(prompt);
      expect(ApiService.post).not.toHaveBeenCalled();
    },
  );

  it.each([tokenInfo, writableTokenInfo])(
    'copies server-side TCP credential reference guidance without disclosing the $access token',
    async (info) => {
      running();
      const secret = 'synthetic-management-mcp-secret';
      vi.mocked(ApiService.post).mockResolvedValue(ok({ token: secret, token_info: info }));
      const w = await panel();
      await w.get('[data-testid="mcp-token-access"]').setValue(info.access);
      await w.get('[data-testid="mcp-token-name"]').setValue(info.name);
      await w.get('[data-testid="mcp-create"]').trigger('click');
      await flushPromises();
      expect(document.querySelector<HTMLInputElement>('[data-testid="mcp-raw-token"]')?.value).toBe(
        secret,
      );
      const prompt = await copiedSetupPrompt(w);
      expect(prompt).toContain(
        'Reuse stored TCP-radio credentials only through discovered supported server-side references',
      );
      expect(prompt).toContain('not HTTP Basic sensor passwords');
      expect(prompt).toContain(
        'Never retrieve or copy stored credential values or request them in chat',
      );
      expect(prompt).not.toContain(secret);
      expect(prompt).not.toContain(info.name);
      expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
        '/mcp/create_token',
        {
          name: info.name,
          access: info.access,
          expires_days: 365,
        },
        keepsRejections,
      );
    },
  );

  it.each(['read_only', 'read_write'])(
    'copies fresh write and restart verification guidance for %s without executing controls',
    async (access) => {
      running();
      const w = await panel();
      await w.get('[data-testid="mcp-token-access"]').setValue(access);
      const prompt = await copiedSetupPrompt(w);
      expect(prompt).toContain('After any requested write, perform fresh readback');
      expect(prompt).toContain('saved, applied, restart-required and unknown separately');
      expect(prompt).toContain('Do not automatically retry an uncertain write');
      expect(prompt).toContain('inspect fresh state before requesting any further action');
      expect(prompt).toContain('Restart scheduling is not completion');
      expect(prompt).toContain('after an explicitly authorized restart');
      expect(prompt).toContain('reconnect and perform fresh post-restart inspection');
      expect(prompt).toContain(
        'same radio IDs, default radio, fabric routing and effective RF settings',
      );
      expect(prompt).toContain('against the saved desired state');
      expect(prompt).toContain('bounded per-radio diagnostics');
      expect(prompt).toContain('cached transport state where supported');
      expect(prompt).toContain('local physical-egress outcomes are not proof of remote delivery');
      expect(prompt).toContain('report it as unverified');
      expect(prompt).toContain('do not send radio traffic merely to verify setup');
      expect(ApiService.post).not.toHaveBeenCalled();
    },
  );

  it('leaves unissued token details without a connection-save guard or writes', async () => {
    running();
    const w = await panel();
    await w.get('[data-testid="mcp-token-name"]').setValue('Unissued agent');
    await w.vm.$router.push('/elsewhere');
    await flushPromises();
    expect(w.vm.$route.path).toBe('/elsewhere');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('shows no blocker or generic enablement guidance for a healthy running service', async () => {
    running();
    current.runtime = { ...current.runtime, reason: 'Token listener is running.' };
    const w = await panel();
    expect(w.get('[data-testid="mcp-runtime"]').text()).not.toContain('Refresh status to check');
    expect(w.get('[data-testid="mcp-runtime"]').text()).not.toContain(current.runtime.reason);
    expect(w.find('[data-testid="mcp-blocker"]').exists()).toBe(false);
    expect(w.text()).not.toMatch(/enable MCP|config\.yaml|token mode|settings edit/i);
  });

  it.each([
    {
      label: 'restart required',
      settings: {},
      runtime: { restart_required: true },
      message: 'Restart required.',
    },
    {
      label: 'starting',
      settings: {},
      // Actual owner status marks an enabled non-running listener restart-required.
      runtime: { state: 'starting', reason: 'Binding listener.', restart_required: true },
      message: 'Wait a moment, then refresh status.',
    },
    {
      label: 'failed',
      settings: {},
      runtime: { state: 'failed', reason: 'Address already in use.', restart_required: true },
      message: 'Check the repeater logs',
    },
    {
      label: 'monitoring disabled',
      settings: { permissions: { monitoring: false } },
      runtime: {},
      message: 'MCP monitoring permission is disabled.',
    },
    {
      label: 'missing running URL',
      settings: {},
      runtime: { effective_endpoint: null },
      message: 'Running MCP URL is unavailable.',
    },
  ])('explains only the actual blocker: $label', async (overrides) => {
    running();
    current.settings = { ...current.settings, ...overrides.settings };
    current.runtime = runtime({ ...current.runtime, ...overrides.runtime });
    const w = await panel();
    expect(w.get('[data-testid="mcp-blocker"]').text()).toContain(overrides.message);
    if (overrides.runtime.reason) expect(w.text()).toContain(overrides.runtime.reason);
    expect(w.text()).not.toMatch(/enable MCP|config\.yaml|token mode|settings edit/i);
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('shows status loading without premature unavailable or configuration guidance', async () => {
    running();
    let resolve!: (value: ReturnType<typeof ok>) => void;
    vi.mocked(ApiService.get).mockImplementation(async (path) =>
      path === '/mcp/settings'
        ? new Promise((done) => {
            resolve = done;
          })
        : ok({ tokens: [] }),
    );
    const w = await panel();
    expect(w.text()).toContain('Loading MCP status');
    expect(w.get('[data-testid="mcp-runtime"]').text()).not.toContain('unavailable');
    expect(w.find('[data-testid="mcp-blocker"]').exists()).toBe(false);
    resolve(ok(current));
    await flushPromises();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeUndefined();
  });

  it('clears stale readiness after a status refresh fails without enablement advice', async () => {
    running();
    const w = await panel();
    vi.mocked(ApiService.get).mockRejectedValue(new Error('offline'));
    await w.get('[data-testid="mcp-refresh"]').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Check the connection and refresh');
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
    expect(w.text()).not.toContain('Running URL:');
    expect(w.text()).not.toMatch(/enable MCP|config\.yaml|token mode|settings edit/i);
    expect(w.find('[data-testid="mcp-blocker"]').exists()).toBe(false);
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
      restart_required: true,
    });
    const w = await panel();
    expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-testid="mcp-copy-prompt"]').attributes('disabled')).toBeDefined();
  });
  it.each([
    { access: 'read_only', info: tokenInfo },
    { access: 'read_write', info: { ...writableTokenInfo, name: 'Desk agent' } },
  ])(
    'creates $access once, keeps the secret local and copies a separate secret-free prompt',
    async ({ access, info }) => {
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
      const originalUrl = window.location.href;
      await w.get('[data-testid="mcp-token-access"]').setValue(access);
      await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
      const button = w.get('[data-testid="mcp-create"]');
      await button.trigger('click');
      await button.trigger('click');
      expect(ApiService.post).toHaveBeenCalledTimes(1);
      expect(ApiService.post).toHaveBeenCalledWith(
        '/mcp/create_token',
        {
          name: 'Desk agent',
          expires_days: 365,
          access,
        },
        keepsRejections,
      );
      expect(button.attributes('disabled')).toBeDefined();
      resolve(ok({ token: 'synthetic-one-time-credential', token_info: info }));
      await flushPromises();
      const raw = document.querySelector<HTMLInputElement>('[data-testid="mcp-raw-token"]')!;
      expect(raw.value).toBe('synthetic-one-time-credential');
      expect(raw.readOnly).toBe(true);
      expect(w.get<HTMLTextAreaElement>('textarea').element.value).not.toContain(
        'synthetic-one-time-credential',
      );
      expect(window.location.href).toBe(originalUrl);
      expect(storage).not.toHaveBeenCalled();
      expect(logging).not.toHaveBeenCalled();
      (document.querySelector('[data-testid="mcp-copy-token"]') as HTMLButtonElement).click();
      await flushPromises();
      expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(
        'synthetic-one-time-credential',
      );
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
      expect(prompt).toContain('MCP-native discovery');
      expect(prompt).toContain('one bounded, harmless read-only tool call');
      expect(prompt).not.toContain('get_repeater_status');
      expect(prompt).not.toContain('synthetic-one-time-credential');
      expect(w.html()).not.toContain('synthetic-one-time-credential');
      w.unmount();
      expect(document.body.textContent).not.toContain('synthetic-one-time-credential');
    },
  );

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
    expect(ApiService.post).toHaveBeenCalledWith(
      '/mcp/revoke_token',
      { id: 'agent-1' },
      keepsRejections,
    );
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

  describe('definite backend rejections', () => {
    it.each([
      [409, 'token_limit_reached', 'Revoke an unused MCP token before creating another.'],
      [409, 'mcp_not_ready', 'MCP is not ready to issue a token. Refresh status.'],
      [400, 'invalid_request', 'Use a name of 1–128 characters and an expiry of 1–365 days.'],
      [403, 'owner_session_required', 'Log in to the WebUI to manage MCP.'],
    ])(
      'shows the %i %s rejection instead of an uncertain issuance',
      async (status, error_code, error) => {
        running();
        respondWithStatus(status, { success: false, error, error_code });
        const w = await panel();
        await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
        await w.get('[data-testid="mcp-create"]').trigger('click');
        await flushPromises();
        expect(w.text()).toContain(error);
        expect(w.text()).not.toContain('may have been created');
        expect(rawTokenField()).toBeNull();
        expect(ApiService.post).toHaveBeenCalledTimes(1);
        // The form is usable again, with the operator's name kept for a corrected retry.
        expect(w.get<HTMLInputElement>('[data-testid="mcp-token-name"]').element.value).toBe(
          'Desk agent',
        );
        expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeUndefined();
      },
    );

    it.each([
      [500, { success: false, error: 'Internal error' }],
      [502, 'Bad Gateway'],
      [503, { success: false, error: 'MCP token storage is unavailable.' }],
      [401, { success: false, error: 'Unauthorized' }],
      [404, { success: false, error: 'Not found' }],
    ])('keeps a %i creation response on the uncertain-issuance path', async (status, body) => {
      running();
      respondWithStatus(status, body);
      const w = await panel();
      await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
      await w.get('[data-testid="mcp-create"]').trigger('click');
      await flushPromises();
      expect(w.text()).toContain('may have been created');
      expect(w.text()).not.toContain('MCP token storage is unavailable.');
      expect(rawTokenField()).toBeNull();
      expect(ApiService.post).toHaveBeenCalledTimes(1);
    });

    it('still reveals a token when a 2xx creation passes through the status filter', async () => {
      running();
      respondWithStatus(200, ok({ token: 'synthetic-filtered-secret', token_info: tokenInfo }));
      const w = await panel();
      await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
      await w.get('[data-testid="mcp-create"]').trigger('click');
      await flushPromises();
      expect(rawTokenField()?.value).toBe('synthetic-filtered-secret');
    });

    it('accepts exactly the definite statuses for each token request', async () => {
      running();
      vi.mocked(ApiService.get).mockImplementation(async (path) =>
        ok(path === '/mcp/settings' ? current : { tokens: [tokenInfo] }),
      );
      vi.mocked(ApiService.post).mockResolvedValue({ success: false, error: 'Rejected' });
      const w = await panel();
      await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
      await w.get('[data-testid="mcp-create"]').trigger('click');
      await flushPromises();
      await w.get('[data-testid="mcp-token-agent-1"] button').trigger('click');
      document.querySelector<HTMLButtonElement>('[data-testid="mcp-confirm-revoke"]')!.click();
      await flushPromises();
      const statuses = [200, 204, 299, 300, 400, 401, 403, 404, 409, 429, 500, 502, 503, 504];
      const accepted = (path: string) => {
        const call = vi.mocked(ApiService.post).mock.calls.find(([called]) => called === path)!;
        return statuses.filter((status) => call[2]!.validateStatus!(status));
      };
      expect(accepted('/mcp/create_token')).toEqual([200, 204, 299, 400, 403, 409]);
      expect(accepted('/mcp/revoke_token')).toEqual([200, 204, 299, 400, 403]);
    });

    it.each([
      [400, 'invalid_request', 'Provide the id of the token to revoke.'],
      [403, 'owner_session_required', 'Log in to the WebUI to manage MCP.'],
    ])(
      'shows the %i %s revocation rejection without re-reading the token list',
      async (status, error_code, error) => {
        vi.mocked(ApiService.get).mockImplementation(async (path) =>
          ok(path === '/mcp/settings' ? current : { tokens: [tokenInfo] }),
        );
        respondWithStatus(status, { success: false, error, error_code });
        const w = await panel();
        const reads = vi.mocked(ApiService.get).mock.calls.length;
        await w.get('[data-testid="mcp-token-agent-1"] button').trigger('click');
        document.querySelector<HTMLButtonElement>('[data-testid="mcp-confirm-revoke"]')!.click();
        await flushPromises();
        expect(w.text()).toContain(error);
        expect(w.text()).not.toContain('could not be confirmed');
        expect(w.text()).not.toContain('Token revoked.');
        expect(w.find('[data-testid="mcp-token-agent-1"]').exists()).toBe(true);
        expect(document.querySelector('[data-testid="mcp-confirm-revoke"]')).toBeNull();
        expect(ApiService.post).toHaveBeenCalledTimes(1);
        expect(vi.mocked(ApiService.get).mock.calls).toHaveLength(reads);
      },
    );

    it.each([409, 500, 503])(
      'keeps a %i revocation response on the unconfirmed path',
      async (status) => {
        vi.mocked(ApiService.get).mockImplementation(async (path) =>
          ok(path === '/mcp/settings' ? current : { tokens: [tokenInfo] }),
        );
        respondWithStatus(status, { success: false, error: 'Token storage is unavailable.' });
        const w = await panel();
        await w.get('[data-testid="mcp-token-agent-1"] button').trigger('click');
        document.querySelector<HTMLButtonElement>('[data-testid="mcp-confirm-revoke"]')!.click();
        await flushPromises();
        expect(w.text()).toContain('Revocation could not be confirmed');
        expect(w.text()).not.toContain('Token storage is unavailable.');
        expect(ApiService.post).toHaveBeenCalledTimes(1);
      },
    );
  });

  describe('token names counted in Unicode code points', () => {
    const emoji = '\u{1F6F0}'; // One astral code point: two UTF-16 code units.

    it('lists and revokes an API-created token whose name exceeds 128 UTF-16 code units', async () => {
      const name = emoji.repeat(65);
      expect(name.length).toBe(130);
      expect(Array.from(name)).toHaveLength(65);
      let listReads = 0;
      vi.mocked(ApiService.get).mockImplementation(async (path) => {
        if (path === '/mcp/settings') return ok(current);
        return ok({ tokens: ++listReads === 1 ? [{ ...tokenInfo, name }, writableTokenInfo] : [] });
      });
      vi.mocked(ApiService.post).mockResolvedValue(ok({ revoked: true }));
      const w = await panel();
      expect(w.text()).not.toContain('Token metadata could not be verified');
      expect(w.get('[data-testid="mcp-token-agent-1"]').text()).toContain(name);
      expect(w.find('[data-testid="mcp-token-agent-2"]').exists()).toBe(true);
      await w.get('[data-testid="mcp-token-agent-1"] button').trigger('click');
      expect(document.querySelector('[aria-labelledby="mcp-revoke-title"]')?.textContent).toContain(
        name,
      );
      document.querySelector<HTMLButtonElement>('[data-testid="mcp-confirm-revoke"]')!.click();
      await flushPromises();
      expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
        '/mcp/revoke_token',
        { id: 'agent-1' },
        keepsRejections,
      );
      expect(w.text()).toContain('Token revoked.');
    });

    it.each([
      ['128 astral code points', emoji.repeat(128), true],
      ['129 astral code points', emoji.repeat(129), false],
      ['129 BMP characters', 'a'.repeat(129), false],
      ['mixed 127 BMP + 1 astral', 'a'.repeat(127) + emoji, true],
      ['mixed 128 BMP + 1 astral', 'a'.repeat(128) + emoji, false],
    ])('validates a listed name of %s by code points', async (_label, name, valid) => {
      vi.mocked(ApiService.get).mockImplementation(async (path) =>
        ok(path === '/mcp/settings' ? current : { tokens: [{ ...tokenInfo, name }] }),
      );
      const w = await panel();
      expect(w.find('[data-testid="mcp-token-agent-1"]').exists()).toBe(valid);
      expect(w.text().includes('Token metadata could not be verified')).toBe(!valid);
    });

    it.each([65, 128])(
      'creates and reveals a token named with %i astral code points',
      async (count) => {
        running();
        const name = emoji.repeat(count);
        vi.mocked(ApiService.post).mockResolvedValue(
          ok({ token: 'synthetic-astral-secret', token_info: { ...tokenInfo, name } }),
        );
        const w = await panel();
        await w.get('[data-testid="mcp-token-name"]').setValue(`  ${name}  `);
        expect(w.find('[data-testid="mcp-token-name-limit"]').exists()).toBe(false);
        expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeUndefined();
        await w.get('[data-testid="mcp-create"]').trigger('click');
        await flushPromises();
        expect(ApiService.post).toHaveBeenCalledExactlyOnceWith(
          '/mcp/create_token',
          { name, expires_days: 365, access: 'read_only' },
          keepsRejections,
        );
        expect(rawTokenField()?.value).toBe('synthetic-astral-secret');
        expect(w.text()).not.toContain('may have been created');
      },
    );

    it.each([
      ['129 astral code points', emoji.repeat(129)],
      ['129 BMP characters', 'a'.repeat(129)],
    ])('explains and blocks creation for a name of %s', async (_label, name) => {
      running();
      const w = await panel();
      await w.get('[data-testid="mcp-token-name"]').setValue(name);
      expect(w.get('[data-testid="mcp-token-name-limit"]').text()).toContain(
        'at most 128 characters',
      );
      expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();
      await w.get('[data-testid="mcp-create"]').trigger('click');
      expect(ApiService.post).not.toHaveBeenCalled();
      // Surrounding whitespace is trimmed before the limit applies, as in the request.
      await w.get('[data-testid="mcp-token-name"]').setValue(`  ${'a'.repeat(128)}  `);
      expect(w.find('[data-testid="mcp-token-name-limit"]').exists()).toBe(false);
      expect(w.get('[data-testid="mcp-create"]').attributes('disabled')).toBeUndefined();
    });
  });

  describe('canonicalized bind address readback', () => {
    async function saveHost(submitted: string, stored: string, readback = stored) {
      running();
      current.settings.public_url = '';
      let settingsReads = 0;
      vi.mocked(ApiService.get).mockImplementation(async (path) => {
        if (path !== '/mcp/settings') return ok({ tokens: [] });
        return ok(
          ++settingsReads === 1
            ? current
            : { ...current, settings: settings({ ...current.settings, host: readback }) },
        );
      });
      vi.mocked(ApiService.post).mockResolvedValue(
        ok({ ...current, settings: settings({ ...current.settings, host: stored }), saved: true }),
      );
      const w = await panel();
      await w.get('[data-testid="mcp-edit"]').trigger('click');
      await w.get('[data-testid="mcp-host"]').setValue(submitted);
      await w.get('[data-testid="mcp-save"]').trigger('click');
      await flushPromises();
      // The operator's spelling is sent untouched; only the comparison is canonical.
      expect(vi.mocked(ApiService.post).mock.calls[0][1]).toEqual({
        host: submitted,
        public_url: '',
      });
      return w;
    }

    it.each([
      ['LOCALHOST', 'localhost'],
      ['Repeater.LAN', 'repeater.lan'],
      ['0:0:0:0:0:0:0:1', '::1'],
      ['0000:0000:0000:0000:0000:0000:0000:0001', '::1'],
      ['FD00:0:0:0:0:0:0:42', 'fd00::42'],
      ['fd00:0000::0042', 'fd00::42'],
      ['2001:DB8:0:0:1:0:0:1', '2001:db8::1:0:0:1'],
      // Python renders IPv4-mapped addresses as hex before 3.13 and dotted from 3.13.
      ['::FFFF:192.168.1.5', '::ffff:c0a8:105'],
      ['::FFFF:192.168.1.5', '::ffff:192.168.1.5'],
      ['192.168.1.50', '192.168.1.50'],
    ])('confirms %s saved as its canonical form %s', async (submitted, stored) => {
      const w = await saveHost(submitted, stored);
      expect(w.text()).toContain('Connection saved.');
      expect(w.text()).not.toContain('may have been saved');
      expect(w.find('[data-testid="mcp-save"]').exists()).toBe(false);
      expect(w.get('[data-testid="mcp-bind-address"]').text()).toContain(stored);
      await w.get('[data-testid="mcp-edit"]').trigger('click');
      expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe(stored);
    });

    it.each([
      ['LOCALHOST', 'otherhost'],
      ['localhost', 'localhost.'],
      ['0:0:0:0:0:0:0:1', '::2'],
      ['fd00::42', 'fd00::4:2'],
      ['192.168.1.50', '192.168.1.5'],
      ['::1', '0.0.0.1'],
    ])('does not confirm %s when the save response stored %s', async (submitted, stored) => {
      const w = await saveHost(submitted, stored);
      expect(w.text()).not.toContain('Connection saved.');
      expect(w.text()).toContain('may have been saved');
      expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe(submitted);
    });

    it('does not confirm a canonical save response whose fresh readback differs', async () => {
      const w = await saveHost('LOCALHOST', 'localhost', '0.0.0.0');
      expect(w.text()).not.toContain('Connection saved.');
      expect(w.text()).toContain('could not be verified');
      expect(w.get<HTMLInputElement>('[data-testid="mcp-host"]').element.value).toBe('LOCALHOST');
    });
  });

  describe('owner session ending while a raw token is issued or shown', () => {
    async function reveal(secret: string) {
      running();
      vi.mocked(ApiService.post).mockResolvedValue(ok({ token: secret, token_info: tokenInfo }));
      const w = await panel();
      await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
      await w.get('[data-testid="mcp-create"]').trigger('click');
      await flushPromises();
      expect(rawTokenField()?.value).toBe(secret);
      return w;
    }
    async function pendingCreation() {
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
      return {
        w,
        respond: async (secret: string) => {
          resolve(ok({ token: secret, token_info: tokenInfo }));
          await flushPromises();
        },
      };
    }
    function expectNoTrace(w: VueWrapper, secret: string) {
      expect(rawTokenField()).toBeNull();
      expect(document.querySelector('[aria-labelledby="mcp-token-title"]')).toBeNull();
      expect(document.body.innerHTML).not.toContain(secret);
      expect(w.text()).toContain('Your WebUI session ended');
      expect(w.text()).toContain('revoke the new token');
    }

    it('hides a revealed token when another tab logs out', async () => {
      const w = await reveal('synthetic-logout-secret');
      storageEvent(null);
      await flushPromises();
      expectNoTrace(w, 'synthetic-logout-secret');
    });

    it('hides a revealed token when another tab clears all storage', async () => {
      const w = await reveal('synthetic-cleared-secret');
      localStorage.removeItem(SESSION_KEY);
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
      await flushPromises();
      expectNoTrace(w, 'synthetic-cleared-secret');
    });

    it('keeps a revealed token through unrelated storage changes and a token refresh', async () => {
      const w = await reveal('synthetic-kept-secret');
      window.dispatchEvent(new StorageEvent('storage', { key: 'theme', newValue: 'dark' }));
      storageEvent(sessionJwt(7200));
      await flushPromises();
      expect(rawTokenField()?.value).toBe('synthetic-kept-secret');
      expect(w.text()).not.toContain('Your WebUI session ended');
    });

    it('does not copy a token after the session ended without a storage event', async () => {
      const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
      const w = await reveal('synthetic-uncopied-secret');
      localStorage.removeItem(SESSION_KEY);
      document.querySelector<HTMLButtonElement>('[data-testid="mcp-copy-token"]')!.click();
      await flushPromises();
      expect(writeText).not.toHaveBeenCalled();
      expectNoTrace(w, 'synthetic-uncopied-secret');
    });

    it('still copies the token while the session is active', async () => {
      const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
      await reveal('synthetic-copied-secret');
      document.querySelector<HTMLButtonElement>('[data-testid="mcp-copy-token"]')!.click();
      await flushPromises();
      expect(writeText).toHaveBeenCalledExactlyOnceWith('synthetic-copied-secret');
      expect(rawTokenField()?.value).toBe('synthetic-copied-secret');
    });

    it('hides a revealed token once the session expires on its own', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const w = await reveal('synthetic-expired-secret');
      vi.advanceTimersByTime(5000);
      await flushPromises();
      expect(rawTokenField()?.value).toBe('synthetic-expired-secret');
      localStorage.setItem(SESSION_KEY, sessionJwt(-60));
      vi.advanceTimersByTime(1000);
      await flushPromises();
      expectNoTrace(w, 'synthetic-expired-secret');
      expect(vi.getTimerCount()).toBe(0);
    });

    it('stops watching the session once the token is dismissed or the panel unmounts', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const removeListener = vi.spyOn(window, 'removeEventListener');
      const w = await reveal('synthetic-dismissed-secret');
      expect(vi.getTimerCount()).toBe(1);
      document.querySelector<HTMLButtonElement>('[data-testid="mcp-dismiss-token"]')!.click();
      await flushPromises();
      expect(vi.getTimerCount()).toBe(0);
      expect(w.text()).not.toContain('Your WebUI session ended');
      w.unmount();
      expect(removeListener).toHaveBeenCalledWith('storage', expect.any(Function));
      storageEvent(null);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('discards an in-flight issuance when another tab logs out before it returns', async () => {
      const { w, respond } = await pendingCreation();
      storageEvent(null);
      await respond('synthetic-inflight-secret');
      expectNoTrace(w, 'synthetic-inflight-secret');
      expect(ApiService.post).toHaveBeenCalledTimes(1);
    });

    it('discards an in-flight issuance even if a new session started before it returns', async () => {
      const { w, respond } = await pendingCreation();
      storageEvent(null);
      storageEvent(sessionJwt());
      await respond('synthetic-relogin-secret');
      expectNoTrace(w, 'synthetic-relogin-secret');
    });

    it.each<[string | null, boolean]>([
      [SESSION_KEY, false],
      [SESSION_KEY, true],
      [null, false],
      [null, true],
    ])(
      'honors queued session removal %s after re-login (already shown: %s)',
      async (key, shown) => {
        const secret = 'synthetic-queued-session-secret';
        const pending = shown ? null : await pendingCreation();
        const w = pending ? pending.w : await reveal(secret);
        const prior = localStorage.getItem(SESSION_KEY);
        // Other-tab storage writes can finish before this tab handles either event.
        localStorage.removeItem(SESSION_KEY);
        localStorage.setItem(SESSION_KEY, sessionJwt(7200));
        window.dispatchEvent(
          new StorageEvent('storage', {
            key,
            oldValue: key === null ? null : prior,
            newValue: null,
          }),
        );
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: SESSION_KEY,
            oldValue: null,
            newValue: localStorage.getItem(SESSION_KEY),
          }),
        );
        if (pending) await pending.respond(secret);
        else await flushPromises();
        expectNoTrace(w, secret);
        expect(ApiService.post).toHaveBeenCalledTimes(1);
      },
    );

    it('discards an in-flight issuance when the session expired before it returns', async () => {
      const { w, respond } = await pendingCreation();
      localStorage.setItem(SESSION_KEY, sessionJwt(-60));
      await respond('synthetic-late-expiry-secret');
      expectNoTrace(w, 'synthetic-late-expiry-secret');
    });

    it('reports the backend rejection, not a hidden token, when the request itself was refused', async () => {
      running();
      respondWithStatus(403, {
        success: false,
        error: 'Log in to the WebUI to manage MCP.',
        error_code: 'owner_session_required',
      });
      const w = await panel();
      await w.get('[data-testid="mcp-token-name"]').setValue('Desk agent');
      storageEvent(null);
      await w.get('[data-testid="mcp-create"]').trigger('click');
      await flushPromises();
      expect(w.text()).toContain('Log in to the WebUI to manage MCP.');
      expect(w.text()).not.toContain('Your WebUI session ended');
      expect(rawTokenField()).toBeNull();
    });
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
  });
});
