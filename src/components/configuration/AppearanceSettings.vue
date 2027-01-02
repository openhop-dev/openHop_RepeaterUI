<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useTheme } from '@/composables/useTheme';
import { useDistanceUnits } from '@/composables/useDistanceUnits';

const { t } = useI18n();

defineOptions({ name: 'AppearanceSettings' });

const { themeId, themes, setTheme } = useTheme();
const { distanceUnit, setDistanceUnit } = useDistanceUnits();
</script>

<template>
  <div class="min-w-0 max-w-full cfg-panel">
    <div class="cfg-page-heading">
      <div class="cfg-heading-copy">
        <h2 class="cfg-section-title">
          {{ t('settings.AppearanceSettings.appearance') }}
        </h2>
        <p class="cfg-section-description">
          {{ t('settings.AppearanceSettings.chooseTheColourThemeForThisBrowserThe') }}
        </p>
      </div>
    </div>

    <div class="cfg-section min-w-0 max-w-full">
      <h3 id="theme-heading" class="mb-4 cfg-block-title">{{ t('settings.AppearanceSettings.theme') }}</h3>
      <div
        role="radiogroup"
        aria-labelledby="theme-heading"
        class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-5 gap-y-4"
      >
        <button
          v-for="option in themes"
          :key="option.id"
          type="button"
          role="radio"
          :aria-checked="themeId === option.id"
          :data-theme-option="option.id"
          class="min-h-11 min-w-11 max-w-full group flex flex-col items-center gap-2 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          @click="setTheme(option.id)"
        >
          <span
            aria-hidden="true"
            :class="[
              'w-full aspect-[3/1] rounded-xl border-2 flex items-center justify-center transition-shadow',
              themeId === option.id ? 'shadow-[0_0_0_1px_var(--color-border-hover)]' : 'group-hover:opacity-90',
            ]"
            :style="{
              backgroundColor: option.preview.background,
              borderColor: themeId === option.id ? 'var(--color-border-hover)' : option.preview.border,
            }"
          >
            <span
              class="w-[65%] h-[50%] rounded-md flex flex-col justify-center gap-[9%] px-[3%]"
              :style="{ backgroundColor: option.preview.surface }"
            >
              <span class="block h-[18%] w-[45%] rounded-full" :style="{ backgroundColor: option.preview.accent }" />
              <span class="block h-[10%] w-[75%] rounded-full" :style="{ backgroundColor: option.preview.text }" />
              <span class="block h-[10%] w-[55%] rounded-full" :style="{ backgroundColor: option.preview.text }" />
            </span>
          </span>
          <span
            :class="[
              'text-sm tracking-wide',
              themeId === option.id
                ? 'font-bold text-content-heading'
                : 'text-content-secondary group-hover:text-content-primary',
            ]"
          >
            {{ option.id === 'light' ? t('settings.AppearanceSettings.light') : option.id === 'dark' ? t('settings.AppearanceSettings.dark') : option.label }}
          </span>
        </button>
      </div>
    </div>

    <div class="cfg-section min-w-0 max-w-full">
      <h3 id="distance-unit-heading" class="mb-4 cfg-block-title">
        {{ t('settings.AppearanceSettings.distanceUnits') }}
      </h3>
      <select
        id="distance-unit"
        :value="distanceUnit"
        aria-labelledby="distance-unit-heading"
        aria-describedby="distance-unit-help"
        class="cfg-select w-full sm:max-w-xs min-h-11"
        @change="setDistanceUnit(($event.target as HTMLSelectElement).value)"
      >
        <option value="km">{{ t('settings.AppearanceSettings.kilometers') }}</option>
        <option value="mi">{{ t('settings.AppearanceSettings.miles') }}</option>
      </select>
      <p id="distance-unit-help" class="mt-2 cfg-section-description">
        {{ t('settings.AppearanceSettings.distanceUnitsHelp') }}
      </p>
    </div>
  </div>
</template>
