import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import App from '@/App.vue';
import ConnectionSnackbar from '@/components/ui/ConnectionSnackbar.vue';
import { useAppRuntimeStore } from '@/stores/appRuntime';
import { useDataService } from '@/stores/dataService';
import { useWebSocketStore } from '@/stores/websocket';
import { setLocale } from '@/i18n';

// These tests drive presentation state without opening a network connection.
vi.mock('@/composables/useConnectionLifecycle', () => ({ useConnectionLifecycle: () => {} }));
let wrapper: VueWrapper | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

it('renders startup progress and an update in one app toast instead of overlapping cards', async () => {
  const pinia = createPinia();
  const runtime = useAppRuntimeStore(pinia);
  runtime.markAuthenticated();
  vi.spyOn(runtime, 'syncAuthState').mockImplementation(() => {});
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] });
  await router.push('/');
  const data = useDataService(pinia);
  data.isBootstrapping = true;
  data.loadProgress.stats = 'done';
  const socket = useWebSocketStore(pinia);
  socket.showSnackbar('An update is available', 'info', 6000);
  wrapper = mount(App, { attachTo: document.body, global: { plugins: [pinia, router], stubs: { DashboardLayout: true, Transition: false } } });
  await nextTick();
  const cards = document.querySelectorAll('[role="status"]');
  expect(cards).toHaveLength(1);
  expect(cards[0]!.textContent).toContain('An update is available');
  expect(cards[0]!.textContent).toContain('1/8');
});

it('replaces a stale startup success with connection loss and keeps the current toast timer', async () => {
  const pinia = createPinia();
  const data = useDataService(pinia);
  data.isBootstrapping = true;
  wrapper = mount(ConnectionSnackbar, { props: { showStartup: true }, global: { plugins: [pinia] } });
  const socket = useWebSocketStore(pinia);
  socket.connectionState = 'open';
  data.isBootstrapping = false;
  await nextTick();
  expect(wrapper.text()).toContain('Ready');
  socket.showSnackbar('Connection lost', 'error', 5000, 'interface.connectionLost');
  await nextTick();
  expect(wrapper.findAll('[role="status"]')).toHaveLength(1);
  expect(wrapper.text()).toContain('Connection lost');
  expect(wrapper.text()).not.toContain('Ready');
  await vi.advanceTimersByTimeAsync(2300);
  expect(wrapper.text()).toContain('Connection lost');
  await vi.advanceTimersByTimeAsync(2700);
  expect(wrapper.find('[role="status"]').exists()).toBe(false);
});

it('keeps startup failures visible alongside a connection notice and retranslates them', async () => {
  const pinia = createPinia();
  const data = useDataService(pinia);
  data.isBootstrapping = true;
  data.loadProgress.stats = 'error';
  wrapper = mount(ConnectionSnackbar, { props: { showStartup: true }, global: { plugins: [pinia] } });
  const socket = useWebSocketStore(pinia);
  socket.showSnackbar('Reconnecting...', 'info', 3000, 'interface.reconnecting');
  await nextTick();
  expect(wrapper.text()).toContain('Some requests failed');
  setLocale('de');
  await nextTick();
  expect(wrapper.text()).toContain('Verbindung wird wiederhergestellt');
  expect(wrapper.text()).not.toContain('Some requests failed');
  expect(wrapper.findAll('[role="status"]')).toHaveLength(1);
});

it('clears startup progress when leaving the authenticated layout', async () => {
  const pinia = createPinia();
  wrapper = mount(ConnectionSnackbar, { props: { showStartup: true }, global: { plugins: [pinia] } });
  expect(wrapper.find('[role="status"]').exists()).toBe(true);
  await wrapper.setProps({ showStartup: false });
  expect(wrapper.find('[role="status"]').exists()).toBe(false);
});
