// Phones only: the article strip over the demo, which opens when tapped, and scrolling that continues the demo.
(() => {
  const phone = () => matchMedia("(max-width: 760px)").matches;
  const main = () => document.querySelector(".v-main");

  // ---------- the article strip ----------
  const thing = () => (document.body.classList.contains("lc") ? "document" : "article");
  const label = () => (document.body.classList.contains("m-article") ? "Hide ▴" : `Show ${thing()} ▾`);
  function setOpen(open) {
    document.body.classList.toggle("m-article", open);
    const pane = document.querySelector(".v-article");
    if (pane && !open) pane.scrollTop = 0;
    for (const b of document.querySelectorAll(".m-arttoggle")) b.textContent = label();
  }
  function strip() {
    const pane = document.querySelector(".v-shell:not(.v-start) .v-article");
    if (!pane) { document.body.classList.remove("m-article"); return; }
    if (pane.querySelector(":scope > .m-arttoggle")) return;
    const b = document.createElement("button");
    b.className = "m-arttoggle";
    b.textContent = label();
    b.onclick = (e) => { e.stopPropagation(); setOpen(!document.body.classList.contains("m-article")); };
    pane.prepend(b);
    // a tap anywhere on the closed strip opens it
    pane.addEventListener("click", () => { if (phone() && !document.body.classList.contains("m-article")) setOpen(true); });
  }
  new MutationObserver(strip).observe(document.getElementById("app") || document.body, { childList: true, subtree: true });
  strip();

  // ---------- scrolling continues the demo ----------
  // A button that only moves the demo on is pressed once the viewer scrolls it fully into view. Choices that
  // change what comes next (a sentence, one of several questions) have no such button, so scrolling stops there.
  const NEXT = [".ask-one:not(.used)", ".v-down:not(:disabled):not(.v-wait)", ".v-details-bar:not(.v-hold) .v-details-on", ".v-genbtn", ".v-genpart.rc"];
  let gesture = 0, lastTop = 0, cooldown = 0, startY = null;
  const mark = () => { gesture = Date.now(); };
  addEventListener("wheel", (e) => { mark(); if (e.deltaY > 0 && atEnd()) advance(); }, { passive: true });
  addEventListener("touchstart", (e) => { mark(); startY = e.touches[0].clientY; }, { passive: true });
  addEventListener("touchmove", mark, { passive: true });
  // a swipe up the screen with nothing left to scroll still means "on"
  addEventListener("touchend", (e) => {
    const y = e.changedTouches[0].clientY;
    if (startY !== null && startY - y > 40 && atEnd()) advance();
    startY = null;
  }, { passive: true });
  function atEnd() {
    const m = main();
    return !!m && m.scrollTop + m.clientHeight >= m.scrollHeight - 4;
  }

  // Where a button sits once scrolled to: a sticky bar counts as the end of the box it follows.
  function place(el) {
    const bar = el.closest(".v-details-bar");
    const box = bar && bar.parentElement;
    const r = el.getBoundingClientRect();
    if (!box) return r;
    const b = box.getBoundingClientRect();
    return { top: b.bottom - r.height, bottom: b.bottom };
  }
  function onScroll() {
    const m = main();
    if (!m || !phone()) return;
    const down = m.scrollTop > lastTop + 1;
    lastTop = m.scrollTop;
    if (down && Date.now() - gesture < 900) advance();
  }
  function advance() {
    const m = main();
    if (!m || !phone() || Date.now() < cooldown || document.body.classList.contains("m-article")) return;
    const view = m.getBoundingClientRect();
    for (const el of m.querySelectorAll(NEXT.join(","))) {
      if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue;
      const r = place(el);
      if (r.top >= view.top && r.bottom <= view.bottom - 8) {
        cooldown = Date.now() + 1500;
        el.click();
        return;
      }
    }
  }
  document.addEventListener("scroll", (e) => { if (e.target === main()) onScroll(); }, true);
})();
