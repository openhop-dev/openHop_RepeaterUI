import { ref } from 'vue';

export function useCopyToClipboard(resetMs = 2000) {
  const copied = ref(false);

  const copy = async (text: string): Promise<void> => {
    copied.value = false;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      const focused = document.activeElement;
      el.value = text;
      el.readOnly = true;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      try {
        el.select();
        if (!document.execCommand('copy')) return;
      } catch {
        return;
      } finally {
        el.remove();
        if (focused instanceof HTMLElement) focused.focus();
      }
    }
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, resetMs);
  };

  return { copy, copied };
}
