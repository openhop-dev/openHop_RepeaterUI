<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useUiMessageRef, uiMessage } from '@/composables/useScreenMessages';
import { computed, onMounted, ref } from 'vue';
import { ApiService } from '@/utils/api';
import { formatChangeValue } from '@/utils/changeSet';
import RestartModal from '@/components/modals/RestartModal.vue';
import UnsavedChangesModal from '@/components/ui/UnsavedChangesModal.vue';
import SaveBar, { type SaveBarChange } from '@/components/ui/SaveBar.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import Spinner from '@/components/ui/Spinner.vue';

const { t, te } = useI18n();

interface SensorType {
  type: string;
  name: string;
  description: string;
  settings: Array<{
    key: string;
    type: string;
    label: string;
    default?: unknown;
    help?: string;
  }>;
}

interface SensorDefinition {
  name: string;
  _original_name?: string;
  type: string;
  enabled: boolean;
  auto_install_packages?: boolean;
  settings: Record<string, unknown>;
}

interface SensorConfig {
  enabled: boolean;
  poll_interval_seconds: number;
  auto_install_packages: boolean;
  definitions: SensorDefinition[];
}

const sensorTypes = ref<SensorType[]>([]);
const config = ref<SensorConfig | null>(null);
const loading = ref(true);
const error = useUiMessageRef(t, null);
const showRestartModal = ref(false);

// Editing state
const isSaving = ref(false);
const draftConfig = ref<SensorConfig | null>(null);

// Add-sensor form state
const showAddForm = ref(false);
const selectedNewType = ref('');
const newSensorName = ref('');
const newSensorSettings = ref<Record<string, unknown>>({});

// Selected sensor for editing
const editingIndex = ref<number | null>(null);
const editDraft = ref<SensorDefinition | null>(null);

const selectedType = computed(() =>
  sensorTypes.value.find((t) => t.type === selectedNewType.value),
);

// Built-in schema presentation uses stable type/field IDs. Extension metadata stays literal.
const builtinSensorFields: Record<string, readonly string[]> = {
  "victron_vedirect": [
    "serial_device",
    "read_timeout_seconds"
  ],
  "ens210": [
    "i2c_address",
    "bus_number",
    "read_timeout_seconds"
  ],
  "bme280": [
    "i2c_address",
    "bus_number",
    "read_timeout_seconds"
  ],
  "openhop_modem": [
    "host",
    "port",
    "scheme",
    "endpoint",
    "username",
    "password",
    "poll_interval_seconds",
    "timeout_seconds",
    "discovery_include_paths",
    "discovery_exclude_paths"
  ],
  "waveshare_ups_d": [
    "i2c_address",
    "bus_number"
  ],
  "shtc3": [
    "i2c_address",
    "bus_number"
  ],
  "lafvin_ups_3s": [
    "i2c_address",
    "bus_number",
    "shunt_ohms",
    "max_amps"
  ],
  "waveshare_ups_e": [
    "i2c_address",
    "bus_number",
    "low_cell_mv"
  ],
  "ina219": [
    "i2c_address",
    "bus_number",
    "max_expected_amps",
    "shunt_ohms"
  ],
  "hardware_stats": [],
  "bme680": [
    "i2c_address",
    "bus_number",
    "gas",
    "heater_temp_c",
    "heater_ms",
    "read_timeout_seconds"
  ]
};

function schemaText(sensorType: string, setting: SensorType['settings'][number], part: 'label' | 'help'): string {
  const key = `settings.SensorManagerSettings.schema.${sensorType}.${setting.key}.${part}`;
  return builtinSensorFields[sensorType]?.includes(setting.key) && te(key)
    ? t(key)
    : setting[part] || '';
}

// Mask sensitive values even when talking to an older backend.
const displaySettings = (settings: Record<string, unknown>): string =>
  JSON.stringify(settings, (key, value) =>
    key.toLowerCase() === 'password' && value ? '*****' : value,
  );

const availableTypes = computed(() => sensorTypes.value.filter((t) => t.type !== 'pymc_modem'));

