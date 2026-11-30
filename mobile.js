// Phones only: the article strip over the demo, which opens when tapped, and scrolling that continues the demo.
(() => {
  const phone = () => matchMedia("(max-width: 760px)").matches;
  const main = () => document.querySelector(".v-main");

  // ---------- the article strip ----------
  const thing = () => (document.body.classList.contains("lc") ? "document" : "article");
  const label = () => (document.body.classList.contains("m-article") ? `Hide the ${thing()}` : `Show the ${thing()}`);
  const CHEVRONS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 6 5 5 5-5"/><path d="m7 13 5 5 5-5"/></svg>'; // Lucide "chevrons-down" (ISC licence)
  function setOpen(open) {
    document.body.classList.toggle("m-article", open);
    const pane = document.querySelector(".v-article");
    if (pane && !open) pane.scrollTop = 0;
    for (const b of document.querySelectorAll(".m-arttoggle")) b.setAttribute("aria-label", label());
  }
  function strip() {
    const pane = document.querySelector(".v-shell:not(.v-start) .v-article");
    if (!pane) { document.body.classList.remove("m-article"); return; }
    if (pane.querySelector(":scope > .m-arttoggle")) return;
    const b = document.createElement("button");
    b.className = "m-arttoggle";
    b.innerHTML = CHEVRONS;
    b.setAttribute("aria-label", label());
    b.onclick = (e) => { e.stopPropagation(); setOpen(!document.body.classList.contains("m-article")); };
    pane.prepend(b);
    // a tap anywhere on the closed strip opens it
    pane.addEventListener("click", () => { if (phone() && !document.body.classList.contains("m-article")) setOpen(true); });
  }
  // ---------- the pipeline map, readable on a phone ----------
  // Its labels are drawn larger in the map's own units, the column headings over two lines, and each chain's
  // name shrunk back until it clears its score.
  const SVGNS = "http://www.w3.org/2000/svg";
  function fitCrux(svg) {
    if (!phone() || svg.dataset.fit) return;
    svg.dataset.fit = "1";
    svg.setAttribute("viewBox", "0 -26 760 240");
    for (const t of svg.querySelectorAll("text.cx-head")) {
      const words = t.textContent.trim().split(/\s+/);
      if (words.length < 2) continue;
      const cut = words.length === 3 && words[1].length <= 3 ? 2 : Math.ceil(words.length / 2); // "Verify and / Reweigh"
      const x = t.getAttribute("x");
      t.textContent = "";
      [[words.slice(0, cut).join(" "), -6], [words.slice(cut).join(" "), 16]].forEach(([line, y]) => {
        const s = document.createElementNS(SVGNS, "tspan");
        s.setAttribute("x", x); s.setAttribute("y", y); s.textContent = line;
        t.append(s);
      });
    }
    for (const g of svg.querySelectorAll(".cx-chain")) {
      const name = g.querySelector(".cx-tl"), score = g.querySelector(".cx-tr");
      if (!name || !score) continue;
      name.setAttribute("x", "176");
      const s = score.getBBox(), left = s.x - s.width * 0.15 - 6; // room for the score growing 15% when its chain leads
      for (let size = 17; size > 11; size--) {
        name.style.fontSize = `${size}px`;
        if (name.getBBox().x + name.getBBox().width < left) break;
      }
    }
  }
  function sync() {
    strip();
    for (const svg of document.querySelectorAll("svg.cx-map:not([data-fit])")) fitCrux(svg);
  }
  new MutationObserver(sync).observe(document.getElementById("app") || document.body, { childList: true, subtree: true });
  sync();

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
