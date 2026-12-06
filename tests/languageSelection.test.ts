import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import Login from '@/views/Login.vue';
import { authClient } from '@/utils/api';
import App from '@/App.vue';
import applicationRouter from '@/router';

vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return {
    ...actual,
    authClient: {
      get: vi.fn().mockResolvedValue({ data: { success: true, site_name: 'Test repeater' } }),
      post: vi.fn().mockResolvedValue({ data: {} }),
    },
  };
});

let wrapper: VueWrapper | undefined;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches: false,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mountLogin() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/login', component: { template: '<div />' } }],
  });
  await router.push('/login');
  await router.isReady();
  wrapper = mount(Login, {
    global: {
      plugins: [createPinia(), router],
      stubs: { ChangePasswordModal: true, ThemeToggle: true, GitHubIcon: true, CoffeeIcon: true },
    },
  });
  await flushPromises();
  return wrapper;
}

describe('login language selection', () => {
  it('updates a visible frontend error when language changes', async () => {
    const login = await mountLogin();
    await login.find('input[name="password"]').setValue('not-a-real-password');
    await login.find('form').trigger('submit');
    await flushPromises();
    expect(login.text()).toContain('Login failed');
    await login.find('select').setValue('de');
    expect(login.text()).toContain('Anmeldung fehlgeschlagen');
    expect(login.text()).not.toContain('Login failed');
  });

  it('preserves backend diagnostic text when language changes', async () => {
    vi.mocked(authClient.post).mockResolvedValueOnce({
      data: { success: false, error: 'Backend diagnostic text' },
    });
    const login = await mountLogin();
    await login.find('input[name="password"]').setValue('not-a-real-password');
    await login.find('form').trigger('submit');
    await flushPromises();
    await login.find('select').setValue('de');
    expect(login.text()).toContain('Backend diagnostic text');
  });

  it('opens the actual login route and switches language with browser storage denied', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ needs_setup: false }),
      }),
    );
    for (const method of ['getItem', 'setItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('Storage disabled', 'SecurityError');
      });
    }
    await expect(applicationRouter.push('/login')).resolves.toBeUndefined();
    wrapper = mount(App, {
      global: {
        plugins: [createPinia(), applicationRouter],
        stubs: { ChangePasswordModal: true, ThemeToggle: true, GitHubIcon: true, CoffeeIcon: true },
      },
    });
    await flushPromises();
    await wrapper.find('select').setValue('de');
    expect(wrapper.find('label[for="username"]').text()).toBe('Benutzername');
    expect(document.documentElement.lang).toBe('de');
  });

  it('switches visible labels without changing login fields and remembers the choice', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/login', component: { template: '<div />' } }],
    });
    await router.push('/login');
    await router.isReady();
    wrapper = mount(Login, {
      global: {
        plugins: [createPinia(), router],
        stubs: { ChangePasswordModal: true, ThemeToggle: true, GitHubIcon: true, CoffeeIcon: true },
      },
    });
    await flushPromises();

    const selector = wrapper.find('select[aria-label="Language"]');
    expect(selector.exists()).toBe(true);
    await wrapper.find('input[name="password"]').setValue('keep-this-value');
    await selector.setValue('de');

    expect(wrapper.find('label[for="username"]').text()).toBe('Benutzername');
    expect(wrapper.find('button[type="submit"]').text()).toBe('Anmelden');
    expect(wrapper.find<HTMLInputElement>('input[name="password"]').element.value).toBe(
      'keep-this-value',
    );
    expect(document.documentElement.lang).toBe('de');
    expect(localStorage.getItem('openhop.locale')).toBe('de');

    await selector.setValue('en');
    expect(wrapper.find('label[for="username"]').text()).toBe('Username');
    expect(wrapper.find('form').attributes('action')).toBe('/');
    expect(wrapper.find('input[name="password"]').attributes('autocomplete')).toBe(
      'current-password',
    );
  });
});