// Load sensor types and config
async function loadData() {
  loading.value = true;
  error.value = null;
  try {
    const [typesRes, configRes] = await Promise.all([
      ApiService.getSensorTypes(),
      ApiService.getSensorConfig(),
    ]);
    if (typesRes.success && typesRes.data) {
      sensorTypes.value = typesRes.data.types;
    }
    if (configRes.success && configRes.data) {
      config.value = configRes.data;
      draftConfig.value = JSON.parse(JSON.stringify(configRes.data));
    }
  } catch (e: unknown) {
    const err = e as { message?: string };
    error.value = err.message || uiMessage('settings.SensorManagerSettings.failedToLoadSensorData');
  } finally {
    loading.value = false;
  }
}

// The page edits draftConfig directly, and an open row editor holds one
// definition apart until its own Save; Save Changes takes both. The page has
// unsaved changes while that combined draft differs from the config as loaded.
const effectiveDraft = computed<SensorConfig | null>(() => {
  if (!draftConfig.value) return null;
  if (editingIndex.value === null || !editDraft.value) return draftConfig.value;
  const definitions = [...draftConfig.value.definitions];
  definitions[editingIndex.value] = editDraft.value;
  return { ...draftConfig.value, definitions };
});

const draftDirty = computed(
  () =>
    !!config.value &&
    !!effectiveDraft.value &&
    JSON.stringify(effectiveDraft.value) !== JSON.stringify(config.value),
);

/** The add form holds a sensor the operator has started but not yet added. */
const addFormStarted = computed(
  () => showAddForm.value && (selectedNewType.value !== '' || newSensorName.value.trim() !== ''),
);

const isDirty = computed(() => draftDirty.value || addFormStarted.value);

const GLOBAL_LABELS = computed<Record<string, string>>(() => ({
  enabled: t('settings.SensorManagerSettings.changes.enabled'),
  poll_interval_seconds: t('settings.SensorManagerSettings.changes.poll_interval_seconds'),
  auto_install_packages: t('settings.SensorManagerSettings.changes.auto_install_packages'),
}));

/** What differs from the loaded config; sensors are named rather than diffed field by field. */
const changes = computed<SaveBarChange[]>(() => {
  if (!isDirty.value || !config.value || !effectiveDraft.value) return [];
  const before = config.value;
  const after = effectiveDraft.value;
  const items: SaveBarChange[] = [];
  for (const key of ['enabled', 'poll_interval_seconds', 'auto_install_packages'] as const) {
    if (before[key] !== after[key]) {
      const show = (v: unknown) =>
        typeof v === 'boolean'
          ? formatChangeValue(v)
          : key === 'poll_interval_seconds'
            ? `${v} s`
            : String(v);
      items.push({
        label: GLOBAL_LABELS.value[key],
        detail: `${show(before[key])} → ${show(after[key])}`,
      });
    }
  }
  const saved = new Map(before.definitions.map((d) => [d.name, d]));
  const kept = new Set<string>();
  for (const def of after.definitions) {
    const old = saved.get(def._original_name ?? def.name);
    if (!old) {
      items.push({ label: t('settings.SensorManagerSettings.addSensorValue', { p0: def.name }), detail: def.type });
      continue;
    }
    kept.add(old.name);
    if (JSON.stringify(old) === JSON.stringify(def)) continue;
    if (
      old.enabled !== def.enabled &&
      JSON.stringify({ ...old, enabled: def.enabled }) === JSON.stringify(def)
    ) {
      items.push({
        label: t('settings.SensorManagerSettings.sensorValue', { p0: def.name }),
        detail: def.enabled ? t('settings.SensorManagerSettings.enabled') : t('settings.SensorManagerSettings.disabled'),
      });
    } else {
      items.push({ label: t('settings.SensorManagerSettings.editSensorValue', { p0: def.name }) });
    }
  }
  for (const name of saved.keys()) {
    if (!kept.has(name)) items.push({ label: t('settings.SensorManagerSettings.removeSensorValue', { p0: name }) });
  }
  if (addFormStarted.value) {
    items.push({
      label: t('settings.SensorManagerSettings.newSensorValue', { p0: newSensorName.value.trim() || t('settings.SensorManagerSettings.unnamed') }),
      detail: t('settings.SensorManagerSettings.notAddedYet'),
    });
  }
  return items;
});

