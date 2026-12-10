import { afterEach, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { setLocale } from '@/i18n';
import RadioScopeSelector from '@/components/ui/RadioScopeSelector.vue';
import ConfirmDialog from '@/components/modals/ConfirmDialog.vue';
const wrappers: VueWrapper[] = [];
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()));
it('translates radio controls but emits the original radio identity', async () => {
  const wrapper = mount(RadioScopeSelector, { props: {
    modelValue: 'radio-local', radios: [{ radioId: 'radio-local', profile: null }, { radioId: 'long-link-id', profile: null }],
  } });
  wrappers.push(wrapper);
  setLocale('de');
  await flushPromises();
  expect(wrapper.get('[role="group"]').attributes('aria-label')).toBe('Funkgerät');
  expect(wrapper.text()).toContain('Alle Funkgeräte');
  await wrapper.get('[data-testid="radio-scope-long-link-id"]').trigger('click');
  expect(wrapper.emitted('update:modelValue')).toEqual([['long-link-id']]);
});
it('translates confirmation defaults without interpreting caller text as keys', async () => {
  const wrapper = mount(ConfirmDialog, { props: { show: true, message: 'interface.noNodes' }, attachTo: document.body });
  wrappers.push(wrapper);
  setLocale('de');
  await flushPromises();
  const dialog = document.querySelector('[role="alertdialog"]')!;
  expect(dialog.textContent).toContain('Aktion bestätigen');
  expect(dialog.textContent).toContain('Abbrechen');
  expect(dialog.textContent).toContain('interface.noNodes');
  await wrapper.setProps({ title: 'interface.confirmTitle', confirmText: 'Literal action' });
  expect(dialog.textContent).toContain('interface.confirmTitle');
  expect(dialog.textContent).toContain('Literal action');
});
