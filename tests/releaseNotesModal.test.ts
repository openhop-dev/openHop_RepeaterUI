import { afterEach, describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import ReleaseNotesModal from '@/components/modals/ReleaseNotesModal.vue';
import { setLocale } from '@/i18n';
import type { ReleaseNotes } from '@/types/releaseNotes';

const notes: ReleaseNotes = {
  schema_version: 1,
  id: '1.1.5',
  version: '1.1.5',
  core_version: '1.1.4',
  content: {
    en: {
      summary: '<img src=x onerror=alert(1)>',
      highlights: [{ id: 'languages', title: 'English title', description: 'A description' }],
      fixes: ['A fix'],
      changes: [
        { text: 'Safe change', url: 'https://github.com/example/repo/pull/1' },
        { text: 'Unsafe change', url: 'javascript:alert(1)' },
      ],
      thanks: 'English thanks',
    },
    de: {
      summary: 'Deutsche Zusammenfassung',
      highlights: [{ id: 'languages', title: 'Deutscher Titel', description: 'Eine Beschreibung' }],
      fixes: ['Eine Korrektur'],
      changes: [{ text: 'Änderung' }],
      thanks: 'Deutscher Dank',
    },
  },
  contributors: [
    { login: 'raw-login', url: 'https://github.com/raw-login' },
    { login: 'untrusted', url: 'https://github.com.evil.test/' },
  ],
  changelog_url: 'http://github.com/example/repo',
};
let wrapper: ReturnType<typeof mount> | undefined;
afterEach(() => {
  wrapper?.unmount();
  document.body.innerHTML = '';
});
function open(release: ReleaseNotes | null = structuredClone(notes)) {
  wrapper = mount(ReleaseNotesModal, {
    attachTo: document.body,
    props: { open: true, release, loading: false, preview: false },
  });
  return wrapper;
}

describe('branded release notes dialog', () => {
  it('renders plain text, allows only HTTPS GitHub links and expands all changes', async () => {
    open();
    await flushPromises();
    expect(document.body.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(document.querySelector('[onerror]')).toBeNull();
    expect([...document.querySelectorAll('a')].map((a) => a.href)).toEqual([
      'https://github.com/raw-login',
    ]);
    document.querySelector<HTMLButtonElement>('[data-test="all-changes"]')!.click();
    await nextTick();
    expect(document.body.textContent).toContain('Safe change');
    expect([...document.querySelectorAll('a')].map((a) => a.href)).toEqual([
      'https://github.com/raw-login',
      'https://github.com/example/repo/pull/1',
    ]);
    expect(document.body.textContent).toContain('Unsafe change');
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });
  it('switches authored content reactively while preserving raw contributor names', async () => {
    open();
    setLocale('de');
    await nextTick();
    expect(document.body.textContent).toContain('Deutscher Titel');
    expect(document.body.textContent).not.toContain('English title');
    expect(document.body.textContent).toContain('@raw-login');
    expect(document.body.textContent).toContain('Alles klar');
  });
  it('falls back to the English release content when German is absent', async () => {
    const fallback = structuredClone(notes);
    delete fallback.content.de;
    open(fallback);
    setLocale('de');
    await nextTick();
    expect(document.body.textContent).toContain('English title');
    expect(document.body.textContent).toContain('Alles klar');
  });
  it('traps focus, dismisses on Escape, and restores the opener after closing', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const w = open();
    await flushPromises();
    const close = document.querySelector<HTMLButtonElement>('[data-test="close-release-notes"]')!;
    const done = document.querySelector<HTMLButtonElement>('[data-test="dismiss-release-notes"]')!;
    expect(document.activeElement).toBe(close);
    done.focus();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(close);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(w.emitted('close')).toHaveLength(1);
    await w.setProps({ open: false });
    await flushPromises();
    expect(document.activeElement).toBe(opener);
  });
  it('labels mismatched bundled notes as a preview and provides an empty state', async () => {
    const w = open();
    await w.setProps({ preview: true });
    expect(document.body.textContent).toContain('Preview');
    await w.setProps({ release: null });
    expect(document.body.textContent).toContain('Release notes are not available');
    expect(document.querySelector('[data-test="dismiss-release-notes"]')).not.toBeNull();
  });
});
