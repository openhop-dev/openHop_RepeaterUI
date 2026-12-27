<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { Radio, RadioTower, CircleHelp } from '@lucide/vue';
import { graphConnections, layoutPaths, observerId, observerRadio } from '@/utils/pathExplorer';
import type { ExplorerPoint } from '@/utils/pathExplorer';
import type { PathReport, StoredPath } from '@/types/pathExplorer';

const props = defineProps<{
  report: PathReport;
  paths: StoredPath[];
  selected: string | null;
  focus: boolean;
  animate: boolean;
}>();
const emit = defineEmits<{ select: [id: string] }>();
const { t, locale } = useI18n();
const host = ref<HTMLElement | null>(null);
const width = ref(600);
const prefix = useId().replace(/[^a-z0-9]/gi, '');
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (!host.value) return;
  const resize = () => {
    width.value = Math.max(240, host.value?.clientWidth || 600);
  };
  resize();
  observer = new ResizeObserver(resize);
  observer.observe(host.value);
});
onBeforeUnmount(() => observer?.disconnect());
const mobile = computed(() => width.value < 600);
const layout = computed(() => layoutPaths(props.paths, width.value, mobile.value));
const nodes = computed(() => new Map(props.report.nodes.map((n) => [n.id, n])));
const focusedPaths = computed(() =>
  props.paths.filter(
    (p) => p.hops.includes(props.selected || '') || observerId(p) === props.selected,
  ),
);
const highlighted = computed(
  () => new Set(focusedPaths.value.flatMap((p) => [...p.hops, observerId(p)])),
);
const connections = computed(() => graphConnections(props.paths, layout.value.points));
const edges = computed(
  () => new Map(props.report.edges.map((e) => [`${e.source}>${e.target}`, e])),
);
const positions = computed(() => new Map(layout.value.points.map((p) => [p.id, p])));
function name(point: ExplorerPoint) {
  if (point.local) return t('pathExplorer.yourRepeater');
  const node = nodes.value.get(point.id);
  return node?.name || node?.hash || point.id;
}
function detail(point: ExplorerPoint) {
  if (point.local) return observerRadio(point.id) ?? t('pathExplorer.unattributed');
  const node = nodes.value.get(point.id);
  return node?.resolution === 'ambiguous'
    ? t('pathExplorer.candidates', { count: node.candidate_count })
    : node?.name
      ? node.hash
      : t('pathExplorer.unresolved');
}
function observationCount(id: string) {
  const n =
    nodes.value.get(id)?.observations ??
    props.report.edges.filter((e) => e.target === id).reduce((sum, e) => sum + e.observations, 0);
  return new Intl.NumberFormat(locale.value).format(n);
}
function curve(source: string, target: string) {
  const a = positions.value.get(source)!,
    b = positions.value.get(target)!;
  if (source === target)
    return `M${a.x - 30},${a.y - 26} C${a.x - 60},${a.y - 65} ${a.x + 60},${a.y - 65} ${a.x + 30},${a.y - 26}`;
  if (mobile.value) {
    if (Math.abs(a.y - b.y) < 1) {
      const direction = Math.sign(b.x - a.x) || 1;
      return `M${a.x + 56 * direction},${a.y} C${(a.x + b.x) / 2},${a.y + 30} ${(a.x + b.x) / 2},${b.y + 30} ${b.x - 56 * direction},${b.y}`;
    }
    const direction = Math.sign(b.y - a.y) || 1;
    const ay = a.y + 27 * direction,
      by = b.y - 27 * direction;
    return `M${a.x},${ay} C${a.x},${(ay + by) / 2} ${b.x},${(ay + by) / 2} ${b.x},${by}`;
  }
  const direction = Math.sign(b.x - a.x) || 1;
  return `M${a.x + 56 * direction},${a.y} C${(a.x + b.x) / 2},${a.y} ${(a.x + b.x) / 2},${b.y} ${b.x - 56 * direction},${b.y}`;
}
function isRelated(source: string, target: string) {
  return focusedPaths.value.some((p) => {
    const chain = [...p.hops, observerId(p)];
    return chain.some((id, i) => id === source && chain[i + 1] === target);
  });
}
</script>

