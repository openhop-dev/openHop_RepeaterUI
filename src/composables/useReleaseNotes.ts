import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { useReleaseNotesStore } from '@/stores/releaseNotes';
import {
  stableVersionsMatch,
  type ReleaseNotes,
  type ReleaseNotesResponse,
} from '@/types/releaseNotes';

function anotherDialogVisible(): boolean {
  return [
    ...document.querySelectorAll<HTMLElement>(
      '[role="dialog"], [aria-modal="true"], .modal-backdrop, .modal-backdrop-heavy',
    ),
  ].some((dialog) => {
    for (let element: HTMLElement | null = dialog; element; element = element.parentElement) {
      if (element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  });
}

/** Header-scoped lifecycle and temporary modal deferral; the store owns session persistence. */
export function useReleaseNotes(ready: Readonly<Ref<boolean>>, installed: Readonly<Ref<string>>) {
  const store = useReleaseNotesStore();
  const visible = ref(false);
  const activated = ref(false);
  const loading = ref(false);
  const release = shallowRef<ReleaseNotes | null>(null);
  const applicable = ref(false);
  const preview = computed(() => release.value !== null && !applicable.value);
  let pending: ReleaseNotesResponse | null = null;
  let observer: MutationObserver | null = null;
  let generation = 0;

  function stopWaiting() {
    observer?.disconnect();
    observer = null;
    pending = null;
  }
  function apply(response: ReleaseNotesResponse | null) {
    loading.value = false;
    release.value = response?.release ?? null;
    applicable.value =
      !!response?.applicable &&
      !!response.release &&
      stableVersionsMatch(response.installed, response.release.version) &&
      stableVersionsMatch(installed.value, response.installed);
  }
  function tryAnnounce() {
    if (!pending || !ready.value) return;
    if (anotherDialogVisible()) {
      if (!observer) {
        observer = new MutationObserver(tryAnnounce);
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['style', 'class', 'hidden', 'aria-hidden', 'role', 'aria-modal'],
        });
      }
      return;
    }
    const response = pending;
    stopWaiting();
    if (!response.release || store.isSeen(response.release.id)) return;
    apply(response);
    activated.value = true;
    visible.value = true;
  }
  watch(
    [ready, installed],
    async ([isReady, version]) => {
      const current = ++generation;
      stopWaiting();
      if (!isReady) {
        loading.value = false;
        visible.value = false;
        return;
      }
      const response = await store.load(version);
      if (current !== generation || !ready.value || visible.value) return;
      if (
        !response?.applicable ||
        !response.release ||
        !stableVersionsMatch(version, response.installed) ||
        !stableVersionsMatch(response.installed, response.release.version) ||
        store.isSeen(response.release.id)
      )
        return;
      pending = response;
      tryAnnounce();
    },
    { immediate: true, flush: 'post' },
  );

  async function openManual() {
    if (!ready.value) return;
    const current = ++generation;
    stopWaiting();
    activated.value = true;
    release.value = null;
    applicable.value = false;
    visible.value = true;
    loading.value = true;
    // Cached successes are reusable. A missing endpoint can recover on a later manual attempt.
    const version = installed.value;
    const cached = await store.load(version);
    if (current !== generation || !ready.value) return;
    const response = cached?.release ? cached : await store.load(version, true);
    if (current !== generation || !ready.value) return;
    apply(response);
    loading.value = false;
  }
  function dismiss() {
    ++generation;
    stopWaiting();
    loading.value = false;
    if (release.value) store.markSeen(release.value.id);
    visible.value = false;
  }
  onScopeDispose(() => {
    ++generation;
    stopWaiting();
  });
  return { visible, activated, loading, release, preview, openManual, dismiss };
}
