<script setup lang="ts">
import { uiMessage, useUiMessageRef, UiMessageError } from '@/composables/useScreenMessages';
import { useI18n } from 'vue-i18n';
const { t, locale } = useI18n();
import { ref, onMounted, onBeforeUnmount, computed, nextTick, markRaw, toRaw, watch } from 'vue';
import { streamingGet } from '@/utils/streamingFetch';
import { formatBytes } from '@/utils/formatters';
import SparklineChart from '@/components/ui/Sparkline.vue';
import ChartCard from '@/components/ui/ChartCard.vue';
import NetworkUsageCard from '@/components/ui/NetworkUsageCard.vue';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  BarController,
  DoughnutController,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  BarElement,
  Filler,
  TimeScale,
} from 'chart.js';
import 'chartjs-adapter-date-fns';
import { useManagedPolling } from '@/composables/useManagedPolling';
import { useTheme } from '@/composables/useTheme';

defineOptions({ name: 'SystemStatsView' });

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  BarController,
  DoughnutController,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  BarElement,
  Filler,
  TimeScale,
);

interface HardwareStats {
  cpu: {
    usage_percent: number;
    count: number;
    frequency: number;
    load_avg: {
      '1min': number;
      '5min': number;
      '15min': number;
    };
  };
  memory: {
    total: number;
    available: number;
    used: number;
    usage_percent: number;
  };
  disk: {
    total: number;
    used: number;
    free: number;
    usage_percent: number;
  };
  network: {
    bytes_sent: number;
    bytes_recv: number;
    packets_sent: number;
    packets_recv: number;
  };
  system: {
    uptime: number;
    boot_time: number;
  };
  temperatures?: {
    [key: string]: number;
  };
}

interface ProcessInfo {
  pid: number;
  name: string;
  cpu_percent: number;
  memory_percent: number;
  memory_mb: number;
}

interface ProcessesResponse {
  processes: ProcessInfo[];
  total_processes: number;
}

const { themeId } = useTheme();

const cssVar = (name: string, fallback: string): string => {
  if (typeof window === 'undefined') return fallback;
  return window.getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
};

// Theme-aware chrome colours (axis labels, legend text). Re-evaluated at chart creation/rebuild time.
const getChartChrome = () => {
  return {
    labelColor: cssVar('--color-text-muted', 'gray'),
    textColor: cssVar('--color-text-secondary', 'gainsboro'),
  };
};

// Chart palette — fixed vibrant colours, same in both light and dark mode.
// Matches the pattern used in Statistics.vue and StatsCards.vue.
const CHART_COLORS = {
  cpu: 'var(--color-accent-cyan)',
  memory: 'var(--color-accent-green)',
  disk: 'var(--color-accent-red)',
  free: 'var(--color-accent-green)',
  uptime: 'var(--color-accent-purple)',
} as const;

// Hardware stats data
const hardwareStats = ref<HardwareStats | null>(null);
const processesData = ref<ProcessesResponse | null>(null);
const historicalData = ref<HardwareStats[]>([]);
const previousProcessesData = ref<ProcessesResponse | null>(null);

// Chart loading states
const chartLoadingStates = ref({
  cpuChart: true,
  memoryChart: true,
  diskChart: false,
  processChart: true,
});

// Per-chart error and status states
const cpuChartError = useUiMessageRef(t, null);
const memoryChartError = useUiMessageRef(t, null);
const cpuChartStatus = useUiMessageRef(t, uiMessage('screens.SystemStats.connecting'));
const memoryChartStatus = useUiMessageRef(t, uiMessage('screens.SystemStats.connecting'));

// Chart instances
const cpuChart = ref<ChartJS | null>(null);
const memoryChart = ref<ChartJS | null>(null);

// Canvas refs
const cpuCanvasRef = ref<HTMLCanvasElement | null>(null);
const memoryCanvasRef = ref<HTMLCanvasElement | null>(null);
const diskCanvasRef = ref<HTMLDivElement | null>(null);