/** Discard: back to the config as loaded. */
function cancelEditing() {
  draftConfig.value = config.value ? JSON.parse(JSON.stringify(config.value)) : null;
  showAddForm.value = false;
  selectedNewType.value = '';
  newSensorName.value = '';
  newSensorSettings.value = {};
  editingIndex.value = null;
  editDraft.value = null;
}

// Add sensor
function beginAddSensor() {
  showAddForm.value = true;
  selectedNewType.value = '';
  newSensorName.value = '';
  newSensorSettings.value = {};
}

function resetAddForm() {
  selectedNewType.value = '';
  newSensorName.value = '';
  newSensorSettings.value = {};
}

function onTypeSelected() {
  const type = sensorTypes.value.find((t) => t.type === selectedNewType.value);
  if (type) {
    newSensorSettings.value = {};
    for (const setting of type.settings) {
      newSensorSettings.value[setting.key] = setting.default;
    }
  }
}

function canAddSensor(): boolean {
  if (!selectedNewType.value || !newSensorName.value.trim()) return false;
  if (draftConfig.value?.definitions.some((d) => d.name === newSensorName.value.trim()))
    return false;
  const type = selectedType.value;
  if (!type) return false;
  // Validate required settings
  for (const setting of type.settings) {
    const val = newSensorSettings.value[setting.key];
    if (val === undefined || val === null || val === '') {
      return false;
    }
  }
  return true;
}

function addSensor() {
  if (!draftConfig.value || !selectedType.value || !canAddSensor()) return;
  const def: SensorDefinition = {
    name: newSensorName.value.trim(),
    type: selectedNewType.value,
    enabled: true,
    auto_install_packages: draftConfig.value.auto_install_packages,
    settings: { ...newSensorSettings.value },
  };
  draftConfig.value.definitions.push(def);
  resetAddForm();
  showAddForm.value = false;
}

// Edit sensor
function beginEditSensor(index: number) {
  if (!draftConfig.value) return;
  // Opening another row keeps the open row's edit in the page draft, where the
  // save bar lists it, rather than dropping it.
  if (editingIndex.value !== null && editingIndex.value !== index) saveEditSensor();
  editingIndex.value = index;
  editDraft.value = JSON.parse(JSON.stringify(draftConfig.value.definitions[index]));
}

function cancelEditSensor() {
  editingIndex.value = null;
  editDraft.value = null;
}

function saveEditSensor() {
  if (!draftConfig.value || editingIndex.value === null || !editDraft.value) return;
  draftConfig.value.definitions[editingIndex.value] = { ...editDraft.value };
  editingIndex.value = null;
  editDraft.value = null;
}

// Delete sensor
function removeSensor(index: number) {
  if (!draftConfig.value) return;
  draftConfig.value.definitions.splice(index, 1);
  // Keep an open row editor on its own sensor: removing it closes the editor,
  // and removing one above moves the editor up with its row.
  if (editingIndex.value === index) {
    editingIndex.value = null;
    editDraft.value = null;
  } else if (editingIndex.value !== null && editingIndex.value > index) {
    editingIndex.value -= 1;
  }
}

// Toggle sensor enabled
function toggleSensor(index: number) {
  if (!draftConfig.value) return;
  draftConfig.value.definitions[index].enabled = !draftConfig.value.definitions[index].enabled;
}

