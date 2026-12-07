import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { defineComponent, ref } from 'vue';
import { useReleaseNotes } from '@/composables/useReleaseNotes';
import ApiService from '@/utils/api';
import { parseReleaseNotesResponse, safeGithubUrl } from '@/types/releaseNotes';

const release = {
  schema_version: 1,
  id: 'repeater-1.1.5',
  version: '1.1.5',
  core_version: '1.1.4',
  content: {
    en: {
      summary: 'English summary',
      highlights: [{ id: 'mobile', title: 'Mobile', description: 'Touch controls' }],
      fixes: ['A fix'],
      changes: [{ text: 'A change' }],
      thanks: 'Thanks!',
    },
  },
  contributors: [{ login: 'operator', url: 'https://github.com/operator' }],
  changelog_url: 'https://github.com/openhop-dev/openhop_repeater/compare/v1.1.4...v1.1.5',
};
const response = () => ({
  success: true,
  installed: '1.1.5',
  applicable: true,
  release: structuredClone(release),
});
const wrappers: ReturnType<typeof mount>[] = [];
function harness(pinia = createPinia(), ready = ref(true), version = ref('1.1.5')) {
  let state!: ReturnType<typeof useReleaseNotes>;
  const wrapper = mount(
    defineComponent({
      setup() {
        state = useReleaseNotes(ready, version);
        return () => null;
      },
    }),
    { global: { plugins: [pinia] } },
  );
  wrappers.push(wrapper);
  return { state, ready, version, pinia, wrapper };
}
beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  wrappers.forEach((w) => w.unmount());
  wrappers.length = 0;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('bundled release notes lifecycle', () => {
  it('waits for authenticated bootstrap and requests once per installed version', async () => {
    const get = vi.spyOn(ApiService, 'get').mockResolvedValue(response());
    const h = harness(undefined, ref(false));
    await flushPromises();
    expect(get).not.toHaveBeenCalled();
    h.ready.value = true;
    await flushPromises();
    expect(h.state.visible.value).toBe(true);
    expect(get).toHaveBeenCalledExactlyOnceWith('/update/release_notes');
    h.ready.value = false;
    await flushPromises();
    h.ready.value = true;
    await flushPromises();
    expect(get).toHaveBeenCalledTimes(1);
  });
  it('dismisses persistently but allows reopening from the menu', async () => {
    vi.spyOn(ApiService, 'get').mockResolvedValue(response());
    const h = harness();
    await flushPromises();
    h.state.dismiss();
    expect(h.state.visible.value).toBe(false);
    expect(JSON.parse(localStorage.getItem('pymc_pref_releaseNotesSeen')!)).toContain(
      'repeater-1.1.5',
    );
    const other = harness(h.pinia);
    await flushPromises();
    expect(other.state.visible.value).toBe(false);
    await other.state.openManual();
    expect(other.state.visible.value).toBe(true);
  });
  it('retains dismissal in memory if browser storage is blocked', async () => {
    vi.spyOn(ApiService, 'get').mockResolvedValue(response());
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const h = harness();
    await flushPromises();
    h.state.dismiss();
    const other = harness(h.pinia);
    await flushPromises();
    expect(other.state.visible.value).toBe(false);
    await other.state.openManual();
    expect(other.state.release.value?.id).toBe('repeater-1.1.5');
  });
  it.each(['1.1.5.dev2', '1.1.4'])(
    'never automatically announces mismatched version %s, even with incorrect applicable flag',
    async (installed) => {
      const payload = { ...response(), installed };
      vi.spyOn(ApiService, 'get').mockResolvedValue(payload);
      const h = harness(undefined, ref(true), ref(installed));
      await flushPromises();
      expect(h.state.visible.value).toBe(false);
      await h.state.openManual();
      expect(h.state.preview.value).toBe(true);
      expect(h.state.visible.value).toBe(true);
    },
  );
  it('defers announcement until another visible modal closes, then cleans up its observer', async () => {
    vi.spyOn(ApiService, 'get').mockResolvedValue(response());
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const h = harness();
    await flushPromises();
    expect(h.state.visible.value).toBe(false);
    dialog.remove();
    await flushPromises();
    expect(h.state.visible.value).toBe(true);
    expect(disconnect).toHaveBeenCalled();
  });
  it('cleans up pending modal observation when the header unmounts', async () => {
    vi.spyOn(ApiService, 'get').mockResolvedValue(response());
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    const h = harness();
    await flushPromises();
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    h.wrapper.unmount();
    expect(disconnect).toHaveBeenCalled();
    dialog.remove();
    await flushPromises();
    expect(h.state.visible.value).toBe(false);
  });
  it('accepts stable optional-v matching but obeys a false applicable flag', async () => {
    const payload = { ...response(), installed: 'v1.1.5' };
    vi.spyOn(ApiService, 'get').mockResolvedValue(payload);
    const h = harness(undefined, ref(true), ref('v1.1.5'));
    await flushPromises();
    expect(h.state.visible.value).toBe(true);
    h.state.dismiss();
    const pinia = createPinia();
    const inapplicable = { ...payload, applicable: false };
    vi.spyOn(ApiService, 'get').mockResolvedValue(inapplicable);
    localStorage.clear();
    const other = harness(pinia, ref(true), ref('v1.1.5'));
    await flushPromises();
    expect(other.state.visible.value).toBe(false);
  });
  it('waits for established backdrop-only modals without dialog ARIA', async () => {
    vi.spyOn(ApiService, 'get').mockResolvedValue(response());
    const dialog = document.createElement('div');
    dialog.className = 'modal-backdrop-heavy';
    document.body.append(dialog);
    const h = harness();
    await flushPromises();
    expect(h.state.visible.value).toBe(false);
    dialog.remove();
    await flushPromises();
    expect(h.state.visible.value).toBe(true);
  });
  it('does not retry a failed manual request after logout and clears its loading state', async () => {
    let resolve!: (value: unknown) => void;
    const get = vi.spyOn(ApiService, 'get').mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }) as never,
    );
    const h = harness();
    await flushPromises();
    const manual = h.state.openManual();
    h.ready.value = false;
    await flushPromises();
    resolve(null);
    await manual;
    await flushPromises();
    expect(get).toHaveBeenCalledTimes(1);
    expect(h.state.loading.value).toBe(false);
    expect(h.state.visible.value).toBe(false);
  });
  it('ignores a late response after logout', async () => {
    let resolve!: (value: unknown) => void;
    vi.spyOn(ApiService, 'get').mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }) as never,
    );
    const h = harness();
    await flushPromises();
    h.ready.value = false;
    await flushPromises();
    resolve(response());
    await flushPromises();
    expect(h.state.visible.value).toBe(false);
  });
  it('has a quiet automatic failure and a usable manual empty state', async () => {
    const get = vi.spyOn(ApiService, 'get').mockRejectedValue(new Error('404'));
    const h = harness();
    await flushPromises();
    expect(h.state.visible.value).toBe(false);
    await h.state.openManual();
    expect(h.state.visible.value).toBe(true);
    expect(h.state.release.value).toBeNull();
    expect(h.state.loading.value).toBe(false);
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe('release notes data boundary', () => {
  it.each([
    null,
    { success: false },
    { ...response(), release: { ...release, schema_version: 2 } },
    { ...response(), release: { ...release, content: { en: { summary: 'incomplete' } } } },
  ])('ignores missing or malformed responses', (payload) => {
    expect(parseReleaseNotesResponse(payload)).toBeNull();
  });
  it('keeps English fallback when a translated content block is malformed', () => {
    const parsed = parseReleaseNotesResponse({
      ...response(),
      release: { ...release, content: { ...release.content, de: { summary: 'incomplete' } } },
    });
    expect(parsed?.release?.content.de).toBeUndefined();
    expect(parsed?.release?.content.en.summary).toBe('English summary');
  });
  it.each([
    'javascript:alert(1)',
    'http://github.com/person',
    'https://github.com.evil.test/person',
    'https://github.com@evil.test/person',
    'https://person:secret@github.com/',
    'https://github.com:8080/person',
    'not a URL',
  ])('leaves unsafe link %s as text', (url) => {
    expect(safeGithubUrl(url)).toBeUndefined();
  });
});
