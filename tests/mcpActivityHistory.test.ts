import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import MCPSettings from '@/components/configuration/MCPSettings.vue';
import MCPActivityHistory from '@/components/configuration/MCPActivityHistory.vue';
import Spinner from '@/components/ui/Spinner.vue';
import ApiService from '@/utils/api';
import type { ApiResponse } from '@/utils/api';
import type { MCPActivityEntry, MCPActivityResponse } from '@/generated/openapi';
import producerJson from './fixtures/mcpActivity.json';
import bufferedProducerJson from './fixtures/mcpBufferedActivity.json';

vi.mock('@/utils/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

// First positive fixture: actual native SDK reads, controls and protocol/denial -> ActivityStore ->
// owner CherryPy GET, captured by test_mcp_activity_ui_contract.py. JSON values/envelope are unchanged.
const producerResponse = producerJson as MCPActivityResponse;
function producerEntry(tool: MCPActivityEntry['tool'], status?: MCPActivityEntry['status']) {
  const entry = producerResponse.data.entries.find(
    (entry) => entry.tool === tool && (status === undefined || entry.status === status),
  );
  if (!entry) throw new Error(`Missing producer row: ${tool}/${status}`);
  return entry;
}
const controlEntry = producerEntry('set_repeater_mode', 'applied');
const wrappers: VueWrapper[] = [];
const hosts: HTMLElement[] = [];
const activityReads = () =>
  vi.mocked(ApiService.get).mock.calls.filter(([path]) => path.startsWith('/mcp/activity'));
const rows = (wrapper: VueWrapper) => wrapper.findAll('li[data-testid^="mcp-activity-"]');
const page = (newestId: number, count = 20, more = true) => ({
  success: true,
  data: {
    ...producerResponse.data,
    entries: Array.from({ length: count }, (_, index) => ({
      ...controlEntry,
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
  const bufferedHealth = (generation = 'synthetic-generation') => ({
    ...producerResponse.data.recording,
    available: true,
    buffered: true,
    pending_requests: 1,
    flush_interval_seconds: 30,
    oldest_pending_age_seconds: 0.5,
    failure_code: null,
    generation,
  });

  it('rejects malformed buffer health instead of showing an unverified page', async () => {
    vi.mocked(ApiService.get).mockResolvedValue({
      ...producerResponse,
      data: {
        ...producerResponse.data,
        recording: { ...bufferedHealth(), pending_requests: -1 },
      },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(rows(wrapper)).toHaveLength(0);
    expect(wrapper.get('[data-testid="mcp-activity-error"]').text()).toContain(
      'could not be verified',
    );
  });

  it('does not confirm no traffic while the producer reports pending requests', async () => {
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: {
        ...producerResponse.data,
        entries: [],
        recording: bufferedHealth(),
      },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(wrapper.text()).not.toContain('No MCP requests recorded.');
  });

  it('discards an older-page cursor when the buffer generation changed', async () => {
    vi.mocked(ApiService.get)
      .mockResolvedValueOnce({
        ...page(50),
        data: { ...page(50).data, recording: bufferedHealth('first') },
      })
      .mockResolvedValueOnce({
        ...page(30),
        data: { ...page(30).data, recording: bufferedHealth('second') },
      });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    await wrapper.get('[data-testid="mcp-activity-older"]').trigger('click');
    await flushPromises();
    expect(rows(wrapper)).toHaveLength(0);
    expect(wrapper.get('[data-testid="mcp-activity-error"]').text()).toContain('restarted');
    expect(wrapper.find('[data-testid="mcp-activity-older"]').exists()).toBe(false);
  });

  it('shows an individually buffered read and explains its unsaved power-loss window', async () => {
    vi.mocked(ApiService.get).mockResolvedValue(structuredClone(bufferedProducerJson));
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(rows(wrapper)).toHaveLength(1);
    expect(rows(wrapper)[0].text()).toContain('Completed');
    expect(rows(wrapper)[0].text()).toContain('Pending save');
    expect(wrapper.text()).toContain('30 seconds');
    expect(wrapper.text()).toContain('power loss');
    expect(wrapper.find('[data-testid="mcp-recording-warning"]').exists()).toBe(false);
  });

  it('renders the producer all-traffic tracer with verified and unverified identities', async () => {
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(rows(wrapper)).toHaveLength(11);
    expect(wrapper.find('[data-testid="mcp-activity-error"]').exists()).toBe(false);
    const read = wrapper.get('[data-testid="mcp-activity-9"]');
    expect(read.text()).toContain('Read repeater settings');
    expect(read.text()).toContain('Read');
    expect(read.text()).toContain('Completed');
    expect(read.text()).not.toContain('Saved:');
    expect(read.text()).not.toContain('Unknown');
    const protocol = wrapper.get('[data-testid="mcp-activity-10"]');
    expect(protocol.text()).toContain('List tools');
    expect(protocol.text()).toContain('Protocol');
    expect(protocol.text()).not.toContain('Applied:');
    const unverified = wrapper.get('[data-testid="mcp-activity-11"]');
    expect(unverified.text()).toContain('Unverified client');
    expect(unverified.get('[data-testid="mcp-actor-verification"]').classes()).toContain(
      'pill-amber',
    );
    expect(read.get('[data-testid="mcp-actor-verification"]').text()).toBe('Verified agent');
    expect(wrapper.text()).toContain('including monitoring reads');
    expect(wrapper.text()).not.toContain('Monitoring reads are not recorded');
  });

  it.each([
    ['get_repeater_status', 'read', 'Read repeater status'],
    ['get_repeater_settings', 'read', 'Read repeater settings'],
    ['get_radio_configuration', 'read', 'Read radio configuration'],
    ['preview_radio_changes', 'read', 'Preview radio changes'],
    ['get_radio_diagnostics', 'read', 'Read radio diagnostics'],
    ['get_radio_capabilities', 'read', 'Read radio capabilities'],
    ['get_sensor_readings', 'read', 'Read sensor readings'],
    ['get_neighbor_links', 'read', 'Read neighbor links'],
    ['query_packets', 'read', 'Query packet history'],
    ['get_traffic_summary', 'read', 'Read traffic summary'],
    ['set_repeater_mode', 'control', 'Change repeater mode'],
    ['update_repeater_settings', 'control', 'Change repeater settings'],
    ['update_radio_settings', 'control', 'Change radio settings'],
    ['set_duty_cycle', 'control', 'Change duty cycle'],
    ['send_advert', 'control', 'Send advert'],
    ['restart_repeater', 'control', 'Restart repeater'],
    ['apply_radio_changes', 'control', 'Apply radio changes'],
    ['mcp.discover', 'protocol', 'Discover server'],
    ['mcp.initialize', 'protocol', 'Initialize connection'],
    ['mcp.ping', 'protocol', 'Ping server'],
    ['mcp.tools_list', 'protocol', 'List tools'],
    ['mcp.resources_list', 'protocol', 'List resources'],
    ['mcp.resource_templates_list', 'protocol', 'List resource templates'],
    ['mcp.resources_read', 'protocol', 'Read resource'],
    ['mcp.resources_subscribe', 'protocol', 'Subscribe to resource'],
    ['mcp.resources_unsubscribe', 'protocol', 'Unsubscribe from resource'],
    ['mcp.prompts_list', 'protocol', 'List prompts'],
    ['mcp.prompts_get', 'protocol', 'Read prompt'],
    ['mcp.complete', 'protocol', 'Complete prompt or resource'],
    ['mcp.logging_level', 'protocol', 'Set logging level'],
    ['mcp.initialized', 'protocol', 'Initialization notification'],
    ['mcp.cancelled', 'protocol', 'Cancellation notification'],
    ['mcp.progress', 'protocol', 'Progress notification'],
    ['mcp.roots_changed', 'protocol', 'Roots changed notification'],
    ['mcp.unknown_tool', 'protocol', 'Unknown tool request'],
    ['mcp.unknown_method', 'protocol', 'Unknown method request'],
    ['mcp.invalid_request', 'protocol', 'Invalid request'],
    ['mcp.response', 'protocol', 'Client response'],
    ['http.get', 'transport', 'HTTP GET'],
    ['http.post', 'transport', 'HTTP POST'],
    ['http.head', 'transport', 'HTTP HEAD'],
    ['http.options', 'transport', 'HTTP OPTIONS'],
    ['http.delete', 'transport', 'HTTP DELETE'],
    ['http.put', 'transport', 'HTTP PUT'],
    ['http.patch', 'transport', 'HTTP PATCH'],
    ['http.trace', 'transport', 'HTTP TRACE'],
    ['http.connect', 'transport', 'HTTP CONNECT'],
    ['http.other', 'transport', 'Other HTTP request'],
  ] as const)('labels fixed operation %s as %s', async (tool, kind, label) => {
    const entry = {
      ...producerEntry('mcp.tools_list'),
      tool,
      kind,
      raw_body: 'PRIVATE_BODY',
      filters: 'PRIVATE_FILTER',
      result: 'PRIVATE_RESULT',
      credential: 'PRIVATE_CREDENTIAL',
    };
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: { ...producerResponse.data, entries: [entry] },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(rows(wrapper)).toHaveLength(1);
    expect(rows(wrapper)[0].text()).toContain(label);
    expect(rows(wrapper)[0].get('[data-testid="mcp-activity-kind"]').text().toLowerCase()).toBe(
      kind,
    );
    expect(rows(wrapper)[0].text()).toContain('Completed');
    expect(wrapper.text()).not.toContain('PRIVATE_');
    if (kind !== 'control') {
      expect(rows(wrapper)[0].text()).not.toMatch(/Saved:|Applied:|Scheduled:|Outcome unknown/);
    }
  });

  it('does not mistake an accepted notification for handler completion or remote delivery', async () => {
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: {
        ...producerResponse.data,
        entries: [
          { ...producerEntry('mcp.tools_list'), tool: 'mcp.initialized', status: 'accepted' },
        ],
      },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(rows(wrapper)[0].text()).toContain('Transport acknowledgment only');
    expect(rows(wrapper)[0].text()).toContain('handler completion is not confirmed');
    expect(rows(wrapper)[0].text()).not.toContain('Accepted locally');
    expect(rows(wrapper)[0].text()).not.toContain('Completed');
  });

  it('retains a verified grant label even when its text matches the unverified display name', async () => {
    const entry = { ...controlEntry, actor_name: 'Unverified client' };
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: { ...producerResponse.data, entries: [entry] },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(rows(wrapper)).toHaveLength(1);
    expect(rows(wrapper)[0].text()).toContain(entry.actor_name);
    expect(rows(wrapper)[0].text()).toContain(entry.actor_id);
    expect(rows(wrapper)[0].get('[data-testid="mcp-actor-verification"]').text()).toBe(
      'Verified agent',
    );
  });

  it.each([
    { available: false, unconfirmed_requests: 0 },
    { available: null, unconfirmed_requests: 0 },
    { available: true, unconfirmed_requests: 2 },
    { available: false, unconfirmed_requests: 2147483647 },
  ])(
    'warns instead of confirming no traffic with recording $available/$unconfirmed_requests',
    async (recording) => {
      vi.mocked(ApiService.get).mockResolvedValue({
        success: true,
        data: {
          ...producerResponse.data,
          entries: [],
          recording: { ...recording, basis: 'current-listener' },
        },
      });
      const wrapper = historyPanel();
      await setOpen(wrapper);
      const notice = wrapper.get('[data-testid="mcp-recording-warning"]');
      expect(notice.classes()).toContain('notice-warning');
      expect(notice.text()).toContain('listener');
      expect(wrapper.text()).not.toContain('No MCP requests recorded');
      expect(wrapper.find('[data-testid="mcp-activity-error"]').exists()).toBe(false);
      if (recording.unconfirmed_requests) {
        expect(notice.text()).toContain(String(recording.unconfirmed_requests));
        expect(notice.text()).toContain('missing or unfinished');
      }
    },
  );

  it('keeps the missing-request warning after recording recovers and clears it only on confirmed readback', async () => {
    const response = structuredClone(producerResponse);
    response.data.recording = {
      available: false,
      unconfirmed_requests: 2,
      basis: 'current-listener',
    };
    vi.mocked(ApiService.get).mockResolvedValue(response);
    const wrapper = historyPanel();
    await setOpen(wrapper);
    expect(rows(wrapper)).toHaveLength(11);
    response.data.recording.available = true;
    await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-testid="mcp-recording-warning"]').text()).toContain('2');
    vi.mocked(ApiService.get).mockRejectedValue(new Error('synthetic outage'));
    await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="mcp-recording-warning"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('last verified page');
    vi.mocked(ApiService.get).mockResolvedValue(producerResponse);
    await wrapper.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="mcp-recording-warning"]').exists()).toBe(false);
  });

  it.each([
    undefined,
    null,
    [],
    {},
    { available: 'true', unconfirmed_requests: 0, basis: 'current-listener' },
    { available: true, unconfirmed_requests: -1, basis: 'current-listener' },
    { available: true, unconfirmed_requests: 0.5, basis: 'current-listener' },
    { available: true, unconfirmed_requests: '0', basis: 'current-listener' },
    { available: true, unconfirmed_requests: NaN, basis: 'current-listener' },
    { available: true, unconfirmed_requests: Infinity, basis: 'current-listener' },
    { available: true, unconfirmed_requests: 2147483648, basis: 'current-listener' },
    { available: true, unconfirmed_requests: 0, basis: 'all-time' },
    { available: true, unconfirmed_requests: 0 },
    { available: true, basis: 'current-listener' },
    { unconfirmed_requests: 0, basis: 'current-listener' },
  ])('rejects malformed recording evidence %j even on an empty page', async (recording) => {
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: { ...producerResponse.data, entries: [], recording },
    });
    const initial = historyPanel();
    await setOpen(initial);
    expect(initial.get('[data-testid="mcp-activity-error"]').text()).toContain(
      'could not be verified',
    );
    expect(initial.text()).not.toContain('No MCP requests recorded');
    vi.mocked(ApiService.get).mockResolvedValueOnce(producerResponse);
    const retained = historyPanel();
    await setOpen(retained);
    await retained.get('[data-testid="mcp-activity-refresh"]').trigger('click');
    await flushPromises();
    expect(rows(retained)).toHaveLength(11);
    expect(retained.text()).toContain('last verified page');
  });

  it('uses the existing accessible status pills and error notice', async () => {
    const wrapper = historyPanel();
    await setOpen(wrapper);
    for (const [id, expected] of [
      [producerEntry('set_repeater_mode', 'rejected').id, 'pill-red'],
      [producerEntry('restart_repeater').id, 'pill-amber'],
      [producerEntry('send_advert').id, 'pill-amber'],
      [producerEntry('update_radio_settings').id, 'pill-amber'],
      [controlEntry.id, 'pill-green'],
    ] as const) {
      expect(wrapper.get(`[data-testid="mcp-activity-${id}"] span`).classes()).toContain(expected);
    }
    expect(wrapper.get('[data-testid="mcp-activity-4"] .text-badge-amber-text').text()).toBe(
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
      for (const literal of [...entry.targets, ...entry.summary])
        expect(row.text()).toContain(literal);
      expect(row.findAll('time').map((time) => time.attributes('datetime'))).toEqual([
        new Date(entry.created_at * 1000).toISOString(),
        new Date(entry.updated_at * 1000).toISOString(),
      ]);
      expect(row.get('time').text()).toBe(new Date(entry.created_at * 1000).toLocaleString());
    }
    expect(card.text()).toContain('including monitoring reads');
    await setOpen(wrapper, false);
    await setOpen(wrapper);
    expect(activityReads()).toHaveLength(1);
    expect(ApiService.post).not.toHaveBeenCalled();
  });

  it('distinguishes saved, applied, scheduled and unknown native outcomes without implying completion', async () => {
    const wrapper = historyPanel();
    await setOpen(wrapper);
    const text = (id: number) => wrapper.get(`[data-testid="mcp-activity-${id}"]`).text();
    const rejected = text(producerEntry('set_repeater_mode', 'rejected').id);
    expect(rejected).toContain('Change repeater mode');
    expect(rejected).toContain('Rejected');
    expect(rejected).toContain('This agent did not have permission');
    const scheduled = text(producerEntry('restart_repeater').id);
    expect(scheduled).toContain('Restart repeater');
    expect(scheduled).toContain('Scheduled, not completed');
    expect(scheduled).toContain('Saved: Unknown');
    expect(scheduled).toContain('Applied: Unknown');
    expect(scheduled).not.toContain('Restart completed');
    const unknown = text(producerEntry('send_advert').id);
    expect(unknown).toContain('Send advert');
    expect(unknown).toContain('Outcome unknown');
    expect(unknown).toContain('do not retry blindly');
    const saved = text(producerEntry('update_radio_settings').id);
    expect(saved).toContain('Change radio settings');
    expect(saved).toContain('Saved');
    expect(saved).toContain('Restart required');
    expect(saved).toContain('not proof of running state');
    expect(text(controlEntry.id)).toContain('Applied to the running repeater');
    expect(text(controlEntry.id)).toContain('Saved: Yes');
    expect(text(controlEntry.id)).toContain('Applied: Yes');
    expect(text(controlEntry.id)).toContain('Scheduled: No');
  });

  it('labels the remaining native actions and separates local acceptance from failure', async () => {
    const entries: MCPActivityEntry[] = [
      {
        ...controlEntry,
        id: 3,
        tool: 'update_repeater_settings',
        status: 'accepted',
        saved: null,
        applied: false,
        error_code: null,
      },
      {
        ...controlEntry,
        id: 2,
        tool: 'set_duty_cycle',
        status: 'failed',
        error_code: '<img src=x onerror=alert(1)> raw internal exception',
      },
      {
        ...controlEntry,
        id: 1,
        tool: 'apply_radio_changes',
        status: 'saved',
        saved: true,
        error_code: null,
      },
    ];
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: { ...producerResponse.data, entries, has_more: false, next_before_id: null },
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
      ...controlEntry,
      actor_name: '<img src=x onerror=alert("actor")>',
      actor_id: '<svg onload=alert("id")>',
      targets: ['<script>alert("target")</script>'],
      summary: ['field:<img src=x onerror=alert("summary")>'],
    };
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: { ...producerResponse.data, entries: [hostile], has_more: false, next_before_id: null },
    });
    const wrapper = historyPanel();
    await setOpen(wrapper);
    const row = wrapper.get(`[data-testid="mcp-activity-${hostile.id}"]`);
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
    expect(wrapper.text()).not.toContain('No MCP requests');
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
    expect(wrapper.text()).not.toContain('No MCP requests');
    await setOpen(wrapper, false);
    await setOpen(wrapper);
    expect(activityReads()).toHaveLength(2);

    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: {
        ...producerResponse.data,
        entries: [{ ...controlEntry, id: 6 }],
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
    expect(wrapper.text()).not.toContain('No MCP requests');
    expect(
      wrapper.get('[data-testid="mcp-activity-refresh"]').attributes('disabled'),
    ).toBeDefined();
    resolve({ success: true, data: { ...producerResponse.data, entries: [] } });
    await flushPromises();
    expect(wrapper.findComponent(Spinner).exists()).toBe(false);
    expect(wrapper.text()).toContain('No MCP requests recorded');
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
          ...producerResponse.data,
          entries: entries.map((id) => ({ ...controlEntry, id })),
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
      expect(wrapper.text()).not.toContain('No MCP requests');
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
          ...producerResponse.data,
          entries: [{ ...controlEntry, id }],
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
    { label: 'operation-kind mismatch', patch: { tool: 'get_repeater_status' } },
    { label: 'missing kind', patch: { kind: undefined } },
    { label: 'unknown kind', patch: { kind: 'other' } },
    { label: 'missing verification', patch: { actor_verified: undefined } },
    { label: 'string verification', patch: { actor_verified: 'true' } },
    { label: 'claimed unverified agent', patch: { actor_verified: false } },
    { label: 'verified sentinel ID', patch: { actor_id: 'unverified-client' } },
    {
      label: 'unverified claimed name',
      patch: { actor_verified: false, actor_id: 'unverified-client', actor_name: 'Claimed agent' },
    },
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
    { label: 'unknown status', patch: { status: 'delivered' } },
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
        ...producerResponse.data,
        entries: [{ ...controlEntry, ...patch }],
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
    expect(wrapper.text()).not.toContain('No MCP requests');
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
    expect(wrapper.text()).not.toContain('No MCP requests');
    expect(activityReads()).toHaveLength(2);
  });

  it('accepts maximum producer-sized Unicode names and arrays without truncating literals', async () => {
    const entry = {
      ...controlEntry,
      actor_name: '🛰'.repeat(128),
      targets: Array(32).fill('r'.repeat(128)),
      summary: Array(32).fill('s'.repeat(128)),
    };
    vi.mocked(ApiService.get).mockResolvedValue({
      success: true,
      data: { ...producerResponse.data, entries: [entry], has_more: false, next_before_id: null },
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
