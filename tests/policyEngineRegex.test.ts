import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils';

const { getPolicyDocument, updatePolicyDocument, previewPolicyRule } = vi.hoisted(() => ({
  getPolicyDocument: vi.fn(),
  updatePolicyDocument: vi.fn(),
  previewPolicyRule: vi.fn(),
}));

vi.mock('@/utils/api', () => ({
  default: { getPolicyDocument, updatePolicyDocument, previewPolicyRule, validatePolicyDocument: vi.fn() },
}));

import { buildPacketPolicyRule, pendingPacketRule } from '@/utils/packetPolicyDraft';
import PolicyEngineSettings from '@/components/configuration/PolicyEngineSettings.vue';

const rule = {
  id: 1,
  name: 'Spam',
  enabled: true,
  if: {
    all: [
      // Leading "@" and trailing space must survive; neither is a group reference.
      { field: 'channel_message_body', op: 'matches_regex', value: '@a.b ' },
      { field: 'payload_hex', op: 'not_matches_regex', value: '^ab' },
    ],
  },
  then: { action: 'drop' },
};

describe('Policy engine regex conditions', () => {
  beforeEach(() => {
    pendingPacketRule.value = null;
    getPolicyDocument.mockReset().mockResolvedValue({
      success: true,
      data: {
        exists: true,
        policy_engine: { enabled: true, default_action: 'allow', rules: [rule], objects: {} },
        groups: { channel_hashes: [], pubkeys: [] },
      },
    });
    previewPolicyRule.mockReset().mockResolvedValue({ success: true, data: { start_time: 1, end_time: 3601, total: 3, scanned: 3, checked: 2, matched: 1, skipped: 1, limited: false, limit_reason: null } });
    updatePolicyDocument.mockReset().mockResolvedValue({ success: true, data: {} });
  });

  it('shows recorded matching values alongside the matching draft conditions', async () => {
    previewPolicyRule.mockResolvedValueOnce({ success: true, data: {
      total: 1, scanned: 1, checked: 1, matched: 1, skipped: 0, limited: false,
      samples: [{ id: 17, timestamp: 1800000000, packet_hash: 'aabb', type: 5, route: 1,
        rssi: -100, snr: 5, path: ['01', '02'],
        conditions: [{ index: 0, actual: 'hello @a.b world', truncated: false }] }],
    } });
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      await wrapper.findAll('button').find((b) => b.text() === 'Edit Settings')!.trigger('click');
      await wrapper.findAll('button').find((b) => b.text() === 'Edit')!.trigger('click');
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      await dialog.get('button[aria-label="Preview rule"]').trigger('click');
      await flushPromises();
      const sample = dialog.get('[data-testid="policy-preview-sample"]');
      expect(sample.text()).toContain('hello @a.b world');
      expect(sample.text()).toContain('Matches Regex @a.b');
      expect(sample.text()).toContain('01 → 02');
      expect(sample.text()).not.toContain('Not Matches Regex');
      expect(updatePolicyDocument).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('builds a disabled, editable packet draft using original hops and exact recorded values', async () => {
    const packet = { type: 5, route: 1, payload: '11AABB', rssi: -100, snr: 0,
      original_path: ['01', '0203'], forwarded_path: ['01', '0203', 'ff'] };
    // Invalid/mixed-width paths must never produce misleading hop conditions.
    expect(JSON.stringify(buildPacketPolicyRule(packet, 'Packet rule'))).not.toContain('hop_count');
    packet.original_path = ['01', '02'];
    const draft = buildPacketPolicyRule(packet, 'Packet rule');
    expect(draft).toMatchObject({ enabled: false, then: { action: 'log_only' }, if: { all: [
      { field: 'payload_type', op: 'equals', value: 5 },
      { field: 'route_type', op: 'equals', value: 1 },
      { field: 'payload_hex', op: 'equals', value: '11aabb' },
      { field: 'payload_length', op: 'equals', value: 3 },
      { field: 'channel_hash', op: 'equals', value: '0x11' },
      { field: 'rssi', op: 'equals', value: -100 },
      { field: 'snr', op: 'equals', value: 0 },
      { field: 'hop_count', op: 'equals', value: 2 },
      { field: 'path_hash_size', op: 'equals', value: 1 },
      { field: 'path_hashes', op: 'equals', value: ['01', '02'] },
    ] } });
    pendingPacketRule.value = draft;
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      expect(dialog.get('#policy-rule-name').element).toHaveProperty('value', 'Packet rule');
      expect(dialog.findAll('.condition-card')).toHaveLength(10);
      expect(dialog.text()).toContain('Exact signal and payload values');
      expect(pendingPacketRule.value).toBeNull();
      await dialog.findAll('.condition-remove')[0]!.trigger('click');
      expect(dialog.findAll('.condition-card')).toHaveLength(9);
      await dialog.findAll('button').find((b) => b.text() === 'Cancel')!.trigger('click');
      expect(updatePolicyDocument).not.toHaveBeenCalled();
      expect(wrapper.text()).not.toContain('Packet rule');
    } finally { wrapper.unmount(); }
  });

  it.each([[['aa', 'bb', 'aa']], [[]]])('preserves an exact ordered path through preview and explicit saving: %j', async (path: string[]) => {
    pendingPacketRule.value = buildPacketPolicyRule({ type: 3, route: 1, original_path: path }, 'Ordered path');
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      const card = dialog.findAll('.condition-card').find(c => c.get('.condition-field-name').text() === 'Path Hashes')!;
      expect(card.get('select[aria-label="Operator"]').element).toHaveProperty('value', 'equals');
      expect(card.text()).toContain('Exact ordered path');
      if (!path.length) expect(card.text()).toContain('Empty path (zero hops)');
      await dialog.get('button[aria-label="Preview rule"]').trigger('click');
      await flushPromises();
      const expected = path.map(h => `0x${h.toUpperCase()}`);
      expect(previewPolicyRule.mock.calls[0][0].rule.if.all).toContainEqual({
        field: 'path_hashes', op: 'equals', value: expected,
      });
      expect(updatePolicyDocument).not.toHaveBeenCalled();
      await dialog.findAll('button').find(b => b.text() === 'Save Rule')!.trigger('click');
      await wrapper.findAll('button').find(b => b.text() === 'Save Changes')!.trigger('click');
      await flushPromises();
      const saved = updatePolicyDocument.mock.calls[0][0].policy_engine.rules.at(-1);
      expect(saved.enabled).toBe(false);
      expect(saved.if.all).toContainEqual({ field: 'path_hashes', op: 'equals', value: expected });
    } finally { wrapper.unmount(); }
  });

  it('decodes transport words as little endian and preserves fixed-width legacy original hops', () => {
    const draft = buildPacketPolicyRule({ type: 5, route: 0, raw_packet: '143412cdab0011',
      payload: '11', original_path: JSON.stringify(JSON.stringify(['0001', 'aabb'])) }, 'Transport');
    expect(draft.if.all).toEqual(expect.arrayContaining([
      { field: 'transport_code_0', op: 'equals', value: 0x1234 },
      { field: 'transport_code_1', op: 'equals', value: 0xabcd },
      { field: 'path_hash_size', op: 'equals', value: 2 },
      { field: 'path_hashes', op: 'equals', value: ['0001', 'aabb'] },
    ]));
    const zero = buildPacketPolicyRule({ type: 3, route: 2, original_path: [], rssi: 0, snr: 0,
      payload_length: 4 }, 'Zero-hop');
    expect(zero.if.all).toEqual(expect.arrayContaining([
      { field: 'hop_count', op: 'equals', value: 0 },
      { field: 'payload_length', op: 'equals', value: 4 },
      { field: 'snr', op: 'equals', value: 0 },
    ]));
    expect(zero.if.all.some(c => c.field === 'path_hash_size')).toBe(false);
    expect(zero.if.all).toContainEqual({ field: 'path_hashes', op: 'equals', value: [] });
  });

  it('omits unknown historical fields and caps packet drafts to preview limits', () => {
    const draft = buildPacketPolicyRule({ type: 2, route: 1, transmitted: true,
      payload: 'not hex', rssi: null, snr: null, original_path: null,
      forwarded_path: ['aa', 'bb'], mode: 'repeater' }, 'Draft');
    expect(draft.if.all).toEqual([
      { field: 'payload_type', op: 'equals', value: 2 },
      { field: 'route_type', op: 'equals', value: 1 },
    ]);
    const many = buildPacketPolicyRule({ type: 5, route: 1,
      original_path: Array.from({ length: 63 }, (_, i) => i.toString(16).padStart(2, '0')) }, 'Draft');
    expect(many.if.all.length).toBeLessThanOrEqual(32);
    expect(many.if.all.find(c => c.field === 'path_hashes')?.value).toHaveLength(63);
  });

  it('previews the unsaved rule and selected period without saving it', async () => {
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      await wrapper.findAll('button').find((b) => b.text() === 'Edit Settings')!.trigger('click');
      await wrapper.findAll('button').find((b) => b.text() === 'Edit')!.trigger('click');
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      await dialog.get('#policy-preview-hours').setValue('2');
      await dialog.get('button[aria-label="Preview rule"]').trigger('click');
      await flushPromises();
      expect(previewPolicyRule).toHaveBeenCalledWith(expect.objectContaining({ rule, hours: 2 }));
      expect(dialog.get('[data-testid="policy-preview-result"]').text()).toContain('50');
      expect(dialog.get('[data-testid="policy-preview-result"]').text()).toContain('1 stored record');
      expect(updatePolicyDocument).not.toHaveBeenCalled();
      await dialog.get('#policy-rule-name').setValue('Changed after preview');
      expect(dialog.find('[data-testid="policy-preview-result"]').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('discards a response when its draft changed while the preview was running', async () => {
    let finish!: (value: unknown) => void;
    previewPolicyRule.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      await wrapper.findAll('button').find((b) => b.text() === 'Edit Settings')!.trigger('click');
      await wrapper.findAll('button').find((b) => b.text() === 'Edit')!.trigger('click');
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      await dialog.get('button[aria-label="Preview rule"]').trigger('click');
      await dialog.get('#policy-rule-name').setValue('Changed while checking');
      finish({ success: true, data: { total: 1, scanned: 1, checked: 1, matched: 1, skipped: 0, limited: false } });
      await flushPromises();
      expect(dialog.find('[data-testid="policy-preview-result"]').exists()).toBe(false);
      expect(updatePolicyDocument).not.toHaveBeenCalled();
    } finally { wrapper.unmount(); }
  });

  it('labels partial results and prevents preview of unrecorded fields', async () => {
    previewPolicyRule.mockResolvedValueOnce({ success: true, data: { total: 50, scanned: 1, checked: 0, matched: 0, skipped: 1, limited: true, limit_reason: 'regex_timeout' } });
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      await wrapper.findAll('button').find((b) => b.text() === 'Edit Settings')!.trigger('click');
      await wrapper.findAll('button').find((b) => b.text() === 'Edit')!.trigger('click');
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      await dialog.get('button[aria-label="Preview rule"]').trigger('click');
      await flushPromises();
      expect(dialog.get('[data-testid="policy-preview-result"]').text()).toContain('Partial result');
      expect(dialog.get('[data-testid="policy-preview-result"]').text()).not.toContain('NaN');
      await dialog.findAll('select[aria-label="Field"]')[0]!.setValue('mode');
      expect(dialog.get('button[aria-label="Preview rule"]').attributes('disabled')).toBeDefined();
      expect(dialog.find('[data-testid="policy-preview-result"]').exists()).toBe(false);
    } finally { wrapper.unmount(); }
  });

  it('shows and saves regex rules unchanged', async () => {
    const wrapper = mount(PolicyEngineSettings);
    await flushPromises();
    expect(wrapper.text()).toContain('Matches Regex @a.b');

    const vm = wrapper.vm as unknown as { $: { setupState: Record<string, () => unknown> } };
    vm.$.setupState.startEditing();
    await vm.$.setupState.savePolicy();
    expect(updatePolicyDocument).toHaveBeenCalledTimes(1);
    expect(updatePolicyDocument.mock.calls[0][0].policy_engine.rules).toEqual([rule]);
    wrapper.unmount();
  });

  it('reorders conditions with labelled buttons and preserves regex values when saved', async () => {
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      await wrapper.findAll('button').find((b) => b.text() === 'Edit Settings')!.trigger('click');
      await wrapper.findAll('button').find((b) => b.text() === 'Edit')!.trigger('click');
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      const conditions = dialog.findAll('.condition-card');
      expect(conditions[0]!.get('button[aria-label="Move condition up"]').attributes('disabled')).toBeDefined();
      expect(conditions[1]!.get('button[aria-label="Move condition down"]').attributes('disabled')).toBeDefined();
      await conditions[1]!.get('.condition-summary').trigger('click');
      expect(conditions[0]!.get('.condition-summary').attributes('aria-expanded')).toBe('false');
      expect(conditions[1]!.get('.condition-summary').attributes('aria-expanded')).toBe('true');
      await conditions[1]!.get('button[aria-label="Move condition up"]').trigger('click');
      expect(dialog.findAll('select[aria-label="Field"]').map((field) => (field.element as HTMLSelectElement).value)).toEqual([
        'payload_hex', 'channel_message_body',
      ]);
      await dialog.findAll('button').find((b) => b.text() === 'Save Rule')!.trigger('click');
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      await wrapper.findAll('button').find((b) => b.text() === 'Save Changes')!.trigger('click');
      await flushPromises();
      expect(updatePolicyDocument.mock.calls[0][0].policy_engine.rules).toEqual([
        { ...rule, if: { all: [...rule.if.all].reverse() } },
      ]);
    } finally {
      wrapper.unmount();
    }
  });

  it('saves preset, custom numeric, boolean, group and regex values with ANY matching', async () => {
    const fixtureRule = {
      ...rule,
      if: { all: [
        { field: 'route_type', op: 'equals', value: 1 },
        { field: 'rssi', op: 'greater_than', value: -120 },
        { field: 'local_transmission', op: 'equals', value: true },
        { field: 'channel_hash', op: 'in', value: '@channel_hash_groups.ops' },
        ...rule.if.all,
      ] },
    };
    getPolicyDocument.mockResolvedValue({
      success: true,
      data: { exists: true, policy_engine: { enabled: true, default_action: 'allow', rules: [fixtureRule], objects: {} },
        groups: { channel_hashes: [{ id: 'ops', friendly_name: 'Operations', entries: [] }], pubkeys: [] } },
    });
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      await wrapper.findAll('button').find((b) => b.text() === 'Edit Settings')!.trigger('click');
      await wrapper.findAll('button').find((b) => b.text() === 'Edit')!.trigger('click');
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      const cards = dialog.findAll('.condition-card');
      expect(cards[0]!.text()).toContain('Flood');
      expect(cards[3]!.text()).toContain('Operations');
      await cards[0]!.get('select[aria-label="Value"]').setValue('2');
      await cards[0]!.get('.condition-value-link').trigger('click');
      await cards[0]!.get('input[aria-label="Value"]').setValue('7');
      // Returning to presets must retain an unrecognised/custom value.
      await cards[0]!.get('.condition-value-link').trigger('click');
      expect((cards[0]!.get('select[aria-label="Value"]').element as HTMLSelectElement).value).toBe('7');
      await cards[1]!.get('.condition-summary').trigger('click');
      await cards[1]!.get('input[aria-label="Value"]').setValue('-112.5');
      await cards[2]!.get('.condition-summary').trigger('click');
      await cards[2]!.get('select[aria-label="Value"]').setValue('false');
      await dialog.get('button[aria-label="ANY condition (OR)"]').trigger('click');
      await dialog.get('button[aria-label="Add Condition"]').trigger('click');
      const addedConditions = dialog.findAll('.condition-card');
      const added = addedConditions[addedConditions.length - 1]!;
      await added.get('select[aria-label="Field"]').setValue('channel_hash');
      await added.get('select[aria-label="Source"]').setValue('group');
      // The single allowed group kind is implicit; its groups must still be available.
      expect((added.get('select[aria-label="Group"]').element as HTMLSelectElement).value).toBe('ops');
      expect((added.get('select[aria-label="Operator"]').element as HTMLSelectElement).value).toBe('in');
      await dialog.findAll('button').find((b) => b.text() === 'Save Rule')!.trigger('click');
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      await wrapper.findAll('button').find((b) => b.text() === 'Save Changes')!.trigger('click');
      await flushPromises();
      expect(updatePolicyDocument.mock.calls[0][0].policy_engine.rules[0]).toEqual({
        ...rule,
        if: { any: [
          { field: 'route_type', op: 'equals', value: 7 },
          { field: 'rssi', op: 'greater_than', value: -112.5 },
          { field: 'local_transmission', op: 'equals', value: false },
          fixtureRule.if.all[3],
          ...rule.if.all,
          { field: 'channel_hash', op: 'in', value: '@channel_hash_groups.ops' },
        ] },
      });
    } finally {
      wrapper.unmount();
    }
  });

  it('reopens and focuses an invalid collapsed condition without saving it', async () => {
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      await wrapper.findAll('button').find((b) => b.text() === 'Edit Settings')!.trigger('click');
      await wrapper.findAll('button').find((b) => b.text() === 'Edit')!.trigger('click');
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      const cards = dialog.findAll('.condition-card');
      await cards[0]!.get('input[aria-label="Value"]').setValue('');
      await cards[1]!.get('.condition-summary').trigger('click');
      await dialog.findAll('button').find((b) => b.text() === 'Save Rule')!.trigger('click');
      await flushPromises();
      expect(dialog.get('[role="alert"]').text()).toContain('Channel Message Body');
      expect(cards[0]!.get('.condition-summary').attributes('aria-expanded')).toBe('true');
      expect(cards[1]!.get('.condition-summary').attributes('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(cards[0]!.get('input[aria-label="Value"]').element);
      expect(updatePolicyDocument).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });

  it('closes a draft with Escape, restores focus and leaves the saved policy alone', async () => {
    const wrapper = mount(PolicyEngineSettings, { attachTo: document.body });
    try {
      await flushPromises();
      await wrapper.findAll('button').find((b) => b.text() === 'Edit Settings')!.trigger('click');
      const editButton = wrapper.findAll('button').find((b) => b.text() === 'Edit')!;
      (editButton.element as HTMLButtonElement).focus();
      await editButton.trigger('click');
      await flushPromises();
      expect(document.activeElement?.id).toBe('policy-rule-title');
      const dialog = new DOMWrapper(document.querySelector('[role="dialog"]')!);
      await dialog.get('#policy-rule-name').setValue('Unsaved draft');
      await dialog.get('button[aria-label="Add Condition"]').trigger('click');
      await dialog.trigger('keydown', { key: 'Escape' });
      await flushPromises();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(editButton.element);
      expect(wrapper.text()).not.toContain('Unsaved draft');
      expect(updatePolicyDocument).not.toHaveBeenCalled();
    } finally {
      wrapper.unmount();
    }
  });

  it('opens the rule dialog outside the glass panel that contains the settings', async () => {
    const glassPanel = document.createElement('div');
    glassPanel.className = 'glass-card';
    document.body.append(glassPanel);
    const wrapper = mount(PolicyEngineSettings, { attachTo: glassPanel });
    try {
      await flushPromises();
      await wrapper.findAll('button').find((b) => b.text() === 'Edit Settings')!.trigger('click');
      await wrapper.findAll('button').find((b) => b.text() === 'Edit')!.trigger('click');
      await flushPromises();
      const dialog = document.querySelector('[role="dialog"]');
      expect(dialog).not.toBeNull();
      expect(dialog!.closest('.glass-card')).toBeNull();
    } finally {
      wrapper.unmount();
      glassPanel.remove();
    }
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
