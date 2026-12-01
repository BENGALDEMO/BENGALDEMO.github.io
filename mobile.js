// Phones only: the article strip over the demo, the pipeline map made readable, and progression by scrolling.
// The ReCCon demo moves on its scroll clock (present.js): scrolling plays what is on screen, the continue
// buttons press themselves once everything above has played, and the page never scrolls by itself. The Long
// Context demo still presses each continue button once it is scrolled into view.
(() => {
  const phone = () => matchMedia("(max-width: 760px)").matches;
  const lc = () => document.body.classList.contains("lc");
  const main = () => document.querySelector(".v-main");
  const MS_PER_PX = 3; // how far the scroll clock moves per pixel scrolled

  // ---------- the article strip ----------
  const thing = () => (lc() ? "document" : "article");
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

  // ---------- the ReCCon demo: scrolling is the progression ----------
  const rc = () => phone() && !lc() && !!main();
  let railTap = 0;
  addEventListener("pointerdown", (e) => { if (e.target.closest && e.target.closest(".v-rail")) railTap = Date.now(); }, true);
  // The page's own scrolls (to a new section, to the pipeline) are dropped; a tap on the rail still jumps.
  function guard(m) {
    if (m.dataset.guarded) return;
    m.dataset.guarded = "1";
    const real = m.scrollTo.bind(m);
    m.scrollTo = (...args) => { if (!rc() || Date.now() - railTap < 900) real(...args); };
  }
  // The clock moves only once the newest animated part has come up into the lower fifth of the screen.
  function onScreen() {
    const m = main(), v = m.getBoundingClientRect(), line = v.bottom - v.height * 0.2;
    const rects = Present.liveTargets().map((t) => t.getBoundingClientRect()).filter((r) => r.width || r.height);
    if (rects.length) return rects.some((r) => r.top < line);
    if (!Present.waiting()) return false;
    const secs = m.querySelectorAll(".v-sec"), last = secs[secs.length - 1];
    return !last || last.getBoundingClientRect().top < line;
  }
  const atEnd = () => { const m = main(); return !!m && m.scrollTop + m.clientHeight >= m.scrollHeight - 4; };
  function feed(px) {
    if (px > 0 && rc() && !document.body.classList.contains("m-article") && onScreen()) Present.advance(px * MS_PER_PX);
  }
  let lastTop = 0, touchY = null, tries = 0;
  document.addEventListener("scroll", (e) => {
    const m = main();
    if (e.target !== m) return;
    const dy = m.scrollTop - lastTop;
    lastTop = m.scrollTop;
    if (rc()) feed(dy); else if (dy > 0) lcAdvanceSoon();
    ribbon();
  }, true);
  // At the bottom, a swipe or wheel further down still moves the clock (and asks for a sentence at the fork).
  addEventListener("touchstart", (e) => { touchY = e.touches[0].clientY; }, { passive: true });
  addEventListener("touchmove", (e) => {
    const y = e.touches[0].clientY, dy = touchY === null ? 0 : touchY - y;
    touchY = y;
    if (dy > 0 && atEnd()) { if (rc()) { feed(dy); atFork(); } else lcAdvance(); }
  }, { passive: true });
  addEventListener("wheel", (e) => { if (e.deltaY > 0 && atEnd()) { if (rc()) { feed(e.deltaY); atFork(); } else lcAdvance(); } }, { passive: true });

  // The continue buttons, hidden on a phone, press themselves once everything above them has played.
  const NEXT = [".ask-one:not(.used)", ".v-down:not(:disabled):not(.v-wait)", ".v-details-bar:not(.v-hold) .v-details-on", ".v-genbtn", ".v-genpart.rc"];
  const pressed = new WeakSet();
  setInterval(() => {
    if (!rc() || !Present.settled()) return;
    const b = [...main().querySelectorAll(NEXT.join(","))].find((x) => !pressed.has(x));
    if (b) { pressed.add(b); b.click(); }
  }, 200);

  // The fork: the sentences wait for a tap. Trying to scroll on raises the request, and a flagged sentence glows.
  function atFork() {
    const home = document.querySelector("#sec-home");
    if (!home || home.querySelector(".v-crux") || !home.querySelector(".v-picking") || !Present.settled()) return;
    if (++tries < 2) return;
    let toast = document.querySelector(".m-fork");
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "m-fork";
      toast.textContent = "Tap a sentence to continue";
      document.querySelector(".v-shell").append(toast);
    }
    toast.classList.remove("m-bump"); void toast.offsetWidth; toast.classList.add("m-bump");
    const rows = [...home.querySelectorAll(".home-lines .home-line:not(.unchecked)")];
    const row = rows.find((r) => r.querySelector(".home-flag-mark")) || rows[0];
    for (const r of rows) r.classList.toggle("m-nudge", r === row);
  }
  function clearFork() {
    if (document.querySelector("#sec-home .v-crux") || !document.querySelector("#sec-home")) {
      document.querySelector(".m-fork")?.remove();
      for (const r of document.querySelectorAll(".m-nudge")) r.classList.remove("m-nudge");
      tries = 0;
    }
  }

  // The current-section ribbon, above the article strip: the heading of the last section whose own heading has
  // slid up under the strip, in its colours; the page below takes that section's phase colour.
  let shown = null;
  function ribbon() {
    const shell = document.querySelector(".v-shell:not(.v-start)"), m = main();
    if (!shell || !m || !rc()) return;
    let el = shell.querySelector(":scope > .m-ribbon");
    if (!el) { el = document.createElement("div"); el.className = "m-ribbon"; shell.prepend(el); shown = null; }
    const top = m.getBoundingClientRect().top;
    let cur = m.querySelector(".v-sec");
    for (const sec of m.querySelectorAll(".v-sec")) {
      const hd = sec.id === "sec-article" ? null : sec.querySelector(".v-head h2");
      if (hd && hd.getBoundingClientRect().top < top + 2) cur = sec;
    }
    if (!cur || cur === shown) return;
    shown = cur;
    const title = document.createElement("div");
    title.className = "m-ribbon-t";
    if (cur.id === "sec-article") title.textContent = "Reasoning Chain Consistency Demo";
    else for (const n of cur.querySelector(".v-head h2").childNodes) title.append(n.cloneNode(true));
    el.replaceChildren(title);
    shell.style.setProperty("--m-phase", getComputedStyle(cur).getPropertyValue("--phase").trim() || "#6e6e73");
  }

  // ---------- the Long Context demo: a continue button presses itself once scrolled fully into view ----------
  const LC_NEXT = [".v-down:not(:disabled):not(.v-wait)", ".v-genbtn"];
  let cooldown = 0;
  const lcAdvanceSoon = () => requestAnimationFrame(lcAdvance);
  function lcAdvance() {
    const m = main();
    if (!m || !phone() || !lc() || Date.now() < cooldown || document.body.classList.contains("m-article")) return;
    const view = m.getBoundingClientRect();
    for (const el of m.querySelectorAll(LC_NEXT.join(","))) {
      if (!el.getClientRects().length) continue;
      const r = el.getBoundingClientRect();
      if (r.top >= view.top && r.bottom <= view.bottom - 8) { cooldown = Date.now() + 1500; el.click(); return; }
    }
  }

  function sync() {
    strip();
    for (const svg of document.querySelectorAll("svg.cx-map:not([data-fit])")) fitCrux(svg);
    const m = main();
    if (m && phone() && !lc()) guard(m);
    ribbon();
    clearFork();
  }
  new MutationObserver(sync).observe(document.getElementById("app") || document.body, { childList: true, subtree: true });
  sync();
})();