// Computed values for cards
const systemStats = computed(() => {
  if (!hardwareStats.value) {
    return {
      cpuUsage: 0,
      memoryUsage: 0,
      diskUsage: 0,
      uptime: 0,
    };
  }

  return {
    cpuUsage: hardwareStats.value.cpu.usage_percent,
    memoryUsage: hardwareStats.value.memory.usage_percent,
    diskUsage: hardwareStats.value.disk.usage_percent,
    uptime: hardwareStats.value.system.uptime,
  };
});

// Sparkline data from historical stats
const sparklineData = computed(() => {
  if (historicalData.value.length === 0) {
    return {
      cpu: [],
      memory: [],
      disk: [],
      network: [],
    };
  }

  return {
    cpu: historicalData.value.map((stat) => stat.cpu.usage_percent),
    memory: historicalData.value.map((stat) => stat.memory.usage_percent),
    disk: historicalData.value.map((stat) => stat.disk.usage_percent),
    network: historicalData.value.map((stat) => stat.network.bytes_recv / 1024 / 1024), // MB
  };
});

const windowLabel = computed(() => {
  const n = historicalData.value.length;
  if (n < 2) return '';
  const seconds = n * 5;
  return seconds < 120 ? t('screens.SystemStats.last_value1_s', { value1: seconds }) : t('screens.SystemStats.last_value1_m', { value1: Math.round(seconds / 60) });
});

const formatUptime = (seconds: number): string => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);

  if (days > 0) {
    return `${days}d ${hours}h ${mins}m`;
  } else if (hours > 0) {
    return `${hours}h ${mins}m`;
  } else {
    return `${mins}m`;
  }
};

// Fetch hardware stats
const fetchHardwareStats = async () => {
  cpuChartStatus.value = uiMessage('screens.SystemStats.connecting');
  memoryChartStatus.value = uiMessage('screens.SystemStats.connecting');
  try {
    const response = await streamingGet('/hardware_stats', undefined, {
      onPhaseChange: (phase) => {
        const status = phase === 'receiving' ? uiMessage('screens.SystemStats.receiving_data') : uiMessage('screens.SystemStats.connecting');
        cpuChartStatus.value = status;
        memoryChartStatus.value = status;
      },
    });

    if (response?.success && response.data) {
      const newStats = response.data as HardwareStats;
      hardwareStats.value = newStats;

      historicalData.value.push(newStats);
      if (historicalData.value.length > 20) {
        historicalData.value.shift();
      }

      cpuChartError.value = null;
      memoryChartError.value = null;
      await nextTick();
      updateCharts();
    } else {
      cpuChartError.value = uiMessage('screens.SystemStats.no_data_in_server_response');
      memoryChartError.value = uiMessage('screens.SystemStats.no_data_in_server_response');
    }
  } catch (err) {
    const msg = err instanceof UiMessageError ? err.uiMessage : err instanceof Error ? err.message : uiMessage('screens.SystemStats.failed_to_load_data');
    cpuChartError.value = msg;
    memoryChartError.value = msg;
  } finally {
    chartLoadingStates.value.cpuChart = false;
    chartLoadingStates.value.memoryChart = false;
  }
};

// Fetch process data
const fetchProcessStats = async () => {
  try {
    const response = await streamingGet('/hardware_processes');

    if (response?.success && response.data) {
      previousProcessesData.value = processesData.value;
      processesData.value = response.data as ProcessesResponse;
    }
  } catch (err) {
    console.error('Failed to fetch process stats:', err);
  } finally {
    chartLoadingStates.value.processChart = false;
  }
};

// Helper to check if a process value has changed
const hasProcessValueChanged = (process: ProcessInfo, field: keyof ProcessInfo): boolean => {
  if (!previousProcessesData.value) return false;

  const prevProcess = previousProcessesData.value.processes.find((p) => p.pid === process.pid);
  if (!prevProcess) return true; // New process

  return prevProcess[field] !== process[field];
};