<template>
  <div
    ref="host"
    class="path-graph"
    :class="{ 'is-animated': animate }"
    :style="{ height: `${layout.height}px` }"
    role="group"
    :aria-label="t('pathExplorer.graphLabel')"
    data-testid="path-graph"
  >
    <svg :viewBox="`0 0 ${width} ${layout.height}`" aria-hidden="true" class="path-lines">
      <defs>
        <marker
          v-for="kind in ['last_hop', 'sequence']"
          :id="`${prefix}-${kind}`"
          :key="kind"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="4"
          markerHeight="4"
          orient="auto"
        >
          <path d="M0 0 L10 5 L0 10 z" :class="`arrow-${kind}`" />
        </marker>
      </defs>
      <g
        v-for="edge in connections"
        :key="`${edge.source}>${edge.target}`"
        :class="{
          dimmed: focus && !isRelated(edge.source, edge.target),
          highlighted: isRelated(edge.source, edge.target),
        }"
      >
        <path
          :d="curve(edge.source, edge.target)"
          class="path-edge"
          :class="{ 'is-last-hop': edge.local }"
          :style="{
            strokeWidth: `${Math.min(5, 1.4 + Math.log10(1 + (edges.get(`${edge.source}>${edge.target}`)?.observations || 0)))}px`,
          }"
          :marker-end="`url(#${prefix}-${edge.local ? 'last_hop' : 'sequence'})`"
        />
        <path
          v-if="animate"
          :d="curve(edge.source, edge.target)"
          class="path-pulse"
          :class="{ 'is-last-hop': edge.local }"
        />
      </g>
    </svg>
    <button
      v-for="point in layout.points"
      :key="point.id"
      type="button"
      class="path-node"
      :class="{
        'is-local': point.local,
        'is-unresolved': !point.local && nodes.get(point.id)?.resolution !== 'matched',
        dimmed: focus && !highlighted.has(point.id),
      }"
      :style="{ left: `${point.x}px`, top: `${point.y}px` }"
      :aria-pressed="selected === point.id"
      :aria-label="`${name(point)} · ${detail(point)} · ${observationCount(point.id)} ${t('pathExplorer.observations')}`"
      :title="name(point)"
      @click="emit('select', point.id)"
    >
      <span class="path-node-title"
        ><Radio v-if="point.local" :size="13" /><CircleHelp
          v-else-if="nodes.get(point.id)?.resolution !== 'matched'"
          :size="13"
        /><RadioTower v-else :size="13" /><span>{{ name(point) }}</span></span
      >
      <span class="path-node-meta"
        ><span>{{ detail(point) }}</span
        ><span>{{ observationCount(point.id) }}</span></span
      >
    </button>
  </div>
</template>

<style scoped>
.path-graph {
  position: relative;
  min-width: 0;
  isolation: isolate;
  background-image: radial-gradient(
    color-mix(in srgb, var(--color-text-muted) 18%, transparent) 0.7px,
    transparent 0.7px
  );
  background-size: 20px 20px;
}
.path-lines {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
}
.path-edge {
  fill: none;
  stroke: var(--color-accent-purple);
  stroke-dasharray: 4 6;
  opacity: 0.5;
}
.path-edge.is-last-hop {
  stroke: var(--color-accent-cyan);
  stroke-dasharray: none;
}
.arrow-sequence {
  fill: var(--color-accent-purple);
}
.arrow-last_hop {
  fill: var(--color-accent-cyan);
}
.highlighted .path-edge {
  opacity: 1;
}
.dimmed {
  opacity: 0.2;
}
.path-pulse {
  fill: none;
  stroke: var(--color-accent-purple);
  stroke-width: 3;
  stroke-linecap: round;
  stroke-dasharray: 1 60;
  animation: path-flow 3s linear infinite;
}
.path-pulse.is-last-hop {
  stroke: var(--color-accent-cyan);
}
.path-node {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 112px;
  min-height: 54px;
  border: 1px solid var(--color-border-subtle);
  border-radius: 9px;
  padding: 9px 7px;
  background: var(--color-surface-elevated);
  color: var(--color-text-primary);
  text-align: left;
  box-shadow: 0 3px 12px color-mix(in srgb, var(--color-background) 55%, transparent);
}
.path-node:focus-visible {
  outline: 2px solid var(--color-accent-cyan);
  outline-offset: 3px;
}
.path-node[aria-pressed='true'] {
  border-color: var(--color-accent-cyan);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-accent-cyan) 12%, transparent);
}
.path-node.is-local {
  border-color: color-mix(in srgb, var(--color-accent-cyan) 55%, var(--color-border-subtle));
}
.path-node.is-unresolved {
  border-style: dashed;
}
.path-node-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
}
.path-node-title svg {
  color: var(--color-accent-purple);
  flex: none;
}
.is-local .path-node-title svg {
  color: var(--color-accent-cyan);
}
.is-unresolved .path-node-title svg {
  color: var(--color-accent-amber);
}
.path-node-title span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.path-node-meta {
  display: flex;
  justify-content: space-between;
  gap: 4px;
  margin-top: 4px;
  font-size: 10px;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}
.path-node-meta > span:first-child {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@keyframes path-flow {
  from {
    stroke-dashoffset: 120;
  }
  to {
    stroke-dashoffset: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .path-pulse {
    animation: none;
    display: none;
  }
}
</style>
