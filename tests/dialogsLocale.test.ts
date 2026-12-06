import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { setLocale } from '@/i18n';
import MessageDialog from '@/components/modals/MessageDialog.vue';
import ChangePasswordModal from '@/components/modals/ChangePasswordModal.vue';
import BrokerEditModal from '@/components/modals/BrokerEditModal.vue';
import ImportRepeaterContactsModal from '@/components/modals/ImportRepeaterContactsModal.vue';
import TxPowerNoticeModal from '@/components/modals/TxPowerNoticeModal.vue';
import ApiService, { authClient } from '@/utils/api';

vi.mock('@/utils/api', () => ({
  default: { importRepeaterContacts: vi.fn() },
  authClient: { post: vi.fn() },
}));
const wrappers: VueWrapper[] = [];
const keep = <T extends VueWrapper>(wrapper: T): T => {
  wrappers.push(wrapper);
  return wrapper;
};
const stubs = { Teleport: true, Transition: true, Spinner: true };
const german = async () => {
  setLocale('de');
  await nextTick();
};
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = '';
});

describe('dialog locale and state', () => {
  it('focuses the message action and preserves a caller message that looks like a translation key', async () => {
    const trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();
    const wrapper = keep(
      mount(MessageDialog, {
        attachTo: document.body,
        props: { show: false, message: 'dialogs.messageDialog.ok' },
        global: { stubs },
      }),
    );
    await wrapper.setProps({ show: true });
    await nextTick();
    expect(document.activeElement).toBe(wrapper.get('button').element);
    await german();
    expect(wrapper.get('[role="dialog"]').attributes('aria-modal')).toBe('true');
    expect(wrapper.text()).toContain('dialogs.messageDialog.ok');
    await wrapper.setProps({ show: false });
    await nextTick();
    expect(document.activeElement).toBe(trigger);
  });

  it('retranslates validation without changing the password inputs or submitting', async () => {
    const wrapper = keep(
      mount(ChangePasswordModal, { props: { isOpen: true }, global: { stubs } }),
    );
    const inputs = wrapper.findAll('input');
    await inputs[0]!.setValue('old-password');
    await inputs[1]!.setValue('short');
    await inputs[2]!.setValue('short');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.text()).toContain('New password must be at least 8 characters long');
    await german();
    expect(wrapper.text()).toContain('Das neue Passwort muss mindestens 8 Zeichen lang sein');
    expect((inputs[1]!.element as HTMLInputElement).value).toBe('short');
    expect(authClient.post).not.toHaveBeenCalled();
  });

  it('preserves raw backend error text on locale changes', async () => {
    vi.mocked(authClient.post).mockResolvedValue({
      data: { success: false, error: 'dialogs.messageDialog.ok' },
    });
    const wrapper = keep(
      mount(ChangePasswordModal, { props: { isOpen: true }, global: { stubs } }),
    );
    for (const [index, value] of ['old-password', 'new-password', 'new-password'].entries()) {
      await wrapper.findAll('input')[index]!.setValue(value);
    }
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    await german();
    expect(wrapper.text()).toContain('dialogs.messageDialog.ok');
    expect(authClient.post).toHaveBeenCalledTimes(1);
  });

  it('retranslates import choices and summary while keeping custom filters without a request', async () => {
    const wrapper = keep(
      mount(ImportRepeaterContactsModal, {
        props: { isOpen: true, companionName: 'My literal node' },
        global: { stubs },
      }),
    );
    await wrapper.get('input[value="custom"]').setValue(true);
    await wrapper.findAll('input[type="number"]')[0]!.setValue(48);
    await wrapper.findAll('input[type="number"]')[1]!.setValue(7);
    await german();
    expect(wrapper.text()).toContain('Letzte 24 Stunden');
    expect(wrapper.text()).toContain('letzte 48 Stunden');
    expect(wrapper.text()).toContain('max. 7 Kontakte');
    expect(wrapper.text()).toContain('My literal node');
    expect(ApiService.importRepeaterContacts).not.toHaveBeenCalled();
  });

  it('keeps a broker draft and payload values when switching language', async () => {
    const wrapper = keep(
      mount(BrokerEditModal, {
        props: {
          show: true,
          isNew: true,
          broker: {
            _id: 1,
            name: 'First',
            host: 'broker.example',
            port: 443,
            format: 'letsmesh',
            enabled: true,
            transport: 'websockets',
            retain_status: false,
            neighbors: false,
            tls: { enabled: true, insecure: false },
          },
        },
        global: { stubs },
      }),
    );
    await wrapper.get('input[type="text"]').setValue('Edited');
    await german();
    expect(wrapper.text()).toContain('Broker hinzufügen');
    expect((wrapper.get('input[type="text"]').element as HTMLInputElement).value).toBe('Edited');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('done')?.[0]?.[0]).toMatchObject({
      name: 'Edited',
      format: 'letsmesh',
      transport: 'websockets',
    });
  });

  it('retranslates the default TX action but preserves a custom action literally', async () => {
    const wrapper = keep(
      mount(TxPowerNoticeModal, { props: { show: true, confirmed: false }, global: { stubs } }),
    );
    await german();
    expect(wrapper.text()).toContain('Verstanden, fortfahren');
    await wrapper.setProps({ actionLabel: 'dialogs.messageDialog.ok' });
    expect(wrapper.text()).toContain('dialogs.messageDialog.ok');
    expect(
      wrapper.findAll('button')[wrapper.findAll('button').length - 1]!.attributes('disabled'),
    ).toBeDefined();
  });
});
