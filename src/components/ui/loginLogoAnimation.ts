import { gsap } from 'gsap';

export interface LoginLogoAnimation {
  replay(): void;
  finish(): void;
  pause(): void;
  resume(): void;
  setDarkMode(dark: boolean): void;
  destroy(): void;
}

interface Options {
  darkMode: boolean;
  onGlow: (value: number) => void;
}

interface Ribbon {
  p: [number, number, number, number, number, number, number, number];
  color: string;
  delay: number;
}

/** Owns the approved canvas reveal and one finite GSAP timeline. */
export function createLoginLogoAnimation(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  options: Options,
): LoginLogoAnimation | null {
  const W = 864,
    H = 638,
    CUT = 492;
  const glow = canvas.ownerDocument.createElement('canvas');
  glow.width = W / 2;
  glow.height = H / 2;
  const surface = canvas.ownerDocument.createElement('canvas');
  surface.width = W;
  surface.height = H;
  const mainContext = canvas.getContext('2d');
  const glowContext = glow.getContext('2d');
  const surfaceContext = surface.getContext('2d');
  if (!mainContext || !glowContext || !surfaceContext) return null;
  const ctx = mainContext,
    gx = glowContext,
    sx = surfaceContext;
  canvas.width = W;
  canvas.height = H;
  gx.setTransform(0.5, 0, 0, 0.5, 0, 0);
  let light = !options.darkMode;
  let disposed = false;
  let timeline: gsap.core.Timeline | null = null;
  const initialState = {
    flight: 0,
    rabbit: 0,
    word: 0,
    rim: 0,
    charge: 0,
    shine: 0,
    shineAlpha: 0,
    flare: 0,
  };
  const state = { ...initialState };
  const ribbons: Ribbon[] = [
    { p: [-140, 430, 30, 530, 255, 318, 475, 268], color: '80,185,255', delay: 0 },
    { p: [-220, 555, 30, 525, 285, 300, 540, 345], color: '150,110,255', delay: 0.14 },
    { p: [-160, 230, 80, 180, 180, 440, 477, 268], color: '125,158,255', delay: 0.27 },
  ];
  function bezier(p: Ribbon['p'], t: number) {
    const q = 1 - t;
    return {
      x: q * q * q * p[0] + 3 * q * q * t * p[2] + 3 * q * t * t * p[4] + t * t * t * p[6],
      y: q * q * q * p[1] + 3 * q * q * t * p[3] + 3 * q * t * t * p[5] + t * t * t * p[7],
    };
  }
  function drawLogoPart(part: 'rabbit' | 'word', alpha: number) {
    if (alpha <= 0.001) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.filter = light ? 'brightness(.67) contrast(1.3) saturate(1.05)' : 'saturate(.96)';
    ctx.beginPath();
    ctx.rect(0, part === 'rabbit' ? 0 : CUT, W, part === 'rabbit' ? CUT : H - CUT);
    ctx.clip();
    ctx.drawImage(image, 0, 0, W, H);
    ctx.restore();
  }
  function draw() {
    if (disposed) return;
    ctx.clearRect(0, 0, W, H);
    gx.clearRect(0, 0, W, H);
    drawLogoPart('rabbit', 0.022 + 0.978 * state.rabbit);
    drawLogoPart('word', 0.016 + 0.984 * state.word);
    if (state.rim > 0.001) {
      gx.save();
      gx.globalAlpha = state.rim * 0.35;
      gx.filter = 'blur(6px)';
      gx.drawImage(image, 0, 0, W, H);
      gx.restore();
    }
    for (const ribbon of ribbons) {
      const head = ((state.flight - ribbon.delay) / (1 - ribbon.delay)) * 1.38;
      if (head <= 0 || head > 1.38) continue;
      const start = Math.max(0, head - 0.36),
        end = Math.min(1, head);
      if (end <= start) continue;
      const fade = Math.min(1, head * 6) * Math.max(0, 1 - (head - 1) / 0.38);
      const first = bezier(ribbon.p, start),
        last = bezier(ribbon.p, end);
      const passes: [CanvasRenderingContext2D, number, number][] = [
        [gx, 11, 0.46],
        [ctx, 2.3, 0.9],
      ];
      for (const [target, width, opacity] of passes) {
        target.save();
        const gradient = target.createLinearGradient(first.x, first.y, last.x + 0.01, last.y);
        const col = light ? '69,104,198' : ribbon.color;
        gradient.addColorStop(0, 'rgba(' + col + ',0)');
        gradient.addColorStop(0.65, 'rgba(' + col + ',' + fade * opacity * 0.6 + ')');
        gradient.addColorStop(1, 'rgba(' + col + ',' + fade * opacity + ')');
        target.strokeStyle = gradient;
        target.lineWidth = width;
        target.lineCap = 'round';
        target.beginPath();
        for (let j = 0; j <= 32; j++) {
          const p = bezier(ribbon.p, start + ((end - start) * j) / 32);
          if (j) target.lineTo(p.x, p.y);
          else target.moveTo(p.x, p.y);
        }
        target.stroke();
        target.restore();
      }
      if (head < 1) {
        gx.fillStyle = 'rgba(' + ribbon.color + ',' + fade * 0.85 + ')';
        gx.beginPath();
        gx.arc(last.x, last.y, 7, 0, Math.PI * 2);
        gx.fill();
        ctx.fillStyle = 'rgba(' + (light ? '63,92,163' : '225,240,255') + ',' + fade + ')';
        ctx.beginPath();
        ctx.arc(last.x, last.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.save();
    ctx.globalCompositeOperation = light ? 'source-over' : 'screen';
    ctx.globalAlpha = light ? 0.16 : 0.65;
    ctx.filter = 'blur(4px)';
    ctx.drawImage(glow, 0, 0, W, H);
    ctx.restore();
    if (state.shineAlpha > 0.001) {
      sx.clearRect(0, 0, W, H);
      sx.drawImage(image, 0, 0, W, H);
      sx.globalCompositeOperation = 'source-in';
      const x = -160 + state.shine * (W + 320);
      const shine = sx.createLinearGradient(x - 100, 0, x + 100, 0);
      shine.addColorStop(0, 'rgba(175,205,255,0)');
      shine.addColorStop(0.45, 'rgba(194,219,255,' + state.shineAlpha * 0.5 + ')');
      shine.addColorStop(0.52, 'rgba(246,251,255,' + state.shineAlpha + ')');
      shine.addColorStop(1, 'rgba(175,205,255,0)');
      sx.fillStyle = shine;
      sx.fillRect(0, 0, W, H);
      sx.globalCompositeOperation = 'source-over';
      ctx.drawImage(surface, 0, 0);
    }
    if (state.flare > 0.001 && !light) {
      ctx.save();
      ctx.globalAlpha = state.flare;
      const flare = ctx.createLinearGradient(586, 0, 705, 0);
      flare.addColorStop(0, 'rgba(138,192,255,0)');
      flare.addColorStop(0.5, 'rgba(212,237,255,.9)');
      flare.addColorStop(1, 'rgba(138,192,255,0)');
      ctx.strokeStyle = flare;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(586, 253);
      ctx.lineTo(705, 253);
      ctx.stroke();
      ctx.restore();
    }
    options.onGlow(state.charge);
    canvas.dataset.phase =
      state.word > 0.999 &&
      state.rabbit > 0.999 &&
      state.shine > 0.999 &&
      state.shineAlpha < 0.001 &&
      state.charge < 0.001
        ? 'settled'
        : state.word > 0.05
          ? 'wordmark'
          : state.rabbit > 0.05
            ? 'resolve'
            : 'incoming';
  }

  return {
    replay() {
      if (disposed) return;
      timeline?.kill();
      Object.assign(state, initialState);
      timeline = gsap.timeline({ onUpdate: draw, onComplete: draw });
      timeline
        .to(state, { flight: 1, duration: 2.05, ease: 'none' }, 0)
        .to(state, { rabbit: 1, duration: 0.35, ease: 'power2.out' }, 1.75)
        .to(state, { word: 1, duration: 0.35, ease: 'power2.out' }, 2)
        .to(state, { rim: 0.9, duration: 0.9, ease: 'sine.out' }, 1.2)
        .to(state, { rim: 0, duration: 0.35, ease: 'sine.inOut' }, 2)
        .to(state, { charge: 0.9, duration: 1.5, ease: 'sine.out' }, 0.2)
        .to(state, { charge: 0, duration: 1.7, ease: 'sine.inOut' }, 2.35)
        .to(state, { shine: 1, duration: 1.65, ease: 'power2.inOut' }, 2.4)
        .to(state, { shineAlpha: 0.85, duration: 0.35, ease: 'sine.out' }, 2.4)
        .to(state, { shineAlpha: 0, duration: 0.75, ease: 'sine.inOut' }, 3.35)
        .to(state, { flare: 0.5, duration: 0.25, ease: 'sine.out' }, 2.3)
        .to(state, { flare: 0, duration: 0.7, ease: 'sine.inOut' }, 2.55);

      draw();
    },
    finish() {
      if (disposed) return;
      timeline?.kill();
      timeline = null;
      Object.assign(state, {
        flight: 1,
        rabbit: 1,
        word: 1,
        rim: 0,
        charge: 0,
        shine: 1,
        shineAlpha: 0,
        flare: 0,
      });
      draw();
    },
    pause() {
      timeline?.pause();
    },
    resume() {
      if (!disposed && timeline && timeline.progress() < 1) timeline.resume();
    },
    setDarkMode(dark: boolean) {
      light = !dark;
      draw();
    },
    destroy() {
      disposed = true;
      timeline?.kill();
      timeline = null;
      glow.width = 0;
      surface.width = 0;
      options.onGlow(0);
    },
  };
}
