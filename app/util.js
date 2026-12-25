// Small helpers shared by the page's components. No DOM access at import time,
// so the same files run on the server (first paint) and in the browser.

import { useEffect, useRef } from '../vendor/react.js?v=8152baac9846';

export const two = (n) => String(n).padStart(2, '0');

// Fill "{name}" placeholders of a wording string.
export const fill = (template, vars = {}) => String(template ?? '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));

// "42% 49%" for an image with a focus point, "center" otherwise.
export const focusOf = (image) => image?.focus || 'center';

// A little under the full width: a phone with a very dense screen then takes the 1140-pixel file, not the desktop one of twice the weight.
export const HERO_SIZES = '(max-width:760px) 88vw, 55vw';
export const LIST_SIZES = '(max-width:760px) 90vw, 32vw';

// The two widths of a photo, when a smaller copy exists.
export const srcSetOf = (image) => (image?.small && image.smallW && image.w ? `${image.small} ${image.smallW}w, ${image.src} ${image.w}w` : undefined);

// Keep scrolling and pinch zoom native. Only a deliberate horizontal gesture changes a slide.
export function useSwipe(ref, step) {
  const latest = useRef(step);
  latest.current = step;
  useEffect(() => {
    const surface = ref.current;
    if (!surface) return undefined;
    let start = null;
    const down = (e) => {
      if (!e.isPrimary) { start = null; return; }
      if (e.button !== 0 || e.target.closest('button,a')) return;
      start = { id: e.pointerId, x: e.clientX, y: e.clientY };
      if (e.pointerType === 'mouse') surface.setPointerCapture(e.pointerId);
    };
    const cancel = () => { start = null; };
    const up = (e) => {
      if (!start || start.id !== e.pointerId) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      start = null;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4) latest.current(dx < 0 ? 1 : -1);
    };
    surface.addEventListener('pointerdown', down);
    surface.addEventListener('pointercancel', cancel);
    surface.addEventListener('pointerup', up);
    return () => {
      surface.removeEventListener('pointerdown', down);
      surface.removeEventListener('pointercancel', cancel);
      surface.removeEventListener('pointerup', up);
    };
  }, [ref]);
}
