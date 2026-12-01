// The static site has no presentation versions: no sample is one. On a desktop, timers run at normal speed.
// On a phone (the ReCCon demo), scrolling is the clock: timers, intervals and the CSS animations in the demo
// move forward only as far as the viewer has scrolled (mobile.js calls Present.advance).
const Present = (() => {
  const phone = () => !!document.body && matchMedia("(max-width: 760px)").matches && !document.body.classList.contains("lc") && !document.querySelector(".st"); // loaded in the head, before the body; the phone story (story.js) keeps its own time
  let clock = 0;
  const queue = [], ticks = new Set(), live = new Set(), tracked = new WeakMap();

  function later(fn, ms) {
    if (!phone()) return void setTimeout(fn, ms);
    queue.push({ at: clock + ms, fn });
    queue.sort((a, b) => a.at - b.at);
    setTimeout(flush, 0);
  }
  // An interval with a stop(): real time on a desktop, the scroll clock on a phone.
  function every(fn, ms) {
    if (!phone()) { const t = setInterval(fn, ms); return { stop: () => clearInterval(t) }; }
    const e = { next: clock + ms, ms: Math.max(1, ms), fn, on: true, stop: () => { e.on = false; ticks.delete(e); } };
    ticks.add(e);
    return e;
  }
  function flush() {
    for (let again = true; again;) {
      again = false;
      while (queue.length && queue[0].at <= clock) { queue.shift().fn(); again = true; }
      for (const e of [...ticks]) while (e.on && e.next <= clock) { e.next += e.ms; e.fn(); again = true; }
    }
  }
  // The demo's finite CSS animations, held still and set to the clock. The first two sections, on screen
  // when the demo opens, and the full reasoning, opened by a tap, play by themselves.
  const scope = (a) => {
    const t = a.effect && a.effect.target;
    return t && t.closest && t.closest(".v-main") && !t.matches(".v-main") && !t.closest("#sec-article, #sec-question, .v-details-body");
  };
  function syncAnimations() {
    if (!phone()) return;
    for (const a of document.getAnimations()) {
      const end = a.effect && a.effect.getComputedTiming().endTime;
      if (!Number.isFinite(end) || !scope(a)) continue;
      let t0 = tracked.get(a);
      if (t0 === undefined) {
        if (a.playState === "finished") continue;
        t0 = clock - (a.currentTime || 0);
        tracked.set(a, t0);
        a.pause();
        live.add(a);
      }
      if (!live.has(a)) continue;
      const at = Math.min(end, Math.max(0, clock - t0));
      if (at >= end) { live.delete(a); a.finish(); } else if (a.currentTime !== at) a.currentTime = at;
    }
    for (const a of live) if (a.playState === "idle" || !a.effect || !a.effect.target || !a.effect.target.isConnected) live.delete(a);
  }
  (function loop() { syncAnimations(); requestAnimationFrame(loop); })();

  function scroll(el, top, ms) {
    if (!el || phone()) return; // a phone never scrolls by itself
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
    every,
    scroll,
    rate: () => 1,
    instant: () => false,
    reset: () => {}, // the presentation versions start a sample over; there are none here
    // for mobile.js: move the clock on, and what is still waiting on it
    advance: (ms) => { clock += ms; flush(); syncAnimations(); },
    // finishes the held animations of an element and everything in it at once
    release: (el) => { for (const a of [...live]) { const t = a.effect && a.effect.target; if (t && (t === el || el.contains(t))) { live.delete(a); a.finish(); } } },
    settled: () => !queue.length && !ticks.size && !live.size,
    liveTargets: () => [...live].map((a) => a.effect && a.effect.target).filter(Boolean),
    waiting: () => queue.length + ticks.size > 0,
    phone,
  };
})();
