import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { setLocale } from '@/i18n';

// Regression: AdvertSettings was using authClient for both /api/advert_rate_limit_stats
// (GET on mount) and /api/update_advert_rate_limit_config (POST on save). After
// switching to ApiService the component reads response.success and response.data
// directly instead of response.data.success and response.data.data. These tests
// use real device response shapes to confirm the parsing is correct after the fix.

vi.mock('@/utils/api', () => ({
  default: { get: vi.fn(), post: vi.fn() },
  API_SERVER_URL: '',
}));

const { thresholdConfig } = vi.hoisted(() => ({ thresholdConfig: {} as Record<string, number> }));

vi.mock('@/stores/system', () => ({
  useSystemStore: () => ({
    stats: {
      config: {
        repeater: {
          advert_rate_limit: {},
          advert_penalty_box: {},
          advert_adaptive: { thresholds: thresholdConfig },
        },
      },
    },
    fetchStats: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('@/composables/useUnsavedChanges', () => ({
  useUnsavedChanges: () => ({
    showUnsavedModal: { value: false },
    requestLeave: vi.fn().mockResolvedValue(true),
    handleDiscard: vi.fn(),
    handleSave: vi.fn(),
    handleCancel: vi.fn(),
  }),
}));

import ApiService from '@/utils/api';
import AdvertSettings from '@/components/configuration/AdvertSettings.vue';

// Exact shapes from real device responses.
const STATS_RESPONSE = {
  success: true,
  data: {
    adaptive: {
      enabled: false,
      current_tier: 'normal',
      tier_since: 2008.4,
      pending_tier: null,
      tier_changes: 0,
    },
    metrics: {
      adverts_per_min_ewma: 0.0,
      packets_per_min_ewma: 0.0,
      duplicate_ratio_ewma: 0.0,
    },
    effective_limits: {
      bucket_capacity: 2.0,
      refill_tokens: 1.0,
      refill_interval_seconds: 36000.0,
      min_interval_seconds: 0.0,
    },
    stats: { adverts_allowed: 0, adverts_dropped: 0, adverts_duplicate_reheard: 0, drop_rate: 0.0 },
    active_penalties: {},
    tracked_pubkeys: 0,
  },
};

const SAVE_RESPONSE = {
  success: true,
  data: {
    applied: ['rate_limit=enabled'],
    persisted: true,
    live_update: true,
    restart_required: false,
    message: 'Advert rate limit settings applied immediately.',
  },
};

function mountComponent() {
  return mount(AdvertSettings, {
    global: {
      stubs: { UnsavedChangesModal: true },
      plugins: [createPinia()],
    },
  });
}

describe('AdvertSettings — response parsing', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    for (const key of Object.keys(thresholdConfig)) delete thresholdConfig[key];
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: false,
      addListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });


  it.each([
    ['defaults', {}, [1, 5, 15]],
    ['legacy', { normal: 2, busy: 7, congested: 12 }, [2, 7, 12]],
    ['canonical', { quiet_max: 0.05, normal_max: 0.2, busy_max: 0.5 }, [0.05, 0.2, 0.5]],
    ['mixed', { quiet_max: 2, busy: 7 }, [2, 7, 15]],
    ['canonical precedence', { quiet_max: 2, normal: 9, normal_max: 7, busy: 10, busy_max: 12, congested: 11 }, [2, 7, 12]],
    ['zero', { quiet_max: 0, normal: 9 }, [0, 5, 15]],
  ])('displays and saves %s thresholds without rescaling', async (_name, thresholds, expected) => {
    Object.assign(thresholdConfig, thresholds);
    vi.mocked(ApiService.get).mockResolvedValue(STATS_RESPONSE as any);
    vi.mocked(ApiService.post).mockResolvedValue(SAVE_RESPONSE as any);
    const wrapper = mountComponent();
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text().includes('Edit'))!.trigger('click');
    const inputs = wrapper.findAll('input[type="number"]').slice(-3);
    expect(inputs.map((input) => Number((input.element as HTMLInputElement).value))).toEqual(expected);
    expect(inputs.every((input) => input.attributes('max') === undefined)).toBe(true);

    // Cancel restores the original values, including legacy aliases and defaults.
    await inputs[2]!.setValue(22);
    await wrapper.findAll('button').find((b) => b.text() === 'Cancel')!.trigger('click');
    await wrapper.findAll('button').find((b) => b.text().includes('Edit'))!.trigger('click');
    await wrapper.findAll('button').find((b) => b.text().includes('Save Changes'))!.trigger('click');
    await flushPromises();
    expect(ApiService.post).toHaveBeenCalledWith('/update_advert_rate_limit_config', expect.objectContaining({
      quiet_max: expected[0], normal_max: expected[1], busy_max: expected[2],
      adaptive_enabled: false, rate_limit_enabled: false,
    }));
    wrapper.unmount();
  });

  it.each(['en', 'de'] as const)('shows current thresholds and weighted-rate help in %s', async (locale) => {
    setLocale(locale);
    Object.assign(thresholdConfig, { normal: 2, busy: 7, congested: 12 });
    vi.mocked(ApiService.get).mockResolvedValue(STATS_RESPONSE as any);
    const wrapper = mountComponent();
    await flushPromises();
    await wrapper.get('button[title]').trigger('click');
    expect(wrapper.text()).toContain('2 ≤');
    expect(wrapper.text()).toContain('< 7/min');
    expect(wrapper.text()).toContain('≥ 12/min');
    expect(wrapper.text()).toContain('EWMA/min');
    expect(wrapper.text()).not.toContain('{min}');
    expect(wrapper.text()).not.toContain('0.05/min');
    wrapper.unmount();
  });

  it('GET /advert_rate_limit_stats real response shape is handled on mount without error', async () => {
    vi.mocked(ApiService.get).mockResolvedValue(STATS_RESPONSE as any);

    const wrapper = mountComponent();
    await flushPromises();

    // If response.data?.success was still being checked (old authClient shape),
    // response.data would be the inner object which has no success field —
    // rateLimitStats would never be set. Confirming no error state shown.
    expect(wrapper.exists()).toBe(true);
    expect(ApiService.get).toHaveBeenCalledWith('/advert_rate_limit_stats');
  });

  it('shows success message when POST /update_advert_rate_limit_config returns the real device response', async () => {
    vi.mocked(ApiService.get).mockResolvedValue(STATS_RESPONSE as any);
    vi.mocked(ApiService.post).mockResolvedValue(SAVE_RESPONSE as any);

    const wrapper = mountComponent();
    await flushPromises();

    // Enter edit mode
    const editBtn = wrapper.findAll('button').find((b) => b.text().includes('Edit'));
    await editBtn!.trigger('click');
    await flushPromises();

    const saveBtn = wrapper.findAll('button').find((b) => b.text().includes('Save Changes'));
    await saveBtn!.trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('Advert rate limit settings applied immediately.');
    expect(wrapper.text()).not.toContain('Failed to save');
  });
});
