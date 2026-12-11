import type { ConstellationId } from '@/utils/gnss';

/**
 * The design token each satellite system is drawn in. Hue identifies the
 * system; whether a satellite is in the fix is always carried by shape
 * (filled or hollow), never by colour, so the encoding survives themes where
 * two tokens share a hue.
 */
export const CONSTELLATION_COLOR: Record<ConstellationId, string> = {
  gps: 'var(--color-primary)',
  glonass: 'var(--color-accent-orange)',
  galileo: 'var(--color-accent-purple)',
  beidou: 'var(--color-accent-cyan)',
  qzss: 'var(--color-accent-green-light)',
  navic: 'var(--color-accent-amber)',
  sbas: 'var(--color-secondary)',
  unknown: 'var(--color-text-muted)',
};

export type Rgb = [number, number, number];

/**
 * Resolve any CSS colour expression (a token, color-mix(), a keyword) to sRGB
 * components in 0..1 by letting the browser compute it on a probe element.
 */
export function resolveCssColor(probe: HTMLElement, expression: string, fallback: Rgb): Rgb {
  probe.style.color = '';
  probe.style.color = expression;
  const computed = window.getComputedStyle(probe).color;
  const legacy = computed.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (legacy) return [Number(legacy[1]) / 255, Number(legacy[2]) / 255, Number(legacy[3]) / 255];
  const modern = computed.match(/^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)/);
  if (modern) return [Number(modern[1]), Number(modern[2]), Number(modern[3])];
  return fallback;
}