// Fire both fetches independently — no Promise.all bottleneck
const fetchAllData = () => {
  void fetchHardwareStats();
  void fetchProcessStats();
};

// Update all charts
const updateCharts = () => {
  if (hardwareStats.value) {
    updateCpuChart();
    updateMemoryChart();
    updateDiskChart();
  }
};

// CPU Chart
const updateCpuChart = () => {
  if (!cpuCanvasRef.value || !hardwareStats.value) {
    chartLoadingStates.value.cpuChart = false;
    return;
  }

  const ctx = cpuCanvasRef.value.getContext('2d');
  if (!ctx) {
    chartLoadingStates.value.cpuChart = false;
    return;
  }

  const currentUsage = hardwareStats.value.cpu.usage_percent;
  const remaining = 100 - currentUsage;

  if (cpuChart.value) {
    try {
      cpuChart.value.data.datasets[0].data = [currentUsage, remaining];
      cpuChart.value.data.labels = [t('screens.SystemStats.used'), t('screens.SystemStats.available')];
      cpuChart.value.options.locale = locale.value;
      cpuChart.value.update('none');
      return;
    } catch (error) {
      console.warn('Failed to update CPU chart, recreating...', error);
      cpuChart.value.destroy();
      cpuChart.value = null;
    }
  }

  const cpuColor = cssVar('--color-accent-cyan', 'deepskyblue');
  const chrome = getChartChrome();
  const availableBg = cssVar('--color-background-mute', 'lightgray');
  const availableBorder = cssVar('--color-border', 'gray');

  try {
    const chartInstance = new ChartJS(ctx, {
      type: 'doughnut',
      data: {
        labels: [t('screens.SystemStats.used'), t('screens.SystemStats.available')],
        datasets: [
          {
            data: [currentUsage, remaining],
            backgroundColor: [cpuColor, availableBg],
            borderColor: [cpuColor, availableBorder],
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '70%',
        animation: {
          animateRotate: false,
          animateScale: false,
          duration: 0,
        },
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            callbacks: {
              label: function (context) {
                return `${context.label}: ${context.parsed.toFixed(1)}%`;
              },
            },
          },
        },
      },
      plugins: [
        {
          id: 'centerText',
          beforeDraw: function (chart) {
            const ctx = chart.ctx;
            ctx.save();

            const liveUsage = chart.data.datasets[0].data[0] as number;
            const centerX = (chart.chartArea.left + chart.chartArea.right) / 2;
            const centerY = (chart.chartArea.top + chart.chartArea.bottom) / 2;

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = cpuColor;
            ctx.font = 'bold 18px sans-serif';
            ctx.fillText(`${liveUsage.toFixed(1)}%`, centerX, centerY - 5);

            ctx.fillStyle = chrome.labelColor;
            ctx.font = '10px sans-serif';
            ctx.fillText('CPU', centerX, centerY + 12);

            ctx.restore();
          },
        },
      ],
    });

    cpuChart.value = markRaw(chartInstance);
    cpuChartError.value = null;
    chartLoadingStates.value.cpuChart = false;
  } catch (error) {
    console.error('Error creating CPU chart:', error);
    cpuChartError.value = uiMessage('screens.SystemStats.failed_to_create_cpu_chart');
    chartLoadingStates.value.cpuChart = false;
  }
};

