<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Languages, Smartphone, Radio, Sparkles, X } from '@lucide/vue';
import { useDialogFocus } from '@/composables/useDialogFocus';
import { safeGithubUrl, type ReleaseNotes } from '@/types/releaseNotes';
import banner from '@/assets/release-notes-banner.webp';

const props = defineProps<{
  open: boolean;
  release: ReleaseNotes | null;
  loading: boolean;
  preview: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const { t, locale } = useI18n();
const dialog = ref<HTMLElement | null>(null);
const closeButton = ref<HTMLElement | null>(null);
const expanded = ref(false);
const content = computed(() => {
  const localized = locale.value === 'de' ? props.release?.content.de : undefined;
  return localized ?? props.release?.content.en;
});
const icons = { languages: Languages, mobile: Smartphone, radio: Radio, features: Sparkles };
const iconFor = (id: string) => icons[id as keyof typeof icons] ?? Sparkles;
const close = () => emit('close');
watch(
  () => props.open,
  () => {
    expanded.value = false;
  },
);
useDialogFocus(toRef(props, 'open'), dialog, close, closeButton);
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="release-notes-overlay ui-dialog-backdrop" @click.self="close">
      <section
        ref="dialog"
        class="release-notes-dialog ui-dialog ui-dialog-scroll"
        role="dialog"
        aria-modal="true"
        aria-labelledby="release-notes-title"
        :aria-busy="loading"
      >
        <div class="release-notes-scroll">
          <div class="release-banner">
            <img :src="banner" alt="openHop" width="2172" height="724" />
          </div>
          <header class="release-header">
            <button
              ref="closeButton"
              class="release-close ui-icon-button"
              data-test="close-release-notes"
              :aria-label="t('releaseNotes.close')"
              @click="close"
            >
              <X :size="22" aria-hidden="true" />
            </button>
            <div class="release-heading">
              <h1 id="release-notes-title">{{ t('releaseNotes.title') }}</h1>
              <span v-if="release" class="release-version"
                >v{{ release.version.replace(/^v/, '') }}</span
              >
            </div>
            <p v-if="preview && release" class="release-preview">{{ t('releaseNotes.preview') }}</p>
            <p v-if="release" class="release-meta">
              {{ t('releaseNotes.highlights') }} <span aria-hidden="true">·</span> Core
              {{ release.core_version }}
            </p>
          </header>
          <div v-if="loading" class="release-content release-empty" role="status">
            {{ t('releaseNotes.loading') }}
          </div>
          <div v-else-if="!release || !content" class="release-content release-empty" role="status">
            {{ t('releaseNotes.unavailable') }}
          </div>
          <div v-else class="release-content">
            <p class="release-summary">{{ content.summary }}</p>
            <h2 class="release-section-label">{{ t('releaseNotes.inThisRelease') }}</h2>
            <div class="release-highlights">
              <article
                v-for="highlight in content.highlights"
                :key="highlight.id"
                class="release-highlight"
              >
                <div class="release-icon">
                  <component :is="iconFor(highlight.id)" :size="19" aria-hidden="true" />
                </div>
                <div>
                  <h3>{{ highlight.title }}</h3>
                  <p>{{ highlight.description }}</p>
                </div>
              </article>
            </div>
            <section v-if="content.fixes.length" class="release-fixes">
              <h2>{{ t('releaseNotes.alsoImproved') }}</h2>
              <ul>
                <li v-for="(fix, index) in content.fixes" :key="index">{{ fix }}</li>
              </ul>
            </section>
            <section class="release-contributors">
              <h2>{{ t('releaseNotes.community') }}</h2>
              <div class="release-people">
                <component
                  :is="safeGithubUrl(person.url) ? 'a' : 'span'"
                  v-for="(person, index) in release.contributors"
                  :key="index"
                  class="release-person"
                  :href="safeGithubUrl(person.url)"
                  :target="safeGithubUrl(person.url) ? '_blank' : undefined"
                  :rel="safeGithubUrl(person.url) ? 'noopener noreferrer' : undefined"
                >
                  <span class="release-avatar" aria-hidden="true">{{
                    person.login.slice(0, 1).toUpperCase()
                  }}</span
                  ><span>@{{ person.login }}</span>
                </component>
              </div>
              <p class="release-thanks">{{ content.thanks }}</p>
            </section>
            <section class="release-all-changes">
              <button
                data-test="all-changes"
                class="release-expand"
                :aria-expanded="expanded"
                aria-controls="release-notes-changes"
                @click="expanded = !expanded"
              >
                <span aria-hidden="true">{{ expanded ? '⌄' : '›' }}</span
                >{{ t('releaseNotes.allChanges') }}
              </button>
              <div v-if="expanded" id="release-notes-changes">
                <ul>
                  <li v-for="(change, index) in content.changes" :key="index">
                    <a
                      v-if="safeGithubUrl(change.url)"
                      :href="safeGithubUrl(change.url)"
                      target="_blank"
                      rel="noopener noreferrer"
                      >{{ change.text }}</a
                    ><span v-else>{{ change.text }}</span>
                  </li>
                </ul>
                <a
                  v-if="safeGithubUrl(release.changelog_url)"
                  class="release-changelog"
                  :href="safeGithubUrl(release.changelog_url)"
                  target="_blank"
                  rel="noopener noreferrer"
                  >{{ t('releaseNotes.changelog') }}</a
                >
              </div>
            </section>
          </div>
        </div>
        <footer class="release-footer">
          <small>{{ t('releaseNotes.reopen') }}</small
          ><button class="release-primary" data-test="dismiss-release-notes" @click="close">
            {{ t('releaseNotes.gotIt') }}
          </button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.release-notes-overlay {
  position: fixed;
  inset: 0;
  z-index: 300;
  display: grid;
  place-items: center;
  background: #02050ab8;
  backdrop-filter: blur(3px);
}
.release-notes-dialog {
  position: relative;
  width: min(660px, 100%);
  display: flex;
  flex-direction: column;
  background: #020711;
  color: #edf2fa;
  border: 1px solid #2e3d56;
  border-radius: var(--ui-dialog-radius);
  box-shadow: 0 32px 120px #000a;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 1.55;
  min-width: 0;
}
.release-notes-scroll {
  overflow-y: auto;
  overscroll-behavior: contain;
  min-height: 0;
  scrollbar-width: thin;
  scrollbar-color: #3d4c66 transparent;
}
.release-banner {
  width: 100%;
  aspect-ratio: 3/1;
  background: #020711;
}
.release-banner img {
  width: 100%;
  height: auto;
  display: block;
}
.release-header {
  padding: 12px var(--ui-card-padding) 16px;
  position: relative;
  border-bottom: 1px solid #1d2b40;
  background: #020711;
}
.release-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding-right: 36px;
}
.release-heading h1 {
  font-size: 32px;
  font-weight: 650;
  letter-spacing: -0.045em;
  line-height: 1.18;
  margin: 0;
}
.release-version {
  font-size: 12px;
  background: #17263e;
  border: 1px solid #334c74;
  color: #b5d6ff;
  border-radius: 7px;
  padding: 3px 8px;
  white-space: nowrap;
}
.release-meta {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin: 8px 0 0;
  color: #8b9fbd;
  font-size: 11px;
}
.release-preview {
  color: #f4c77e;
  font-size: 12px;
  margin: 10px 0 0;
}
.release-close {
  position: absolute;
  right: 12px;
  top: 8px;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 10px;
  background: #020711;
  color: #a6b7d0;
}
.release-close:hover {
  background: #172235;
}
.release-content {
  padding: var(--ui-card-padding);
  background: #020711;
}
.release-summary {
  margin: 0 0 20px;
  color: #a6b5cc;
  font-size: 13px;
}
.release-section-label {
  margin: 0 0 15px;
  color: #c2d0e5;
  font-size: 11px;
  text-transform: uppercase;
  font-weight: 650;
  letter-spacing: 0.1em;
}
.release-highlights {
  display: grid;
  gap: 18px;
}
.release-highlight {
  display: flex;
  gap: 13px;
  align-items: flex-start;
}
.release-icon {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 37px;
  height: 37px;
  border-radius: 11px;
  background: #15243a;
  color: #8ecaff;
  border: 1px solid #293e5b;
}
.release-highlight h3 {
  margin: 0 0 3px;
  font-size: 14px;
  font-weight: 620;
  color: #e1eaf7;
}
.release-highlight p {
  margin: 0;
  font-size: 12px;
  color: #a1b1ca;
  line-height: 1.6;
}
.release-fixes {
  margin: 23px 0 0;
  padding: 17px 18px;
  background: #070e1a;
  border: 1px solid #243248;
  border-radius: 13px;
}
.release-fixes h2 {
  font-size: 11px;
  color: #b4c4dd;
  margin: 0 0 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
.release-fixes ul {
  margin: 0;
  padding-left: 15px;
  font-size: 12px;
  color: #a0b1cb;
  display: grid;
  gap: 8px;
}
.release-fixes li::marker {
  color: #71baff;
}
.release-contributors {
  margin-top: 24px;
}
.release-contributors h2 {
  font-size: 13px;
  font-weight: 600;
  margin: 0;
  color: #d1dced;
}
.release-people {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 11px;
}
.release-person {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 10px 5px 5px;
  border: 1px solid #29374d;
  border-radius: 22px;
  font-size: 11px;
  color: #b9c8df;
  text-decoration: none;
  max-width: 100%;
  min-width: 0;
}
.release-person > span:last-child {
  min-width: 0;
}
.release-avatar {
  flex-shrink: 0;
  width: 23px;
  height: 23px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #283c5c;
  color: #a9d5fb;
  font-size: 9px;
  font-weight: 700;
}
.release-person:nth-child(3n + 2) .release-avatar {
  background: #363153;
  color: #c7b9f8;
}
.release-person:nth-child(3n) .release-avatar {
  background: #23433d;
  color: #a0d4be;
}
.release-thanks {
  font-size: 11px;
  color: #91a3be;
  margin: 10px 0 0;
}
.release-all-changes {
  margin-top: 22px;
  border-top: 1px solid #253146;
  padding-top: 6px;
}
.release-expand {
  cursor: pointer;
  font-size: 12px;
  color: #8fc9ff;
  display: flex;
  align-items: center;
  gap: 8px;
  background: transparent;
  border: 0;
  text-align: left;
  padding: 0;
}
.release-expand > span {
  font-size: 20px;
}
.release-all-changes ul {
  color: #a1b1ca;
  font-size: 12px;
  line-height: 1.8;
  margin: 9px 0 0;
  padding-left: 18px;
}
.release-all-changes li {
  padding-bottom: 6px;
}
.release-all-changes a {
  color: #9bd0ff;
}
.release-changelog {
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  margin-top: 12px;
}
.release-footer {
  flex-shrink: 0;
  padding: 16px var(--ui-card-padding);
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  border-top: 1px solid #1d2b40;
  background: #020711;
}
.release-footer small {
  font-size: 10px;
  color: #91a3be;
  max-width: 220px;
  line-height: 1.5;
}
.release-primary {
  border: 1px solid #4e91d5;
  background: linear-gradient(180deg, #337fd0, #2867ad);
  color: white;
  font-weight: 600;
  font-size: 13px;
  border-radius: 10px;
  padding: 11px 25px;
  white-space: nowrap;
}
.release-empty {
  color: #a6b5cc;
  min-height: 100px;
}
.release-notes-dialog button,
.release-notes-dialog a {
  min-height: 44px;
  cursor: pointer;
}
.release-notes-dialog a:not(.release-person) {
  display: inline-flex;
  align-items: center;
}
.release-notes-dialog :is(button, a):focus-visible {
  outline: 2px solid #80c7ff;
  outline-offset: 3px;
}
@media (max-width: 600px) {
  .release-notes-overlay {
    padding-block: var(--ui-dialog-top) var(--ui-dialog-bottom);
  }
  .release-notes-dialog {
    border-radius: 20px;
    max-height: calc(100dvh - var(--ui-dialog-top) - var(--ui-dialog-bottom));
  }
  .release-header {
    padding: 12px var(--ui-card-padding) 16px;
  }
  .release-heading {
    gap: 9px;
  }
  .release-heading h1 {
    font-size: 27px;
  }
  .release-content {
    padding: var(--ui-card-padding);
  }
  .release-footer {
    padding: 16px var(--ui-card-padding);
  }
  .release-highlight {
    gap: 11px;
  }
  .release-fixes {
    padding: 15px;
  }
  .release-footer small {
    max-width: 155px;
  }
  .release-primary {
    padding: 11px 23px;
  }
}
</style>