// Save all
async function saveAll(): Promise<boolean> {
  if (!draftConfig.value || isSaving.value) return false;
  // The row editor is a separate draft; include it in both page and leave-guard saves.
  if (editingIndex.value !== null) saveEditSensor();
  // So is a started add form: add it, or stop rather than save without it.
  if (addFormStarted.value) {
    if (!canAddSensor()) {
      error.value = uiMessage('settings.SensorManagerSettings.finishOrCancelTheNewSensorBeforeSaving');
      return false;
    }
    addSensor();
  }
  isSaving.value = true;
  error.value = null;
  try {
    const result = await ApiService.updateSensorConfig(draftConfig.value);
    if (result.success && result.data) {
      // Reload server-issued origins and masked passwords. Reusing the old
      // draft after a rename would point at a no-longer-existing identity.
      await loadData();
      showRestartModal.value = result.data.restart_required;
      return true;
    }
    error.value = result.error || uiMessage('settings.SensorManagerSettings.failedToSaveSensorConfiguration');
    return false;
  } catch (e: unknown) {
    const err = e as { message?: string };
    error.value = err.message || uiMessage('settings.SensorManagerSettings.failedToSaveSensorConfiguration');
    return false;
  } finally {
    isSaving.value = false;
  }
}

const { showUnsavedModal, requestLeave, handleDiscard, handleSave, handleCancel } =
  useUnsavedChanges(isDirty, isSaving, cancelEditing, saveAll);

defineExpose({ requestLeave, isEditing: isDirty });

onMounted(() => {
  void loadData();
});
</script>