// Memory Chart
const updateMemoryChart = () => {
  if (!memoryCanvasRef.value || !hardwareStats.value) {
    chartLoadingStates.value.memoryChart = false;
    return;
  }

  const ctx = memoryCanvasRef.value.getContext('2d');
  if (!ctx) {
    chartLoadingStates.value.memoryChart = false;
    return;
  }

  const currentUsage = hardwareStats.value.memory.usage_percent;
  const remaining = 100 - currentUsage;

  if (memoryChart.value) {
    try {
      memoryChart.value.data.datasets[0].data = [currentUsage, remaining];
      memoryChart.value.data.labels = [t('screens.SystemStats.used'), t('screens.SystemStats.available')];
      memoryChart.value.options.locale = locale.value;
      memoryChart.value.update('none');
      return;
    } catch (error) {
      console.warn('Failed to update Memory chart, recreating...', error);
      memoryChart.value.destroy();
      memoryChart.value = null;
    }
  }

  const memoryColor = cssVar('--color-accent-green', 'limegreen');
  const chrome = getChartChrome();
  const availableBg = cssVar('--color-background-mute', 'lightgray');
  const availableBorder = cssVar('--color-border', 'gray');

  try {
    const chartInstance = new ChartJS(ctx, {
      type: 'doughnut',
      data: {
        labels: [t('screens.SystemStats.used'), t('screens.SystemStats.available')],
        datasets: [
          {
            data: [currentUsage, remaining],
            backgroundColor: [memoryColor, availableBg],
            borderColor: [memoryColor, availableBorder],
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '70%',
        animation: {
          animateRotate: false,
          animateScale: false,
          duration: 0,
        },
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            callbacks: {
              label: function (context) {
                return `${context.label}: ${context.parsed.toFixed(1)}%`;
              },
            },
          },
        },
      },
      plugins: [
        {
          id: 'centerText',
          beforeDraw: function (chart) {
            const ctx = chart.ctx;
            ctx.save();

            const liveUsage = chart.data.datasets[0].data[0] as number;
            const centerX = (chart.chartArea.left + chart.chartArea.right) / 2;
            const centerY = (chart.chartArea.top + chart.chartArea.bottom) / 2;

            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = memoryColor;
            ctx.font = 'bold 18px sans-serif';
            ctx.fillText(`${liveUsage.toFixed(1)}%`, centerX, centerY - 5);

            ctx.fillStyle = chrome.labelColor;
            ctx.font = '10px sans-serif';
            ctx.fillText(t('screens.SystemStats.memory_label'), centerX, centerY + 12);

            ctx.restore();
          },
        },
      ],
    });

    memoryChart.value = markRaw(chartInstance);
    memoryChartError.value = null;
    chartLoadingStates.value.memoryChart = false;
  } catch (error) {
    console.error('Error creating Memory chart:', error);
    memoryChartError.value = uiMessage('screens.SystemStats.failed_to_create_memory_chart');
    chartLoadingStates.value.memoryChart = false;
  }
};

// Disk Chart (Plotly)
const updateDiskChart = () => {
  if (!diskCanvasRef.value || !hardwareStats.value) {
    return;
  }

  const textColor = getChartChrome().textColor;

  try {
    import('plotly.js-dist-min').then((PlotlyModule: { default?: any } | any) => {
      const Plotly = PlotlyModule.default || PlotlyModule;
      const disk = hardwareStats.value!.disk;

      const data = [
        {
          type: 'pie',
          labels: [t('screens.SystemStats.used'), t('screens.SystemStats.free')],
          values: [disk.used, disk.free],
          marker: {
            colors: [
              cssVar('--color-accent-red', 'tomato'),
              cssVar('--color-accent-green', 'limegreen'),
            ],
          },
          hovertemplate:
            '<b>%{label}</b><br>' + t('screens.SystemStats.size') + ': %{value}<br>' + t('screens.SystemStats.percentage') + ': %{percent}<extra></extra>',
          textinfo: 'label+percent',
          textposition: 'auto',
          hole: 0.4,
        },
      ];

      const layout = {
        title: {
          text: '',
          font: { color: textColor },
        },
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: {
          color: textColor,
          size: 11,
        },
        margin: { t: 20, b: 20, l: 20, r: 20 },
        showlegend: true,
        legend: {
          orientation: 'h',
          x: 0,
          y: -0.2,
          font: {
            color: textColor,
            size: 10,
          },
        },
      };

      const config = {
        responsive: true,
        displayModeBar: false,
        staticPlot: false,
      };

      Plotly.react(diskCanvasRef.value!, data, layout, config);
    });
  } catch (error) {
    console.error('Error creating disk chart:', error);
  }
};

