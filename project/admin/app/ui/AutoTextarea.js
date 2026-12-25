// A text area as tall as what is written in it, up to a limit. It measures itself again when
// its width changes (the window is resized, or the tab it sits on is shown for the first time).

import { createElement as h, useLayoutEffect, useRef } from 'react';

export function AutoTextarea({ maxHeight = 520, ...props }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const fit = () => { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight + 2, maxHeight)}px`; };
    fit();
    let width = el.clientWidth;
    const watcher = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; fit(); } });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [props.value, maxHeight]);
  return h('textarea', { ...props, ref });
}
