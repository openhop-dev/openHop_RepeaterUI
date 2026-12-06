<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { setLocale, supportedLocales } from '@/i18n';

const { t, locale } = useI18n();

function changeLanguage(event: Event) {
  setLocale((event.target as HTMLSelectElement).value);
}
</script>

<template>
  <select
    :value="locale"
    :aria-label="t('common.language')"
    :title="t('common.language')"
    class="h-9 min-w-24 rounded-lg border border-stroke-subtle bg-surface px-2 text-sm text-content-primary focus:outline-none focus:ring-2 focus:ring-primary"
    @change="changeLanguage"
  >
    <option
      v-for="language in supportedLocales"
      :key="language.code"
      :value="language.code"
      :lang="language.code"
    >
      {{ language.name }}
    </option>
  </select>
</template>