// Destroy all charts
const destroyAllCharts = () => {
  try {
    if (cpuChart.value) {
      cpuChart.value.destroy();
      cpuChart.value = null;
    }
    if (memoryChart.value) {
      memoryChart.value.destroy();
      memoryChart.value = null;
    }
    if (diskCanvasRef.value) {
      try {
        import('plotly.js-dist-min')
          .then((PlotlyModule: { default?: unknown } | unknown) => {
            const Plotly = (PlotlyModule as { default?: any })?.default || (PlotlyModule as any);
            if (Plotly?.purge) {
              Plotly.purge(diskCanvasRef.value!);
            }
          })
          .catch(() => {});
      } catch {
        // Ignore errors during cleanup
      }
    }
  } catch (e) {
    console.error('Error destroying charts:', e);
  }
};

// Rebuild charts when theme changes
watch(locale, () => { nextTick(() => updateCharts()); });

watch(themeId, () => {
  destroyAllCharts();
  nextTick(() => updateCharts());
});

// Stored resize handler — named reference required for removeEventListener to work
const handleResize = () => {
  setTimeout(() => {
    toRaw(cpuChart.value)?.resize();
    toRaw(memoryChart.value)?.resize();

    try {
      import('plotly.js-dist-min')
        .then((PlotlyModule: { default?: unknown } | unknown) => {
          const Plotly = (PlotlyModule as { default?: unknown })?.default || PlotlyModule;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          if ((Plotly as any)?.Plots) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (Plotly as any).Plots.resize(diskCanvasRef.value!);
          }
        })
        .catch(() => {});
    } catch {
      // Ignore resize errors
    }
  }, 100);
};

useManagedPolling(fetchAllData, { intervalMs: 5000, immediate: true });

onMounted(async () => {
  await nextTick();
  window.addEventListener('resize', handleResize);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize);
  destroyAllCharts();
});
</script>

