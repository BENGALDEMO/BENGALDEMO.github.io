// The static site has no presentation versions: no sample is one, and timers and scrolls run at normal speed.
const Present = (() => {
  const later = (fn, ms) => setTimeout(fn, ms);
  function scroll(el, top, ms) {
    if (!el) return;
    const from = el.scrollTop, t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      el.scrollTop = from + (top - from) * e;
      if (k < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  return {
    setup: () => {},
    is: () => false,
    arrows: () => null,
    later,
    scroll,
    rate: () => 1,
    instant: () => false,
  };
})();
