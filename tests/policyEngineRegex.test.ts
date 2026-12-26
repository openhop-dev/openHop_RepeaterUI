import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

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
  });
});
