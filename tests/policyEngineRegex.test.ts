import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils';

const { getPolicyDocument, updatePolicyDocument } = vi.hoisted(() => ({
  getPolicyDocument: vi.fn(),
  updatePolicyDocument: vi.fn(),
}));

vi.mock('@/utils/api', () => ({
  default: { getPolicyDocument, updatePolicyDocument, validatePolicyDocument: vi.fn() },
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
    updatePolicyDocument.mockReset().mockResolvedValue({ success: true, data: {} });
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
      const conditions = dialog.findAll('.policy-conditions-table tbody tr');
      expect(conditions[0]!.get('button[aria-label="Move condition up"]').attributes('disabled')).toBeDefined();
      expect(conditions[1]!.get('button[aria-label="Move condition down"]').attributes('disabled')).toBeDefined();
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
      await dialog.findAll('button').find((b) => b.text() === 'Add Condition')!.trigger('click');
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
