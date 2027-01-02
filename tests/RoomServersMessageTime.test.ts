import { describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';

// Regression (openhop_repeater#665): the Room Messages dialog read `timestamp`,
// a field the node does not send, so every message showed "Unknown" for its time.

const POSTED = 1797361226;

vi.mock('@/utils/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    getIdentities: vi.fn().mockResolvedValue({
      success: true,
      data: { configured: [], total_configured: 0, total_registered: 0 },
    }),
    getACLClients: vi.fn().mockResolvedValue({ success: true, data: { clients: [] } }),
    getRoomMessages: vi.fn().mockResolvedValue({
      success: true,
      data: {
        // The fields room_messages() returns: there is no `timestamp` among them.
        messages: [
          {
            id: 1,
            author_pubkey: 'ab',
            author_prefix: 'ab',
            message_text: 'hi',
            post_timestamp: 1797361226,
            sender_timestamp: 1797361226,
            txt_type: 0,
            created_at: 1797361226,
          },
        ],
        total: 1,
      },
    }),
  },
  API_SERVER_URL: '',
}));

import { i18n } from '@/i18n';
import RoomServers from '@/views/RoomServers.vue';

describe('Room Messages dialog', () => {
  it('shows when each message was posted, not "Unknown"', async () => {
    const view = mount(RoomServers, {
      global: {
        plugins: [createPinia(), i18n],
        stubs: {
          Teleport: true,
          Transition: true,
          RestartModal: true,
          ConfirmDialog: true,
          MessageDialog: true,
          LocationPicker: true,
          Spinner: true,
        },
      },
    });
    await flushPromises();
    await (
      view.vm as unknown as { openMessagesDialog: (name: string) => Promise<void> }
    ).openMessagesDialog('Room');
    await flushPromises();

    expect(view.text()).toContain('hi');
    expect(view.text()).toContain(new Date(POSTED * 1000).toLocaleString());
    expect(view.text()).not.toContain('Unknown');
    view.unmount();
  });
});