<template>
  <div class="screen-mobile-page p-6 space-y-6">
    <!-- Header -->
    <div class="flex flex-wrap justify-between items-center">
      <h2 class="text-2xl font-bold text-content-primary"> {{ t('screens.SystemStats.system_statistics') }} </h2>
      <div class="text-content-secondary dark:text-content-muted text-sm"> {{ t('screens.SystemStats.updates_every_5_seconds') }} </div>
    </div>

    <!-- Top Stats Cards with Sparklines -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <!-- CPU Usage -->
      <SparklineChart
        :title="t('screens.SystemStats.cpu_usage')"
        :value="`${systemStats.cpuUsage.toFixed(1)}%`"
        :color="CHART_COLORS.cpu"
        :data="sparklineData.cpu"
        :min-y="0"
        :max-y="100"
        :subtitle="windowLabel"
      />

      <!-- Memory Usage -->
      <SparklineChart
        :title="t('screens.SystemStats.memory_usage')"
        :value="`${systemStats.memoryUsage.toFixed(1)}%`"
        :color="CHART_COLORS.memory"
        :data="sparklineData.memory"
        :min-y="0"
        :max-y="100"
        :subtitle="windowLabel"
      />

      <!-- Disk Usage -->
      <SparklineChart
        :title="t('screens.SystemStats.disk_usage')"
        :value="`${systemStats.diskUsage.toFixed(1)}%`"
        :color="CHART_COLORS.disk"
        :data="sparklineData.disk"
        :min-y="0"
        :max-y="100"
        :subtitle="windowLabel"
      />

      <!-- System Uptime -->
      <SparklineChart
        :title="t('screens.SystemStats.uptime')"
        :value="formatUptime(systemStats.uptime)"
        :color="CHART_COLORS.uptime"
        :data="[]"
        :show-chart="false"
      />
    </div>

    <!-- System Information Cards -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <!-- CPU Details -->
      <div class="glass-card rounded-[15px] p-6">
        <h3 class="text-content-primary text-xl font-semibold mb-4"> {{ t('screens.SystemStats.cpu_performance') }} </h3>

        <!-- CPU Chart -->
        <ChartCard
          class="h-32 mb-4"
          :is-loading="chartLoadingStates.cpuChart"
          :error="cpuChartError"
          :status="cpuChartStatus"
          @retry="fetchHardwareStats"
        >
          <canvas ref="cpuCanvasRef" class="w-full h-full"></canvas>
        </ChartCard>

        <!-- CPU Stats -->
        <div v-if="hardwareStats" class="grid grid-cols-2 gap-4 text-sm">
          <div>
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.cpu_count') }}</div>
            <div class="text-content-primary font-semibold">
              {{ t('screens.SystemStats.value1_cores', { value1: hardwareStats.cpu.count }) }} </div>
          </div>
          <div>
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.frequency') }}</div>
            <div class="text-content-primary font-semibold">
              {{ t('screens.SystemStats.value1_mhz', { value1: hardwareStats.cpu.frequency.toFixed(0) }) }} </div>
          </div>
          <div>
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.load_1m') }}</div>
            <div class="text-content-primary font-semibold">
              {{ hardwareStats.cpu.load_avg['1min'].toFixed(2) }}
            </div>
          </div>
          <div>
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.load_5m') }}</div>
            <div class="text-content-primary font-semibold">
              {{ hardwareStats.cpu.load_avg['5min'].toFixed(2) }}
            </div>
          </div>
        </div>
      </div>

      <!-- Memory Details -->
      <div class="glass-card rounded-[15px] p-6">
        <h3 class="text-content-primary text-xl font-semibold mb-4"> {{ t('screens.SystemStats.memory_usage') }} </h3>

        <!-- Memory Chart -->
        <ChartCard
          class="h-32 mb-4"
          :is-loading="chartLoadingStates.memoryChart"
          :error="memoryChartError"
          :status="memoryChartStatus"
          @retry="fetchHardwareStats"
        >
          <canvas ref="memoryCanvasRef" class="w-full h-full"></canvas>
        </ChartCard>

        <!-- Memory Stats -->
        <div v-if="hardwareStats" class="grid grid-cols-2 gap-4 text-sm">
          <div>
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.total') }}</div>
            <div class="text-content-primary font-semibold">
              {{ formatBytes(hardwareStats.memory.total) }}
            </div>
          </div>
          <div>
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.used') }}</div>
            <div class="text-content-primary font-semibold">
              {{ formatBytes(hardwareStats.memory.used) }}
            </div>
          </div>
          <div>
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.available') }}</div>
            <div class="text-content-primary font-semibold">
              {{ formatBytes(hardwareStats.memory.available) }}
            </div>
          </div>
          <div>
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.usage') }}</div>
            <div class="text-content-primary font-semibold">
              {{ hardwareStats.memory.usage_percent.toFixed(1) }}%
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Storage and Network Section -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <!-- Disk Usage -->
      <div class="glass-card rounded-[15px] p-6">
        <h3 class="text-content-primary text-xl font-semibold mb-4"> {{ t('screens.SystemStats.storage_usage') }} </h3>

        <!-- Disk Chart -->
        <div class="relative h-48">
          <div ref="diskCanvasRef" class="w-full h-full"></div>
        </div>

        <!-- Disk Stats -->
        <div v-if="hardwareStats" class="grid grid-cols-3 gap-4 text-sm mt-4">
          <div class="text-center">
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.total') }}</div>
            <div class="text-content-primary font-semibold">
              {{ formatBytes(hardwareStats.disk.total) }}
            </div>
          </div>
          <div class="text-center">
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.used') }}</div>
            <div class="font-semibold text-accent-red">
              {{ formatBytes(hardwareStats.disk.used) }}
            </div>
          </div>
          <div class="text-center">
            <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.free') }}</div>
            <div class="font-semibold text-accent-green">
              {{ formatBytes(hardwareStats.disk.free) }}
            </div>
          </div>
        </div>
      </div>

      <!-- Network Stats -->
      <div class="glass-card rounded-[15px] p-6">
        <h3 class="text-content-primary text-xl font-semibold mb-4"> {{ t('screens.SystemStats.network_statistics') }} </h3>

        <div v-if="hardwareStats" class="space-y-4">
          <div class="grid grid-cols-2 gap-4 text-sm">
            <div>
              <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.bytes_sent') }}</div>
              <div class="text-content-primary font-semibold">
                {{ formatBytes(hardwareStats.network.bytes_sent) }}
              </div>
            </div>
            <div>
              <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.bytes_received') }}</div>
              <div class="text-content-primary font-semibold">
                {{ formatBytes(hardwareStats.network.bytes_recv) }}
              </div>
            </div>
            <div>
              <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.packets_sent') }}</div>
              <div class="text-content-primary font-semibold">
                {{ hardwareStats.network.packets_sent.toLocaleString(locale) }}
              </div>
            </div>
            <div>
              <div class="text-content-secondary dark:text-content-muted">{{ t('screens.SystemStats.packets_received') }}</div>
              <div class="text-content-primary font-semibold">
                {{ hardwareStats.network.packets_recv.toLocaleString(locale) }}
              </div>
            </div>
          </div>

          <!-- Temperature if available -->
          <div
            v-if="hardwareStats.temperatures && Object.keys(hardwareStats.temperatures).length > 0"
            class="pt-4 border-t border-stroke-subtle dark:border-stroke/opacity-light"
          >
            <div class="text-content-secondary dark:text-content-muted mb-2"> {{ t('screens.SystemStats.system_temperatures') }} </div>
            <div class="grid grid-cols-2 gap-2 text-sm">
              <div v-for="(temp, sensor) in hardwareStats.temperatures" :key="sensor">
                <span class="text-content-secondary dark:text-content-muted">{{ sensor }}:</span>
                <span class="text-content-primary font-semibold ml-1"
                  >{{ t('screens.SystemStats.value1_c', { value1: temp.toFixed(1) }) }}</span
                >
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <NetworkUsageCard />

    <!-- Top Processes Section -->
    <div class="glass-card rounded-[15px] p-6">
      <h3 class="text-content-primary text-xl font-semibold mb-4"> {{ t('screens.SystemStats.top_processes') }} </h3>

      <div
        v-if="processesData?.processes && processesData.processes.length > 0"
        class="overflow-x-auto"
      >
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-stroke-subtle dark:border-stroke/opacity-light">
              <th class="text-left text-content-secondary dark:text-content-muted py-2">{{ t('screens.SystemStats.pid') }}</th>
              <th class="text-left text-content-secondary dark:text-content-muted py-2">{{ t('screens.SystemStats.name') }}</th>
              <th class="text-center text-content-secondary dark:text-content-muted py-2">{{ t('screens.SystemStats.cpu') }}</th>
              <th class="text-center text-content-secondary dark:text-content-muted py-2"> {{ t('screens.SystemStats.memory') }} </th>
              <th class="text-right text-content-secondary dark:text-content-muted py-2">{{ t('screens.SystemStats.memory_2') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="process in processesData.processes.slice(0, 10)"
              :key="process.pid"
              class="border-b border-stroke-subtle dark:border-white/opacity-light process-row"
            >
              <td
                class="text-content-secondary dark:text-content-primary/opacity-heavy py-2 transition-all duration-300"
              >
                {{ process.pid }}
              </td>
              <td
                class="text-content-primary font-semibold py-2 transition-all duration-300"
              >
                {{ process.name }}
              </td>
              <td
                class="text-center text-secondary py-2 transition-all duration-300"
              >
                <span
                  class="cpu-value"
                  :class="{ 'value-updated': hasProcessValueChanged(process, 'cpu_percent') }"
                >
                  {{ process.cpu_percent.toFixed(1) }}%
                </span>
              </td>
              <td
                class="text-center text-accent-green py-2 transition-all duration-300"
              >
                <span
                  class="memory-value"
                  :class="{ 'value-updated': hasProcessValueChanged(process, 'memory_percent') }"
                >
                  {{ process.memory_percent.toFixed(1) }}%
                </span>
              </td>
              <td
                class="text-right text-content-secondary dark:text-content-primary/opacity-heavy py-2 transition-all duration-300"
              >
                <span :class="{ 'value-updated': hasProcessValueChanged(process, 'memory_mb') }">
                  {{ t('screens.SystemStats.value1_mb', { value1: process.memory_mb.toFixed(1) }) }} </span>
              </td>
            </tr>
          </tbody>
        </table>

        <div
          v-if="processesData.total_processes"
          class="mt-4 text-center text-content-secondary dark:text-content-muted text-sm transition-all duration-300"
        > {{ t('screens.SystemStats.showing_top_10_of_value1_total_processes', { value1: processesData.total_processes }) }} </div>
      </div>

      <div
        v-else-if="!chartLoadingStates.processChart"
        class="text-center text-content-secondary dark:text-content-muted py-8"
      > {{ t('screens.SystemStats.no_process_data_available') }} </div>
    </div>
  </div>
</template>

<style scoped>
.screen-mobile-page { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
.screen-mobile-page :deep(.grid > *) { min-width: 0; }
.screen-mobile-dialog { max-height: 88dvh; overflow-y: auto; overscroll-behavior: contain; }
@media (max-width: 639px) {
  .screen-mobile-page :is(button, select, input:not([type='checkbox']):not([type='radio']), textarea),
  .screen-mobile-dialog :is(button, select, input:not([type='checkbox']):not([type='radio'])) { min-height: 44px; }
  .screen-mobile-page :is(input, select, textarea) { min-width: 0; max-width: 100%; }
  .screen-mobile-page .overflow-x-auto { max-height: 68dvh; overflow: auto; overscroll-behavior: contain; }
  .screen-mobile-page label:has(input[type='checkbox']) { min-height: 44px; }
  .screen-mobile-dialog { max-width: 100%; }
}

/* Subtle pulse animation for chart containers */
.chart-updating {
  animation: subtle-pulse 0.8s ease-in-out;
}

@keyframes subtle-pulse {
  0% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.02);
  }
  100% {
    transform: scale(1);
  }
}

/* Process table animations */
.process-row {
  transition: all 0.3s ease;
}

.process-row:hover {
  background: color-mix(in srgb, var(--color-background) 15%, transparent);
  transform: translateX(2px);
}

.dark .process-row:hover {
  background: color-mix(in srgb, var(--color-surface) 20%, transparent);
}

/* Vue transition animations for process rows */
.process-row-enter-active,
.process-row-leave-active {
  transition: all 0.4s ease;
}

.process-row-enter-from {
  opacity: 0;
  transform: translateY(-10px) scale(0.95);
}

.process-row-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.95);
}

.process-row-move {
  transition: transform 0.4s ease;
}

/* Highlight changing values */
.cpu-value,
.memory-value {
  transition: all 0.3s ease;
  padding: 2px 6px;
  border-radius: 4px;
}

.cpu-value:hover,
.memory-value:hover {
  background: color-mix(in srgb, var(--color-secondary) 10%, transparent);
  transform: scale(1.05);
}

/* Subtle glow effect for updated values */
@keyframes value-update {
  0% {
    background: color-mix(in srgb, var(--color-secondary) 30%, transparent);
  }
  100% {
    background: transparent;
  }
}

.value-updated {
  animation: value-update 0.6s ease-out;
}
</style>