<template>
  <RestartModal
    v-model="showRestartModal"
    :title="t('settings.SensorManagerSettings.sensorConfigurationChangeRequiresARestart')"
    :message="t('settings.SensorManagerSettings.restartQuestion')"
  />

  <UnsavedChangesModal
    :show="showUnsavedModal"
    :is-saving="isSaving"
    :label="t('settings.SensorManagerSettings.sensorManager')"
    @discard="handleDiscard"
    @save="handleSave"
    @cancel="handleCancel"
  />

  <div class="min-w-0 max-w-full space-y-6">
    <!-- Header -->
    <div class="cfg-page-heading flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h3 class="text-base sm:text-lg font-semibold text-content-primary mb-1 sm:mb-2">
          {{ t('settings.SensorManagerSettings.sensorManager') }}
        </h3>
        <p class="text-content-secondary dark:text-content-muted text-xs sm:text-sm">
          {{ t('settings.SensorManagerSettings.configureAndManageI2cSensorsAddEditEnable') }}
        </p>
      </div>
    </div>

    <!-- Error -->
    <div
      v-if="error"
      class="bg-accent-red/opacity-light dark:bg-accent-red/opacity-medium border border-accent-red/opacity-heavy rounded-lg p-3"
    >
      <p class="text-accent-red text-sm">{{ error }}</p>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="flex items-center justify-center py-12">
      <Spinner />
    </div>

    <template v-if="!loading && draftConfig">
      <!-- Global settings -->
      <div
        class="cfg-section min-w-0 max-w-full rounded-xl border border-stroke-subtle dark:border-stroke/opacity-light p-4 sm:p-5 space-y-4"
      >
        <div class="text-sm font-semibold text-content-primary">{{ t('settings.SensorManagerSettings.globalSettings') }}</div>

        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <label class="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" v-model="draftConfig.enabled" class="w-4 h-4 accent-primary" />
            <span class="text-sm text-content-primary">{{ t('settings.SensorManagerSettings.enableSensorManager') }}</span>
          </label>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs text-content-muted">{{ t('settings.SensorManagerSettings.pollIntervalSeconds') }}</span>
          <input
            v-model.number="draftConfig.poll_interval_seconds"
            type="number"
            min="1"
            step="1"
            class="cfg-input min-h-11 w-24"
          />
        </div>
      </div>

      <!-- Sensor list with add/edit/delete -->
      <div
        class="cfg-section min-w-0 max-w-full rounded-xl border border-stroke-subtle dark:border-stroke/opacity-light p-4 sm:p-5 space-y-3"
      >
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div class="text-sm font-semibold text-content-primary">
            {{ t('settings.SensorManagerSettings.configuredSensors') }}
          </div>
          <button
            v-if="!showAddForm"
            @click="beginAddSensor"
            class="min-h-11 min-w-11 max-w-full cfg-btn-primary cfg-btn-sm"
          >
            {{ t('settings.SensorManagerSettings.addSensor') }}
          </button>
        </div>

        <!-- Add sensor form -->
        <Transition name="fade">
          <div
            v-if="showAddForm"
            class="rounded-lg border border-primary/opacity-heavy bg-primary/opacity-light p-4 space-y-3"
          >
            <div class="text-sm font-semibold text-content-primary">{{ t('settings.SensorManagerSettings.addNewSensor') }}</div>

            <!-- Type selector -->
            <div class="flex flex-col sm:flex-row sm:items-center gap-2">
              <label class="text-xs text-content-muted sm:w-32">{{ t('settings.SensorManagerSettings.sensorType') }}</label>
              <select v-model="selectedNewType" class="cfg-select min-h-11 flex-1" @change="onTypeSelected">
                <option value="">{{ t('settings.SensorManagerSettings.selectType') }}</option>
                <option v-for="sensorType in availableTypes" :key="sensorType.type" :value="sensorType.type">
                  {{ sensorType.type === 'hardware_stats' ? t('settings.SensorManagerSettings.hardwareStats') : sensorType.name }} ({{ sensorType.type }})
                </option>
              </select>
            </div>

            <!-- Name input -->
            <div v-if="selectedType" class="flex flex-col sm:flex-row sm:items-center gap-2">
              <label class="text-xs text-content-muted sm:w-32">{{ t('settings.SensorManagerSettings.sensorName') }}</label>
              <input
                v-model="newSensorName"
                type="text"
                :placeholder="t('settings.SensorManagerSettings.eGLivingRoomTemp')"
                class="cfg-input min-h-11 min-w-0 flex-1"
                :pattern="'^[a-z0-9]+(-[a-z0-9]+)*$'"
                :title="t('settings.SensorManagerSettings.lowercaseLettersNumbersAndHyphensOnly')"
              />
            </div>

            <!-- Dynamic settings fields -->
            <div v-if="selectedType" class="space-y-2">
              <div
                v-for="setting in selectedType.settings"
                :key="setting.key"
                class="flex flex-col sm:flex-row sm:items-center gap-2"
              >
                <label class="text-xs text-content-muted sm:w-48">
                  {{ schemaText(selectedNewType, setting, 'label') }}
                  <span v-if="setting.help" class="block text-[10px] text-content-muted mt-0.5">{{
                    schemaText(selectedNewType, setting, 'help')
                  }}</span>
                </label>
                <input
                  v-model="newSensorSettings[setting.key]"
                  :type="
                    setting.key.toLowerCase() === 'password'
                      ? 'password'
                      : setting.type === 'integer' || setting.type === 'number'
                        ? 'number'
                        : 'text'
                  "
                  :step="setting.type === 'number' ? '0.01' : '1'"
                  :min="
                    setting.type === 'integer' || setting.type === 'number' ? '-999999' : undefined
                  "
                  :max="
                    setting.type === 'integer' || setting.type === 'number' ? '999999' : undefined
                  "
                  class="cfg-input min-h-11 min-w-0 flex-1"
                  :placeholder="String(setting.default)"
                />
              </div>
            </div>

            <div class="flex items-center gap-2 pt-2">
              <button
                @click="addSensor"
                :disabled="!canAddSensor()"
                class="min-h-11 min-w-11 max-w-full cfg-btn-primary cfg-btn-sm"
              >
                {{ t('settings.SensorManagerSettings.add') }}
              </button>
              <button
                @click="
                  () => {
                    showAddForm = false;
                    resetAddForm();
                  }
                "
                class="cfg-btn-secondary cfg-btn-sm"
              >
                {{ t('settings.SensorManagerSettings.cancel') }}
              </button>
            </div>
          </div>
        </Transition>

        <!-- Sensor definitions -->
        <div class="space-y-2">
          <div
            v-for="(def, idx) in draftConfig.definitions"
            :key="def.name"
            class="rounded-lg border border-stroke-subtle dark:border-stroke/opacity-light p-3"
          >
            <!-- View mode -->
            <div v-if="editingIndex !== idx">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-semibold text-content-primary text-sm">{{ def.name }}</span>
                  <span
                    class="text-xs px-2 py-0.5 rounded-full bg-primary/opacity-light text-primary font-mono"
                  >
                    {{ def.type }}
                  </span>
                  <label class="flex items-center gap-1 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      :checked="def.enabled"
                      @change="toggleSensor(idx)"
                      class="w-3 h-3 accent-primary"
                    />
                    <span :class="def.enabled ? 'text-accent-green' : 'text-accent-amber'">
                      {{ def.enabled ? t('settings.SensorManagerSettings.enabled') : t('settings.SensorManagerSettings.disabled') }}
                    </span>
                  </label>
                </div>
                <div class="flex items-center gap-1">
                  <button @click="beginEditSensor(idx)" class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm">
                    {{ t('settings.SensorManagerSettings.edit') }}
                  </button>
                  <button
                    @click="removeSensor(idx)"
                    class="min-h-11 min-w-11 max-w-full cfg-btn-danger cfg-btn-sm"
                  >
                    {{ t('settings.SensorManagerSettings.delete') }}
                  </button>
                </div>
              </div>
              <div class="mt-2 text-xs text-content-muted font-mono break-all">
                {{ t('settings.SensorManagerSettings.settings') }} {{ displaySettings(def.settings) }}
              </div>
            </div>

            <!-- Edit mode -->
            <div v-else class="space-y-2">
              <div class="flex flex-col sm:flex-row sm:items-center gap-2">
                <label class="text-xs text-content-muted sm:w-24">{{ t('settings.SensorManagerSettings.name') }}</label>
                <input v-model="editDraft!.name" type="text" class="cfg-input min-h-11 min-w-0 flex-1" />
              </div>
              <div class="flex flex-col sm:flex-row sm:items-center gap-2">
                <label class="text-xs text-content-muted sm:w-24">{{ t('settings.SensorManagerSettings.type') }}</label>
                <input :value="editDraft!.type" type="text" disabled class="cfg-input min-h-11 min-w-0 flex-1" />
              </div>
              <div class="flex flex-col sm:flex-row sm:items-center gap-2">
                <label class="text-xs text-content-muted sm:w-24">{{ t('settings.SensorManagerSettings.enabled2') }}</label>
                <input
                  type="checkbox"
                  v-model="editDraft!.enabled"
                  class="w-4 h-4 accent-primary"
                />
              </div>
              <div class="space-y-2">
                <div
                  v-for="(value, key) in editDraft!.settings"
                  :key="key"
                  class="flex flex-col sm:flex-row sm:items-center gap-2"
                >
                  <label class="text-xs text-content-muted sm:w-48">{{ key }}:</label>
                  <input
                    v-model="editDraft!.settings[key]"
                    :type="key.toLowerCase() === 'password' ? 'password' : 'text'"
                    class="cfg-input min-h-11 min-w-0 flex-1"
                  />
                </div>
              </div>
              <div class="flex items-center gap-2 pt-2">
                <button @click="saveEditSensor" class="min-h-11 min-w-11 max-w-full cfg-btn-primary cfg-btn-sm">
                  {{ t('settings.SensorManagerSettings.save') }}
                </button>
                <button @click="cancelEditSensor" class="min-h-11 min-w-11 max-w-full cfg-btn-secondary cfg-btn-sm">
                  {{ t('settings.SensorManagerSettings.cancel') }}
                </button>
              </div>
            </div>
          </div>

          <div
            v-if="draftConfig.definitions.length === 0"
            class="text-xs text-content-muted py-4 text-center"
          >
            {{ t('settings.SensorManagerSettings.noSensorsConfiguredClickAddSensorToAdd') }}
          </div>
        </div>
      </div>
    </template>

    <SaveBar :changes="changes" :saving="isSaving" @save="saveAll" @discard="cancelEditing" />
  </div>
</template>
