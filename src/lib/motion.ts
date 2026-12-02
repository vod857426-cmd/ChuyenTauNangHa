export const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const NATURAL_SPRING = {
  type: 'spring' as const,
  stiffness: 100,
  damping: 20,
  mass: 0.9,
};

export const DRAWER_SPRING = {
  type: 'spring' as const,
  stiffness: 190,
  damping: 26,
  mass: 0.85,
};

export const INDICATOR_SPRING = {
  type: 'spring' as const,
  stiffness: 280,
  damping: 28,
};

function easeOutExpoCurve(t: number): number {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/** Smooth power3.inOut curve for cinematic vertical scrollytelling glides */
function easeInOutPower3(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

type ScrollEasing = 'power3InOut' | 'expoOut';

let activeScrollCancel: (() => void) | null = null;

function runInertialScroll(
  targetY: number,
  durationMs: number,
  easing: ScrollEasing = 'power3InOut'
): void {
  if (activeScrollCancel) {
    activeScrollCancel();
    activeScrollCancel = null;
  }

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clampedTarget = Math.max(0, targetY);

  if (prefersReduced) {
    window.scrollTo({ top: clampedTarget, behavior: 'auto' });
    return;
  }

  const startY = window.scrollY;
  const delta = clampedTarget - startY;
  if (Math.abs(delta) < 2) return;

  let startTime: number | null = null;
  let rafId = 0;
  let cancelled = false;

  const cleanup = () => {
    window.removeEventListener('wheel', cancel);
    window.removeEventListener('touchstart', cancel);
    window.removeEventListener('keydown', cancel);
    if (activeScrollCancel === cancel) activeScrollCancel = null;
  };

  const cancel = () => {
    cancelled = true;
    if (rafId) window.cancelAnimationFrame(rafId);
    cleanup();
  };

  activeScrollCancel = cancel;
  window.addEventListener('wheel', cancel, { passive: true });
  window.addEventListener('touchstart', cancel, { passive: true });
  window.addEventListener('keydown', cancel, { passive: true });

  const curve = easing === 'expoOut' ? easeOutExpoCurve : easeInOutPower3;

  const step = (timestamp: number) => {
    if (cancelled) return;
    if (startTime === null) startTime = timestamp;
    const elapsed = timestamp - startTime;
    const progress = Math.min(1, elapsed / durationMs);
    const eased = curve(progress);
    window.scrollTo({ top: startY + delta * eased, behavior: 'instant' });

    if (progress < 1) {
      rafId = window.requestAnimationFrame(step);
    } else {
      cleanup();
    }
  };

  rafId = window.requestAnimationFrame(step);
}

/**
 * Inertial physics-curved smooth scrolling to an element ID.
 * Uses silky power3.inOut easing by default and respects prefers-reduced-motion.
 */
export function smoothScrollToId(
  targetId: string,
  offsetPx = 0,
  durationMs = 900,
  easing: ScrollEasing = 'power3InOut'
): void {
  const el = document.getElementById(targetId);
  if (!el) return;
  const targetY = el.getBoundingClientRect().top + window.scrollY - offsetPx;
  runInertialScroll(targetY, durationMs, easing);
}

/**
 * Brisk, smooth inertial scroll-back-to-top glide.
 */
export function smoothScrollToTop(durationMs = 700): void {
  runInertialScroll(0, durationMs, 'expoOut');
}
