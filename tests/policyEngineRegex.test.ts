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
