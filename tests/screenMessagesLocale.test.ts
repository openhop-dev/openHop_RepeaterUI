import { describe, expect, it } from 'vitest';
import { effectScope } from 'vue';
import { i18n, setLocale } from '@/i18n';
import { uiMessage, useUiMessageRef } from '@/composables/useScreenMessages';

describe('screen presentation message identity', () => {
  it('chooses complete plural messages from a named count', () => {
    const message = useUiMessageRef(i18n.global.t, uiMessage('screens.Companions.imported_value1_contact_value2', { count: 1 }));
    expect(message.value).toBe('Imported 1 contact.');
    message.value = uiMessage('screens.Companions.imported_value1_contact_value2', { count: 2 });
    expect(message.value).toBe('Imported 2 contacts.');
    setLocale('de');
    expect(message.value).toBe('2 Kontakte importiert.');
  });

  it('updates a stored UI message on locale change and preserves backend text literally', () => {
    const scope = effectScope();
    scope.run(() => {
      const message = useUiMessageRef(i18n.global.t, null);
      message.value = uiMessage('screens.Sessions.removed_value1_from_value2', {
        value1: 'Radio @ home', value2: 'field-node',
      });
      expect(message.value).toBe('Removed Radio @ home from field-node');
      setLocale('de');
      expect(message.value).toBe('Radio @ home aus field-node entfernt');
      message.value = 'screens.Sessions.removed_value1_from_value2';
      setLocale('en');
      expect(message.value).toBe('screens.Sessions.removed_value1_from_value2');
      message.value = null;
      expect(message.value).toBeNull();
    });
    scope.stop();
  });
});
