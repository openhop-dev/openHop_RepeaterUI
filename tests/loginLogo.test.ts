import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import LoginLogo from '@/components/ui/LoginLogo.vue';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('@/components/ui/loginLogoAnimation', () => ({
  createLoginLogoAnimation: mocks.create,
}));

describe('LoginLogo lifecycle', () => {
  let media: {
    matches: boolean;
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
  };
  let motionChange: (() => void) | undefined;
  let controller: {
    replay: ReturnType<typeof vi.fn>;
    finish: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
    setDarkMode: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  };
  const wrappers: VueWrapper[] = [];

  function createWrapper() {
    const wrapper = mount(LoginLogo);
    wrappers.push(wrapper);
    return wrapper;
  }

  async function loadImage(wrapper: VueWrapper) {
    Object.defineProperties(wrapper.get('img').element, {
      complete: { value: true, configurable: true },
      naturalWidth: { value: 1726, configurable: true },
    });
    await wrapper.get('img').trigger('load');
  }

  beforeEach(() => {
    motionChange = undefined;
    media = {
      matches: false,
      addEventListener: vi.fn((_event: string, callback: () => void) => {
        motionChange = callback;
      }),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => media),
    );
    controller = {
      replay: vi.fn(),
      finish: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      setDarkMode: vi.fn(),
      destroy: vi.fn(),
    };
    mocks.create.mockReset().mockReturnValue(controller);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  });

  afterEach(() => {
    wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps the still logo and avoids creating an animation for reduced motion', async () => {
    media.matches = true;
    const wrapper = createWrapper();
    await loadImage(wrapper);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(wrapper.get('img').isVisible()).toBe(true);
    expect(wrapper.get('canvas').isVisible()).toBe(false);
  });

  it('replays through a non-submit button after the artwork has loaded', async () => {
    const wrapper = createWrapper();
    await loadImage(wrapper);
    expect(wrapper.get('img').isVisible()).toBe(false);
    expect(wrapper.get('canvas').isVisible()).toBe(true);
    expect(wrapper.get('button').attributes('type')).toBe('button');
    expect(wrapper.get('button').attributes('aria-label')).toContain('openHop');
    expect(controller.replay).toHaveBeenCalledTimes(1);
    await wrapper.get('button').trigger('click');
    expect(controller.replay).toHaveBeenCalledTimes(2);
  });

  it('falls back to the original artwork when canvas rendering is unavailable', async () => {
    mocks.create.mockReturnValue(null);
    const wrapper = createWrapper();
    await loadImage(wrapper);
    expect(wrapper.get('img').isVisible()).toBe(true);
    expect(wrapper.get('canvas').isVisible()).toBe(false);
    expect(wrapper.get('button').attributes('disabled')).toBeDefined();
  });

  it('stops animation and shows the still logo if reduced motion is enabled later', async () => {
    const wrapper = createWrapper();
    await loadImage(wrapper);
    media.matches = true;
    motionChange?.();
    await wrapper.vm.$nextTick();
    expect(controller.finish).toHaveBeenCalledOnce();
    expect(wrapper.get('img').isVisible()).toBe(true);
    media.matches = false;
    motionChange?.();
    await wrapper.vm.$nextTick();
    expect(wrapper.get('canvas').isVisible()).toBe(true);
    expect(controller.replay).toHaveBeenCalledTimes(2);
  });

  it('pauses hidden-page work and releases the renderer and listeners on unmount', async () => {
    const wrapper = createWrapper();
    await loadImage(wrapper);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(controller.pause).toHaveBeenCalledOnce();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(controller.resume).toHaveBeenCalledOnce();
    wrapper.unmount();
    wrappers.splice(wrappers.indexOf(wrapper), 1);
    expect(controller.destroy).toHaveBeenCalledOnce();
    expect(media.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(controller.resume).toHaveBeenCalledOnce();
  });
});
