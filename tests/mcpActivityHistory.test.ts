import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import MCPSettings from '@/components/configuration/MCPSettings.vue';
import MCPActivityHistory from '@/components/configuration/MCPActivityHistory.vue';
import Spinner from '@/components/ui/Spinner.vue';
import ApiService from '@/utils/api';
import type { ApiResponse } from '@/utils/api';
import type { MCPActivityEntry } from '@/generated/openapi';
import producerResponse from './fixtures/mcpActivity.json';

vi.mock('@/utils/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

// First positive fixture: actual native SDK mutations/RO denial -> ActivityStore ->
// owner CherryPy GET, captured by test_mcp_activity_ui_contract.py. JSON values/envelope are unchanged.
const wrappers: VueWrapper[] = [];
const hosts: HTMLElement[] = [];
const activityReads = () =>
  vi.mocked(ApiService.get).mock.calls.filter(([path]) => path.startsWith('/mcp/activity'));
const rows = (wrapper: VueWrapper) => wrapper.findAll('li[data-testid^="mcp-activity-"]');
const page = (newestId: number, count = 20, more = true) => ({
  success: true,
  data: {
    entries: Array.from({ length: count }, (_, index) => ({
      ...producerResponse.data.entries[0],
      id: newestId - index,
    })),
    has_more: more,
    next_before_id: more ? newestId - count + 1 : null,
  },
});

function historyPanel(attachTo?: HTMLElement) {
  const wrapper = mount(MCPActivityHistory, { attachTo });
  wrappers.push(wrapper);
  return wrapper;
}

async function setOpen(wrapper: VueWrapper, open = true) {
  const details = wrapper.get<HTMLDetailsElement>('[data-testid="mcp-activity-history"]');
  details.element.open = open;
  await details.trigger('toggle');
  await flushPromises();
}

async function settingsPanel() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: MCPSettings }],
  });
  await router.push('/');
  const wrapper = mount({ template: '<router-view />' }, { global: { plugins: [router] } });
  wrappers.push(wrapper);
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(ApiService.get).mockImplementation(async (path) => {
    if (path.startsWith('/mcp/activity')) return structuredClone(producerResponse);
    if (path === '/mcp/tokens') return { success: true, data: { tokens: [] } };
    return {
      success: true,
      data: {
        settings: {
          enabled: true,
          host: '0.0.0.0',
          public_url: '',
          permissions: { monitoring: true },
        },
        runtime: {
          state: 'failed',
          reason: 'Synthetic listener failure.',
          effective_endpoint: null,
          restart_required: true,
        },
      },
    };
  });
});

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
});

