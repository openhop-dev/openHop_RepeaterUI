import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import PasswordStorageAlert from '@/components/ui/PasswordStorageAlert.vue';
import { setLocale } from '@/i18n';

describe('persistent password storage diagnostics', () => {
  it('explains a blocked whitespace-only admin password without suggesting permissions changes', () => {
    const wrapper = mount(PasswordStorageAlert, { props: { status: { enabled: false, active: false,
      error: { code: 'blank_admin_password', path: 'repeater.security.admin_password', limit: 15 } } } });
    expect(wrapper.text()).toContain('only whitespace');
    wrapper.unmount();
  });
  it('shows one warning until hashing is active, then clears it', async () => {
    const wrapper = mount(PasswordStorageAlert, { props: { status: { enabled: false, active: false, error: null } } });
    expect(wrapper.get('[role="alert"]').text()).toContain('Password hashing is disabled');
    await wrapper.setProps({ status: { enabled: true, active: true, error: null } });
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('renders translated validation errors once without changing the reported active state', async () => {
    setLocale('de');
    const status = { enabled: false, active: false, error: { code: 'invalid_password', path: 'repeater.security.admin_password', limit: 15 } };
    const wrapper = mount(PasswordStorageAlert, { props: { status } });
    expect(wrapper.text()).toContain('15 UTF-8-Bytes');
    expect(wrapper.text()).toContain('repeater.security.admin_password');
    expect(wrapper.text()).toContain('bisherigen Einstellungen');
    await wrapper.setProps({ status: { ...status } });
    expect(wrapper.findAll('[role="alert"]')).toHaveLength(1);
    await wrapper.setProps({ status: { enabled: false, active: false, error: null } });
    expect(wrapper.text()).toContain('Passwort-Hashing ist deaktiviert');
    wrapper.unmount();
  });
});
