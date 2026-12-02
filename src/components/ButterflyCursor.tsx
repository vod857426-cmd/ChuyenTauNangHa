import { useEffect, useRef, useState } from 'react';

const INTERACTIVE_SELECTOR =
  'button, a, [role="button"], input, select, textarea, label, summary, [tabindex="0"], [data-clickable]';

/**
 * Luminous pure-white glowing butterfly cursor inspired by Reference Image 4.
 * - Small, delicate size (24x24px) so it never obscures text or buttons.
 * - Glides smoothly across the screen using requestAnimationFrame (zero re-renders on move).
 * - Flutters its wings gracefully whenever hovering/pausing over a button or interactive element.
 * - Triggers an immediate energetic wing-flap + soft white sparkle burst on click.
 * - Automatically disabled on touch-only devices.
 */
export function ButterflyCursor() {
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const [isClicking, setIsClicking] = useState(false);

  const cursorRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef({ x: -120, y: -120, targetX: -120, targetY: -120, tilt: -8 });
  const hoveringRef = useRef(false);
  const visibleRef = useRef(false);
  const clickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

    const syncCapability = () => {
      const active = finePointer.matches;
      setEnabled(active);
      if (active) {
        document.documentElement.classList.add('butterfly-cursor-active');
      } else {
        document.documentElement.classList.remove('butterfly-cursor-active');
      }
    };

    syncCapability();
    finePointer.addEventListener('change', syncCapability);

    return () => {
      finePointer.removeEventListener('change', syncCapability);
      document.documentElement.classList.remove('butterfly-cursor-active');
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;

    let rafId = 0;

    const applyTransform = () => {
      const p = posRef.current;
      if (cursorRef.current) {
        cursorRef.current.style.transform = `translate3d(${p.x - 11}px, ${p.y - 9}px, 0) rotate(${p.tilt.toFixed(2)}deg)`;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const p = posRef.current;

      const prevX = visibleRef.current ? p.x : e.clientX;
      p.x = e.clientX;
      p.y = e.clientY;
      p.targetX = e.clientX;
      p.targetY = e.clientY;

      if (!visibleRef.current) {
        visibleRef.current = true;
        setVisible(true);
      }

      const vx = e.clientX - prevX;
      const targetTilt = hoveringRef.current
        ? -8
        : Math.max(-20, Math.min(20, vx * 0.7 - 6));
      p.tilt += (targetTilt - p.tilt) * 0.38;

      applyTransform();

      const targetEl = e.target as HTMLElement | null;
      const overInteractive = Boolean(targetEl?.closest(INTERACTIVE_SELECTOR));
      if (overInteractive !== hoveringRef.current) {
        hoveringRef.current = overInteractive;
        setIsHovering(overInteractive);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      setIsClicking(true);
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = window.setTimeout(() => {
        setIsClicking(false);
      }, 460);
    };

    const handleMouseLeave = () => {
      visibleRef.current = false;
      setVisible(false);
    };

    const handleWindowBlur = () => {
      visibleRef.current = false;
      setVisible(false);
    };

    const tick = () => {
      const p = posRef.current;
      // Gently relax butterfly tilt back toward its poised angle when pointer slows/stops
      const restTilt = hoveringRef.current ? -8 : -6;
      const tiltDiff = restTilt - p.tilt;
      if (Math.abs(tiltDiff) > 0.08) {
        p.tilt += tiltDiff * 0.16;
        applyTransform();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [enabled]);

  if (!enabled) return null;

  const stateAttr = isClicking ? 'clicking' : isHovering ? 'hover' : 'glide';

  return (
    <div
      ref={cursorRef}
      aria-hidden="true"
      data-state={stateAttr}
      className={`butterfly-cursor fixed top-0 left-0 z-[9999] pointer-events-none select-none transition-opacity duration-150 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      style={{ willChange: 'transform, opacity' }}
    >
      {/* Subtle luminous white ripple on click */}
      {isClicking && <span className="bf-click-spark" />}

      {/* Small dainty pure-white glowing butterfly silhouette matching Reference Image 4 */}
      <svg
        width="24"
        height="24"
        viewBox="0 0 32 32"
        fill="none"
        className="bf-svg block overflow-visible"
      >
        {/* Left Upper + Lower Scalloped Wing */}
        <g className="bf-wing-left">
          <path
            d="M15.4 14.3 C12.5 8.1, 4.9 4.9, 2.5 7.7 C0.8 9.8, 3.0 14.7, 6.9 16.5 C5.4 18.0, 5.2 21.8, 7.6 24.4 C9.6 26.5, 13.5 23.6, 15.2 18.7 Z"
            fill="#ffffff"
          />
        </g>

        {/* Right Upper + Lower Scalloped Wing */}
        <g className="bf-wing-right">
          <path
            d="M16.6 14.3 C19.5 8.1, 27.1 4.9, 29.5 7.7 C31.2 9.8, 29.0 14.7, 25.1 16.5 C26.6 18.0, 26.8 21.8, 24.4 24.4 C22.4 26.5, 18.5 23.6, 16.8 18.7 Z"
            fill="#ffffff"
          />
        </g>

        {/* Slender Center Body & Delicate Curved Antennae */}
        <ellipse cx="16" cy="16.4" rx="1.15" ry="4.5" fill="#ffffff" />
        <path
          d="M15.4 12.1 C14.5 9.2, 13.2 7.5, 11.7 6.8"
          stroke="#ffffff"
          strokeWidth="0.95"
          strokeLinecap="round"
        />
        <circle cx="11.5" cy="6.7" r="0.7" fill="#ffffff" />
        <path
          d="M16.6 12.1 C17.5 9.2, 18.8 7.5, 20.3 6.8"
          stroke="#ffffff"
          strokeWidth="0.95"
          strokeLinecap="round"
        />
        <circle cx="20.5" cy="6.7" r="0.7" fill="#ffffff" />
      </svg>
    </div>
  );
}