describe('owner MCP activity history', () => {
  it('uses the existing accessible status pills and error notice', async () => {
    const wrapper = historyPanel();
    await setOpen(wrapper);
    for (const [id, expected] of [
      [5, 'pill-red'],
      [4, 'pill-amber'],
      [3, 'pill-amber'],
      [2, 'pill-amber'],
      [1, 'pill-green'],
    ] as const) {
      expect(wrapper.get(`[data-testid="mcp-activity-${id}"] span`).classes()).toContain(expected);
    }
    expect(wrapper.get('[data-testid="mcp-activity-2"] .text-badge-amber-text').text()).toBe(
      'Restart required.',
    );
    vi.mocked(ApiService.get).mockRejectedValue(new Error('synthetic retrieval failure'));
    await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-testid="mcp-activity-error"]').classes()).toContain('notice-error');
  });

  it('loads the real producer page only on first opening, including fractional Unix seconds', async () => {
    const wrapper = await settingsPanel();
    expect(activityReads()).toHaveLength(0);
    const card = wrapper.get<HTMLDetailsElement>('[data-testid="mcp-activity-history"]');
    expect(card.element.open).toBe(false);
    expect(card.get('summary').text()).toContain('Agent activity');
    expect(wrapper.get('[data-testid="mcp-create"]').attributes('disabled')).toBeDefined();

    await setOpen(wrapper);
    expect(activityReads().map(([path]) => path)).toEqual(['/mcp/activity?limit=20']);
    expect(rows(wrapper).map((row) => row.attributes('data-testid'))).toEqual(
      producerResponse.data.entries.map((entry) => `mcp-activity-${entry.id}`),
    );
    for (const entry of producerResponse.data.entries) {
      const row = wrapper.get(`[data-testid="mcp-activity-${entry.id}"]`);
      expect(row.text()).toContain(entry.actor_name);
      expect(row.text()).toContain(entry.actor_id);
      expect(row.text()).toContain(entry.targets[0]);
      expect(row.text()).toContain(entry.summary[0]);
      expect(row.findAll('time').map((time) => time.attributes('datetime'))).toEqual([
        new Date(entry.created_at * 1000).toISOString(),
        new Date(entry.updated_at * 1000).toISOString(),
      ]);
      expect(row.get('time').text()).toBe(new Date(entry.created_at * 1000).toLocaleString());
    }
    expect(card.text()).toContain('Monitoring reads are not recorded');
    await setOpen(wrapper, false);
    await setOpen(wrapper);
    expect(activityReads()).toHaveLength(1);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('distinguishes saved, applied, scheduled and unknown native outcomes without implying completion', async () => {
    const wrapper = historyPanel();
    await setOpen(wrapper);
    const text = (id: number) => wrapper.get(`[data-testid="mcp-activity-${id}"]`).text();
    expect(text(5)).toContain('Change repeater mode');
    expect(text(5)).toContain('Rejected');
    expect(text(5)).toContain('This agent did not have permission');
    expect(text(4)).toContain('Restart repeater');
    expect(text(4)).toContain('Scheduled, not completed');
    expect(text(4)).toContain('Saved: Unknown');
    expect(text(4)).toContain('Applied: Unknown');
    expect(text(4)).not.toContain('Restart completed');
    expect(text(3)).toContain('Send advert');
    expect(text(3)).toContain('Outcome unknown');
    expect(text(3)).toContain('do not retry blindly');
    expect(text(2)).toContain('Change radio settings');
    expect(text(2)).toContain('Saved');
    expect(text(2)).toContain('Restart required');
    expect(text(2)).toContain('not proof of running state');
    expect(text(1)).toContain('Applied to the running repeater');
    expect(text(1)).toContain('Saved: Yes');
    expect(text(1)).toContain('Applied: Yes');
    expect(text(1)).toContain('Scheduled: No');
  });

  it('labels the remaining native actions and separates local acceptance from failure', async () => {
    const entries: MCPActivityEntry[] = [
      {
        ...producerResponse.data.entries[0],
        id: 3,
        tool: 'update_repeater_settings',
        status: 'accepted',
        saved: null,
        applied: false,
        error_code: null,
      },
      {
        ...producerResponse.data.entries[0],
        id: 2,
        tool: 'set_duty_cycle',
        status: 'failed',
        error_code: '<img src=x onerror=alert(1)> raw internal exception',
      },
      {
        ...producerResponse.data.entries[0],
        id: 1,
        tool: 'apply_radio_changes',
        status: 'saved',
        saved: true,
        error_code: null,
      },
    ];
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: { entries, has_more: false, next_before_id: null },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(rows(wrapper)).toHaveLength(3);
    const accepted = wrapper.get('[data-testid="mcp-activity-3"]').text();
    expect(accepted).toContain('Change repeater settings');
    expect(accepted).toContain('Accepted locally');
    expect(accepted).toContain('remote delivery is not confirmed');
    const failed = wrapper.get('[data-testid="mcp-activity-2"]');
    expect(failed.text()).toContain('Change duty cycle');
    expect(failed.text()).toContain('Failed');
    expect(failed.text()).toContain('Inspect current state');
    expect(failed.text()).not.toContain(entries[1].error_code);
    expect(failed.find('img').exists()).toBe(false);
    expect(wrapper.get('[data-testid="mcp-activity-1"]').text()).toContain('Apply radio changes');
  });

  it('actually displays hostile actor names, IDs, targets and summaries literally', async () => {
    const hostile = {
      ...producerResponse.data.entries[0],
      actor_name: '<img src=x onerror=alert("actor")>',
      actor_id: '<svg onload=alert("id")>',
      targets: ['<script>alert("target")</script>'],
      summary: ['field:<img src=x onerror=alert("summary")>'],
    };
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: { entries: [hostile], has_more: false, next_before_id: null },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    const row = wrapper.get('[data-testid="mcp-activity-5"]');
    for (const literal of [
      hostile.actor_name,
      hostile.actor_id,
      ...hostile.targets,
      ...hostile.summary,
    ]) {
      expect(row.text()).toContain(literal);
    }
    expect(row.findAll('img, svg, script, [onerror], [onload]')).toHaveLength(0);
  });

  it('rejects an entire page with a malformed row rather than filtering it into verified history', async () => {
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: {
        ...producerResponse.data,
        entries: [producerResponse.data.entries[0], { ...producerResponse.data.entries[1], id: 0 }],
      },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(wrapper.get('[role="alert"]').text()).toContain(
      'Activity history could not be verified',
    );
    expect(rows(wrapper)).toHaveLength(0);
    expect(wrapper.text()).not.toContain('No agent control requests');
  });

  it('retains the last verified page on failed Refresh without retrying or exposing raw errors', async () => {
    const wrapper = historyPanel();
    await setOpen(wrapper);
    const verifiedRows = rows(wrapper).map((row) => row.text());
    vi.mocked(ApiService.get).mockRejectedValue(new Error('<img src=x> synthetic raw error'));
    await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('Activity history is unavailable');
    expect(wrapper.text()).toContain('Showing the last verified page');
    expect(rows(wrapper).map((row) => row.text())).toEqual(verifiedRows);
    expect(wrapper.text()).not.toContain('synthetic raw error');
    expect(wrapper.text()).not.toContain('No agent control requests');
    await setOpen(wrapper, false);
    await setOpen(wrapper);
    expect(activityReads()).toHaveLength(2);

    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: {
        entries: [{ ...producerResponse.data.entries[0], id: 6 }],
        has_more: false,
        next_before_id: null,
      },
    });
    await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await flushPromises();
    expect(rows(wrapper)).toHaveLength(1);
    expect(wrapper.find('[data-testid="mcp-activity-6"]').exists()).toBe(true);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(activityReads()).toHaveLength(3);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('separates initial loading from a verified empty page', async () => {
    let resolve!: (value: Awaited<ReturnType<typeof ApiService.get>>) => void;
    vi.mocked(ApiService.get).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(wrapper.findComponent(Spinner).exists()).toBe(true);
    expect(wrapper.text()).toContain('Loading agent activity');
    expect(wrapper.text()).not.toContain('No agent control requests');
    expect(
      wrapper.get('[data-testid="mcp-activity-refresh"]').attributes('disabled'),
    ).toBeDefined();
    resolve({ success: true, data: { entries: [], has_more: false, next_before_id: null } });
    await flushPromises();
    expect(wrapper.findComponent(Spinner).exists()).toBe(false);
    expect(wrapper.text()).toContain('No agent control requests recorded');
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  it('loads exclusive older pages without accumulating rows, then Refresh returns to newest', async () => {
    let newest = 140;
    vi.mocked(ApiService.get).mockImplementation(async (path) => {
      const before = new URLSearchParams(path.split('?')[1]).get('before_id');
      return page(before === null ? newest : Number(before) - 1);
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(wrapper.text()).toContain('20 per page');
    expect(wrapper.text()).toContain('replaces the current page');
    for (let index = 0; index < 6; index++) {
      const expected = page(newest - index * 20).data.entries.map(
        (entry) => `mcp-activity-${entry.id}`,
      );
      expect(rows(wrapper).map((row) => row.attributes('data-testid'))).toEqual(expected);
      expect(rows(wrapper)).toHaveLength(20);
      if (index < 5) {
        await wrapper.get('[data-testid="mcp-activity-older"]').trigger('click');
        await flushPromises();
        expect(activityReads()[index + 1][0]).toBe(
          `/mcp/activity?limit=20&before_id=${newest - index * 20 - 19}`,
        );
      }
    }
    newest = 160;
    await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await flushPromises();
    expect(activityReads().slice(-1)[0]?.[0]).toBe('/mcp/activity?limit=20');
    expect(rows(wrapper)).toHaveLength(20);
    expect(rows(wrapper)[0].attributes('data-testid')).toBe('mcp-activity-160');
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'duplicate IDs', entries: [5, 5], more: false, cursor: null },
    { label: 'ascending IDs', entries: [4, 5], more: false, cursor: null },
    { label: 'missing continuation', entries: [5, 4], more: true, cursor: null },
    { label: 'unexpected continuation', entries: [5, 4], more: false, cursor: 4 },
    { label: 'cursor skips a row', entries: [5, 4], more: true, cursor: 3 },
    { label: 'cursor repeats newest', entries: [5, 4], more: true, cursor: 5 },
    { label: 'empty continuation', entries: [], more: true, cursor: 1 },
    { label: 'continuation below the smallest positive ID', entries: [1], more: true, cursor: 1 },
  ])(
    'rejects $label rather than trusting a corrupt pagination boundary',
    async ({ entries, more, cursor }) => {
      vi.mocked(ApiService.get).mockResolvedValue({
        success: true,
        data: {
          entries: entries.map((id) => ({ ...producerResponse.data.entries[0], id })),
          has_more: more,
          next_before_id: cursor,
        },
      });
      const wrapper = historyPanel();
      await setOpen(wrapper);
      expect(wrapper.get('[role="alert"]').text()).toContain(
        'Activity history could not be verified',
      );
      expect(rows(wrapper)).toHaveLength(0);
      expect(wrapper.text()).not.toContain('No agent control requests');
    },
  );

  it.each([9, 11])(
    'retains the verified page when an older page repeats or advances ID %i',
    async (id) => {
      vi.mocked(ApiService.get).mockResolvedValueOnce(page(10, 2));
      const wrapper = historyPanel();
      await setOpen(wrapper);
      vi.mocked(ApiService.get).mockResolvedValue({
        success: true,
        data: {
          entries: [{ ...producerResponse.data.entries[0], id }],
          has_more: false,
          next_before_id: null,
        },
      });
      await wrapper.get('[data-testid="mcp-activity-older"]').trigger('click');
      await flushPromises();
      expect(activityReads().slice(-1)[0]?.[0]).toBe('/mcp/activity?limit=20&before_id=9');
      expect(rows(wrapper).map((row) => row.attributes('data-testid'))).toEqual([
        'mcp-activity-10',
        'mcp-activity-9',
      ]);
      expect(wrapper.get('[role="alert"]').text()).toContain('Showing the last verified page');
      expect(activityReads()).toHaveLength(2);
    },
  );

  it('serializes repeated expansion and explicit read actions while a request is pending', async () => {
    let resolve!: (value: Awaited<ReturnType<typeof ApiService.get>>) => void;
    vi.mocked(ApiService.get).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const wrapper = historyPanel();
    await setOpen(wrapper);
    for (let index = 0; index < 3; index++) {
      await setOpen(wrapper, false);
      await setOpen(wrapper);
      await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    }
    expect(activityReads()).toHaveLength(1);
    expect(
      wrapper.get('[data-testid="mcp-activity-refresh"]').attributes('disabled'),
    ).toBeDefined();
    resolve(page(10, 2));
    await flushPromises();
    await wrapper.get('[data-testid="mcp-activity-older"]').trigger('click');
    await wrapper.get('[data-testid="mcp-activity-older"]').trigger('click');
    await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await setOpen(wrapper, false);
    await setOpen(wrapper);
    expect(activityReads()).toHaveLength(2);
    expect(wrapper.get('[data-testid="mcp-activity-older"]').attributes('disabled')).toBeDefined();
    resolve(page(8, 2, false));
    await flushPromises();
    expect(wrapper.find('[data-testid="mcp-activity-older"]').exists()).toBe(false);
    expect(intervals).not.toHaveBeenCalled();
  });

  it('aborts its read on unmount and does not consume a late result after another card mounts', async () => {
    let resolve!: (value: Awaited<ReturnType<typeof ApiService.get>>) => void;
    vi.mocked(ApiService.get).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const wrapper = historyPanel(host);
    await setOpen(wrapper);
    const signal = activityReads()[0][2]?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);
    wrapper.unmount();
    expect(signal?.aborted).toBe(true);
    expect(host.textContent).toBe('');

    vi.mocked(ApiService.get).mockResolvedValue(page(6, 1, false));
    const next = historyPanel(host);
    await setOpen(next);
    const readLateResult = vi.fn(() => true);
    resolve({
      get success() {
        return readLateResult();
      },
      data: producerResponse.data,
    });
    await flushPromises();
    expect(readLateResult).not.toHaveBeenCalled();
    expect(rows(next).map((row) => row.attributes('data-testid'))).toEqual(['mcp-activity-6']);
    expect(next.find('[role="alert"]').exists()).toBe(false);
    expect(activityReads()).toHaveLength(2);
  });

  // Boundary coverage for the producer-shaped parser (not separate historical REDs).
  it.each([
    { label: 'string ID', patch: { id: '5' } },
    { label: 'negative ID', patch: { id: -1 } },
    { label: 'fractional ID', patch: { id: 1.5 } },
    { label: 'unsafe ID', patch: { id: Number.MAX_SAFE_INTEGER + 1 } },
    { label: 'string creation time', patch: { created_at: '1796535170.6206937' } },
    { label: 'missing creation time', patch: { created_at: undefined } },
    { label: 'null creation time', patch: { created_at: null } },
    { label: 'negative creation time', patch: { created_at: -1 } },
    { label: 'NaN creation time', patch: { created_at: NaN } },
    { label: 'infinite creation time', patch: { created_at: Infinity } },
    { label: 'out-of-range creation time', patch: { created_at: 1e20 } },
    { label: 'string update time', patch: { updated_at: '1796535170.6394794' } },
    { label: 'missing update time', patch: { updated_at: undefined } },
    { label: 'infinite update time', patch: { updated_at: -Infinity } },
    { label: 'out-of-range update time', patch: { updated_at: 1e20 } },
    { label: 'empty actor ID', patch: { actor_id: '' } },
    { label: 'numeric actor ID', patch: { actor_id: 5 } },
    { label: 'oversized actor ID', patch: { actor_id: 'x'.repeat(129) } },
    { label: 'missing actor name', patch: { actor_name: undefined } },
    { label: 'oversized actor name', patch: { actor_name: 'x'.repeat(129) } },
    { label: 'read-only tool', patch: { tool: 'get_repeater_status' } },
    { label: 'prototype tool', patch: { tool: 'constructor' } },
    { label: 'missing tool', patch: { tool: undefined } },
    { label: 'null targets', patch: { targets: null } },
    { label: 'non-array targets', patch: { targets: 'repeater' } },
    { label: 'oversized target array', patch: { targets: Array(33).fill('radio0') } },
    { label: 'non-string target', patch: { targets: [5] } },
    { label: 'oversized target', patch: { targets: ['x'.repeat(129)] } },
    { label: 'empty target', patch: { targets: [''] } },
    { label: 'null summary', patch: { summary: null } },
    { label: 'oversized summary array', patch: { summary: Array(33).fill('field:tx_power') } },
    { label: 'non-string summary', patch: { summary: [{}] } },
    { label: 'oversized summary item', patch: { summary: ['x'.repeat(129)] } },
    { label: 'unknown status', patch: { status: 'completed' } },
    { label: 'prototype status', patch: { status: '__proto__' } },
    { label: 'missing status', patch: { status: undefined } },
    { label: 'string saved flag', patch: { saved: 'false' } },
    { label: 'missing saved flag', patch: { saved: undefined } },
    { label: 'numeric applied flag', patch: { applied: 0 } },
    { label: 'missing applied flag', patch: { applied: undefined } },
    { label: 'string scheduled flag', patch: { scheduled: 'true' } },
    { label: 'missing scheduled flag', patch: { scheduled: undefined } },
    { label: 'null restart flag', patch: { restart_required: null } },
    { label: 'string restart flag', patch: { restart_required: 'false' } },
    { label: 'missing error code', patch: { error_code: undefined } },
    { label: 'non-string error code', patch: { error_code: {} } },
    { label: 'oversized error code', patch: { error_code: 'x'.repeat(129) } },
  ])('rejects $label without coercion, dropped rows or raw diagnostics', async ({ patch }) => {
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: {
        entries: [{ ...producerResponse.data.entries[0], ...patch }],
        has_more: false,
        next_before_id: null,
      },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(wrapper.get('[role="alert"]').text()).toContain(
      'Activity history could not be verified',
    );
    expect(rows(wrapper)).toHaveLength(0);
    expect(wrapper.text()).not.toContain('No agent control requests');
    expect(wrapper.text()).not.toContain('Invalid Date');
  });

  it.each([
    { label: 'missing data', response: { success: true } },
    { label: 'null data', response: { success: true, data: null } },
    { label: 'string success', response: { ...producerResponse, success: 'true' } },
    { label: 'missing success', response: { data: producerResponse.data } },
    {
      label: 'missing entries',
      response: { success: true, data: { has_more: false, next_before_id: null } },
    },
    {
      label: 'non-array entries',
      response: { success: true, data: { ...producerResponse.data, entries: {} } },
    },
    {
      label: 'null row',
      response: { success: true, data: { ...producerResponse.data, entries: [null] } },
    },
    { label: 'oversized requested page', response: page(100, 21, false) },
    {
      label: 'missing has_more',
      response: { success: true, data: { ...producerResponse.data, has_more: undefined } },
    },
    {
      label: 'non-boolean has_more',
      response: { success: true, data: { ...producerResponse.data, has_more: 'false' } },
    },
    {
      label: 'missing cursor',
      response: { success: true, data: { ...producerResponse.data, next_before_id: undefined } },
    },
    {
      label: 'unsafe cursor',
      response: {
        success: true,
        data: {
          ...producerResponse.data,
          has_more: true,
          next_before_id: Number.MAX_SAFE_INTEGER + 1,
        },
      },
    },
  ])('retains a verified page after Refresh returns $label', async ({ response }) => {
    const wrapper = historyPanel();
    await setOpen(wrapper);
    const verified = rows(wrapper).map((row) => row.text());
    // Deliberately malformed HTTP data must cross the nominal API type boundary.
    vi.mocked(ApiService.get).mockResolvedValue(response as unknown as ApiResponse<unknown>);
    await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('Showing the last verified page');
    expect(rows(wrapper).map((row) => row.text())).toEqual(verified);
    expect(wrapper.text()).not.toContain('No agent control requests');
    expect(activityReads()).toHaveLength(2);
  });

  it('accepts maximum producer-sized Unicode names and arrays without truncating literals', async () => {
    const entry = {
      ...producerResponse.data.entries[0],
      actor_name: '🛰'.repeat(128),
      targets: Array(32).fill('r'.repeat(128)),
      summary: Array(32).fill('s'.repeat(128)),
    };
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: { entries: [entry], has_more: false, next_before_id: null },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(rows(wrapper)).toHaveLength(1);
    expect(rows(wrapper)[0].text()).toContain(entry.actor_name);
    expect(rows(wrapper)[0].text()).toContain(entry.targets.join(', '));
    expect(rows(wrapper)[0].text()).toContain(entry.summary.join(' · '));
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });
});
