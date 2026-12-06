import { computed, shallowRef, type WritableComputedRef } from 'vue';

export interface UiMessage {
  readonly kind: 'ui-message';
  readonly key: string;
  readonly params: Record<string, unknown>;
}
export type ScreenMessage = string | UiMessage;
type Translate = (key: string, params: Record<string, unknown>) => string;

/** Keep frontend message identity separate from untrusted backend text. */
export function uiMessage(key: string, params: Record<string, unknown> = {}): UiMessage {
  return { kind: 'ui-message', key, params };
}

export function resolveUiMessage(t: Translate, value: ScreenMessage): string {
  if (typeof value === 'string') return value;
  const params = Object.fromEntries(Object.entries(value.params).map(([key, param]) => [
    key,
    param && typeof param === 'object' && 'kind' in param && param.kind === 'ui-message'
      ? resolveUiMessage(t, param as UiMessage) : param,
  ]));
  return t(value.key, params);
}

export function useUiMessageRef(t: Translate, initial: ScreenMessage): WritableComputedRef<string, ScreenMessage>;
export function useUiMessageRef(t: Translate, initial: ScreenMessage | null): WritableComputedRef<string | null, ScreenMessage | null>;
export function useUiMessageRef(t: Translate, initial: ScreenMessage | null) {
  const source = shallowRef(initial);
  return computed({
    get: () => source.value === null ? null : resolveUiMessage(t, source.value),
    set: (value: ScreenMessage | null) => { source.value = value; },
  });
}

/** A local validation/transport fallback can retain identity through a catch. */
export class UiMessageError extends Error {
  constructor(readonly uiMessage: ScreenMessage) {
    super(typeof uiMessage === 'string' ? uiMessage : uiMessage.key);
    this.name = 'UiMessageError';
  }
}
