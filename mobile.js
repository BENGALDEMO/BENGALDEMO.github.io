// Phones only: the article strip over the demo, the pipeline map made readable, and progression by scrolling.
// The ReCCon demo moves on its scroll clock (present.js): scrolling plays what is on screen, the continue
// buttons press themselves once everything above has played, the pipeline and the unlearning picture hold
// the page still while scrolling plays them, and the page never scrolls by itself. The Long Context demo still
// presses each continue button once it is scrolled into view.
(() => {
  const phone = () => matchMedia("(max-width: 760px)").matches;
  const lc = () => document.body.classList.contains("lc");
  const main = () => document.querySelector(".v-main");
  const MS_PER_PX = 3; // how far the scroll clock moves per pixel scrolled
  const HOLD_PX = 140; // how far to keep scrolling past a finished pipeline before the page moves again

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
    b.onclick = (e) => { e.stopPropagation(); if (exploring()) exitExplore(); else setOpen(!document.body.classList.contains("m-article")); };
    pane.prepend(b);
    syncToggle();
    pane.addEventListener("click", () => { if (phone() && !document.body.classList.contains("m-article")) setOpen(true); });
  }

  // ---------- the Long Context demo's document explorer (phones) ----------
  // Tapping a retrieval method opens the document over most of the screen, with only that method and its ruler
  // at the bottom; the other two shrink to thin bars that switch to them. Close returns to the page where it was.
  let exploreTop = 0;
  const exploring = () => document.body.classList.contains("m-explore");
  function syncToggle() {
    for (const b of document.querySelectorAll(".m-arttoggle")) {
      const close = exploring();
      if (close !== b.classList.contains("m-close")) {
        b.classList.toggle("m-close", close);
        if (close) b.textContent = "Close"; else b.innerHTML = CHEVRONS;
      }
      b.setAttribute("aria-label", close ? "Close the document" : label());
    }
  }
  let nudged = false;
  function enterExplore() {
    if (exploring()) return;
    const m = main();
    exploreTop = m ? m.scrollTop : 0;
    document.body.classList.add("m-explore", "m-article");
    syncToggle();
    if (!nudged) { nudged = true; setTimeout(nudge, 700); }
  }
  // The first time only: the document drifts slowly down and eases to a stop, to show it can be scrolled; a touch
  // on it stops the drift at once.
  function nudge() {
    const a = document.querySelector(".v-article");
    if (!a || !exploring()) return;
    const pane = [a, ...a.querySelectorAll("*")].find((e) => e.scrollHeight > e.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
    if (!pane) return;
    const from = pane.scrollTop, by = Math.min(320, pane.scrollHeight - pane.clientHeight - from), t0 = performance.now(), ms = 2600;
    let stop = false;
    const halt = () => { stop = true; };
    pane.addEventListener("touchstart", halt, { once: true, passive: true });
    pane.addEventListener("wheel", halt, { once: true, passive: true });
    const step = (now) => {
      if (stop || !exploring()) return;
      const k = Math.min(1, (now - t0) / ms), e = 1 - (1 - k) ** 3;
      pane.scrollTop = from + by * e;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function exitExplore() {
    document.body.classList.remove("m-explore");
    setOpen(false);
    syncToggle();
    requestAnimationFrame(() => { const m = main(); if (m) { m.scrollTop = exploreTop; lastTop = m.scrollTop; } lcRibbon(); });
  }
  document.addEventListener("click", (e) => {
    if (!phone() || !lc()) return;
    const opt = e.target.closest && e.target.closest(".lc-opt");
    if (!opt) return;
    // the method already picked opens the explorer, never unpicks itself
    if (opt.classList.contains("on")) { e.stopPropagation(); e.preventDefault(); enterExplore(); return; }
    setTimeout(() => { if (document.querySelector(".lc-opt.on")) enterExplore(); }, 0);
  }, true);

  // ---------- the Long Context demo's ribbon (phones) ----------
  // Under the document strip, two fixed lines: the part of the demo being read. As a part's place on the page
  // comes up the screen, its heading pushes the one before up and out, in step with the scrolling; where only
  // the grey line changes, only it moves.
  const LCW = 120; // pixels of scrolling over which one heading gives way to the next
  const NAMES_LC = { full: "Full context", bm25: "BM25", attn: "Attention" };
  const span = (cls, text) => { const s = document.createElement("span"); s.className = cls; s.textContent = text; return s; };
  function lcBest() {
    const res = [...document.querySelectorAll("#sec-facts .lc-ftable tfoot td.lc-fcol")].map((td) => {
      const m = td.textContent.match(/(\d+)\s+of\s+(\d+)/), n = [...td.classList].find((c) => c.startsWith("m-"));
      return m && n ? { n: n.slice(2), got: Number(m[1]), of: Number(m[2]) } : null;
    }).filter(Boolean);
    if (!res.length) return null;
    if (res.every((r) => r.got === r.of)) return "All methods found all Key Facts";
    const top = Math.max(...res.map((r) => r.got)), win = res.filter((r) => r.got === top).map((r) => NAMES_LC[r.n] || r.n);
    if (win.length === res.length) return "All methods found the same Key Facts";
    return `${win.join(" and ")} did best`;
  }
  function lcHeads(m) {
    const top0 = m.getBoundingClientRect().top - m.scrollTop;
    const at = (sel, frac = 0) => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return r.top - top0 + r.height * frac; };
    const nq = document.querySelectorAll("#sec-question .v-sugs li").length;
    const best = lcBest();
    const ev = () => [span("m-cy", "Evidence"), " Retrieval"];
    return [
      { y: 0, title: ["Long Context Demo"], sub: ["Language Models struggle when provided too much context."] },
      { y: at("#sec-article .v-tease"), title: ["Long Context Demo"], sub: ["Can we improve performance by choosing the context?"] },
      { y: at("#sec-question"), title: [nq > 1 ? "Select a question to test the model:" : "Let's test the model with a question:"], sub: ["We'll use this to test evidence retrieval"] },
      { y: at("#sec-chunks"), title: ev(), sub: ["Explore how each method retrieves evidence."] },
      { y: at("#sec-chunks .lc-opts", 0.5), title: ev(), sub: ["Click a retrieval method to see the evidence it selects!"] },
      { y: at("#sec-chunks .v-tease"), title: ev(), sub: ["Which method extracts the best info for the question?"] },
      { y: at("#sec-facts"), title: [span("m-gr", "Retrieval"), " Verification"], sub: ["Check which method found the Key Facts"] },
      // the result as soon as the table's totals come into view at the bottom
      best ? { y: at("#sec-facts .lc-ftable tfoot"), line: 0.88, title: [span("m-gr", "Retrieval"), " Verification"], sub: [best] } : null,
      // the answer once Overall Results has nearly gone off the top
      { y: at("#sec-answer"), line: 0.1, title: [span("m-bl", "Generate"), " model answer with ", span("m-cy", "evidence")], sub: ["See how the model responded with attention retrieval"] },
    ].filter((x) => x && x.y !== null);
  }
  const text = (nodes) => nodes.map((x) => (x.nodeType ? x.textContent : x)).join("");
  function fillCard(c, head) {
    if (c.dataset.k === text(head.title) + "|" + text(head.sub)) return;
    c.dataset.k = text(head.title) + "|" + text(head.sub);
    c.querySelector(".m-rib-t span").replaceChildren(...head.title.map((x) => (x.nodeType ? x.cloneNode(true) : x)));
    c.querySelector(".m-rib-s span").replaceChildren(...head.sub.map((x) => (x.nodeType ? x.cloneNode(true) : x)));
  }
  function lcRibbon() {
    const shell = document.querySelector(".v-shell:not(.v-start)"), m = main();
    if (!shell || !m || !phone() || !lc()) return;
    let el = shell.querySelector(":scope > .m-lcrib");
    if (!el) {
      el = document.createElement("div");
      el.className = "m-lcrib";
      el.innerHTML = '<div class="m-rib-win"><div class="m-rib-card"><div class="m-rib-t"><span></span></div><div class="m-rib-s"><span></span></div></div><div class="m-rib-card"><div class="m-rib-t"><span></span></div><div class="m-rib-s"><span></span></div></div></div>';
      shell.prepend(el);
    }
    const [A, B] = el.querySelectorAll(".m-rib-card");
    const y = m.scrollTop, heads = lcHeads(m).map((h0) => ({ ...h0, arrive: h0.y - (h0.line ?? 0.3) * m.clientHeight })).sort((a, b) => a.arrive - b.arrive);
    const arrive = heads.map((h0) => h0.arrive);
    let i = 0;
    while (i + 1 < heads.length && arrive[i + 1] - LCW <= y) i++;
    const k = i > 0 ? Math.max(0, Math.min(1, (y - (arrive[i] - LCW)) / LCW)) : 1;
    const from = heads[Math.max(0, i - 1)], to = heads[i], moving = k < 1 && i > 0;
    const same = moving && text(from.title) === text(to.title);
    fillCard(A, moving ? from : to);
    fillCard(B, to);
    B.hidden = !moving;
    B.querySelector(".m-rib-t").style.visibility = same ? "hidden" : "";
    A.style.transform = moving && !same ? `translateY(${-k * 100}%)` : "";
    B.style.transform = moving && !same ? `translateY(${(1 - k) * 100}%)` : "";
    A.querySelector(".m-rib-s span").style.transform = same ? `translateY(${-k * 100}%)` : "";
    B.querySelector(".m-rib-s span").style.transform = same ? `translateY(${(1 - k) * 100}%)` : "";
  }

  function lcFacts() {
    const m = main(), table = document.querySelector("#sec-facts .lc-ftable");
    if (!m || !table || !phone() || !lc()) return;
    const bottom = m.getBoundingClientRect().bottom;
    for (const tr of table.querySelectorAll("thead tr, tbody tr, tfoot tr")) {
      const v = Math.max(0, Math.min(1, (bottom - 30 - tr.getBoundingClientRect().top) / 90));
      tr.style.opacity = String(v);
      tr.style.visibility = v > 0 ? "" : "hidden";
      tr.style.transform = v < 1 ? `translateY(${(1 - v) * 14}px)` : "";
    }
  }
  // 9: above the document's figures, what they mean
  function lcHeroNote() {
    if (!phone() || !lc()) return;
    for (const hero of document.querySelectorAll(".lc-hero")) {
      if (hero.previousElementSibling && hero.previousElementSibling.classList.contains("m-hero-k")) continue;
      const p = document.createElement("p");
      p.className = "m-hero-k";
      p.textContent = "This document is large enough to cause context rot. It contains:";
      hero.before(p);
    }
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
    // the ReCCon page's weights: a little smaller and further left, so they end well before the pipes after them
    if (!lc()) for (const w of svg.querySelectorAll("text.cx-tl.small")) { w.setAttribute("x", "495"); w.style.fontSize = "13px"; }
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
  let realScroll = null;
  function guard(m) {
    if (m.dataset.guarded) return;
    m.dataset.guarded = "1";
    const real = m.scrollTo.bind(m);
    realScroll = real;
    m.scrollTo = (...args) => { if (!rc() || Date.now() - railTap < 900) real(...args); };
  }

  // The pipeline and the unlearning picture lock the page: once one has scrolled up into place, the page holds
  // still and scrolling plays it; when it has played (and a little more scrolling), the page moves again.
  const LOCKS = ".v-crux:not(.still), .v-ua";
  let locked = null, held = 0;
  function lockable() {
    const m = main(), v = m.getBoundingClientRect();
    for (const el of m.querySelectorAll(LOCKS)) {
      if (el.dataset.played) continue;
      const busy = Present.liveTargets().some((t) => el.contains(t));
      el.dataset.seen = el.dataset.seen || String(Date.now());
      if (!busy) { if (Date.now() - Number(el.dataset.seen) > 600) el.dataset.played = "1"; continue; } // drawn still: nothing to play
      const r = el.getBoundingClientRect();
      if (r.height && (r.top <= v.top + v.height * 0.3 || r.bottom <= v.bottom - 8)) return el;
    }
    return null;
  }
  // Locking pins the picture at the same spot near the top of the screen, wherever the page had got to.
  function lock(el) {
    locked = el; held = 0;
    const m = main(), v = m.getBoundingClientRect(), r = el.getBoundingClientRect();
    const top = Math.max(0, m.scrollTop + r.top - v.top - v.height * 0.12);
    adjusting = true;
    (realScroll || m.scrollTo.bind(m))({ top, behavior: "smooth" });
    setTimeout(() => { lastTop = m.scrollTop; adjusting = false; m.style.overflowY = "hidden"; }, 380);
    document.body.classList.add("m-locked");
  }
  function unlock() {
    if (locked) locked.dataset.played = "1";
    locked = null;
    const m = main();
    if (m) m.style.overflowY = "";
    document.body.classList.remove("m-locked");
  }
  const lockBusy = () => !!locked && (Present.liveTargets().some((t) => locked.contains(t)) || Present.waiting());

  // The clock moves only once the newest animated part (outside a lock that has not yet taken hold) has come up
  // into the lower fifth of the screen.
  function onScreen() {
    const m = main(), v = m.getBoundingClientRect(), line = v.bottom - v.height * 0.2;
    const rects = Present.liveTargets().filter((t) => !t.closest(LOCKS)).map((t) => t.getBoundingClientRect()).filter((r) => r.width || r.height);
    if (rects.length) return rects.some((r) => r.top < line);
    if (!Present.waiting()) return false;
    const secs = m.querySelectorAll(".v-sec"), last = secs[secs.length - 1];
    return !last || last.getBoundingClientRect().top < line;
  }
  const atEnd = () => { const m = main(); return !!m && m.scrollTop + m.clientHeight >= m.scrollHeight - 4; };
  function feed(px) {
    if (px <= 0 || !rc() || document.body.classList.contains("m-article")) return;
    if (locked) {
      if (!locked.isConnected) return unlock();
      if (lockBusy()) Present.advance(px * MS_PER_PX);
      else if ((held += px) > HOLD_PX) unlock();
      return;
    }
    if (onScreen()) Present.advance(px * MS_PER_PX);
    const el = lockable();
    if (el) lock(el);
  }
  let lastTop = 0, touchY = null;
  document.addEventListener("scroll", (e) => {
    const m = main();
    if (e.target !== m) return;
    const dy = m.scrollTop - lastTop;
    lastTop = m.scrollTop;
    if (rc()) { if (!adjusting) feed(dy); } else if (dy < 0) pull = 0; // the Long Context demo moves on only by pulling at the bottom
    ribbon();
    lcRibbon();
    lcFacts();
  }, true);
  // A swipe or wheel with nothing to scroll (at the bottom, or while locked) still moves the clock.
  let gesture = 0, startY = null;
  let startAtEnd = false, endSince = 0;
  addEventListener("touchstart", (e) => { touchY = startY = e.touches[0].clientY; pull = 0; startAtEnd = atEnd(); }, { passive: true }); // a tap is not a scroll
  let tapAt = 0;
  addEventListener("click", () => { tapAt = Date.now(); }, true);
  addEventListener("touchmove", (e) => {
    gesture = Date.now();
    const y = e.touches[0].clientY, dy = touchY === null ? 0 : touchY - y;
    touchY = y;
    if (dy > 0 && rc() && (locked || atEnd())) feed(dy);
    if (dy > 0 && !rc() && lc() && startAtEnd && atEnd()) lcPull(dy); // only a swipe begun at the bottom
  }, { passive: true });
  addEventListener("touchend", () => { startY = null; }, { passive: true });
  addEventListener("wheel", (e) => {
    gesture = Date.now();
    if (!atEnd()) endSince = 0; else if (!endSince) endSince = Date.now();
    if (e.deltaY > 0 && (locked || atEnd())) { if (rc()) feed(e.deltaY); else if (lc() && Date.now() - endSince > 500) lcPull(e.deltaY); }
  }, { passive: true });

  // The continue buttons, hidden on a phone, press themselves once everything above them has played.
  const NEXT = [".ask-one:not(.used)", ".v-down:not(:disabled):not(.v-wait)", ".v-details-bar:not(.v-hold) .v-details-on", ".v-genbtn", ".v-genpart.rc"];
  const pressed = new WeakSet();
  setInterval(() => {
    if (!rc() || locked || !Present.settled()) return;
    const b = [...main().querySelectorAll(NEXT.join(","))].find((x) => !pressed.has(x));
    if (b) { pressed.add(b); b.click(); return; }
    pickSentence();
  }, 200);
  // Once the sentences have their verdicts, the most telling one opens by itself: the article's flagged sentence.
  // A tap on another still switches to it.
  function pickSentence() {
    const home = document.querySelector("#sec-home");
    if (!home || home.dataset.picked || home.querySelector(".v-crux") || !home.querySelector(".v-picking")) return;
    home.dataset.picked = "1";
    const rows = [...home.querySelectorAll(".home-lines .home-line:not(.unchecked)")];
    const row = rows.find((r) => r.querySelector(".home-flag-mark")) || rows.find((r) => [...r.classList].includes("tint-false")) || rows[0];
    if (row) row.click();
  }

  // The answer becomes the text that splits: when the sentences' section begins, the answer's own text gives way
  // to the same text in that section, in the same place on the screen.
  let adjusting = false;
  function merge() {
    const ans = document.querySelector("#sec-answer"), home = document.querySelector("#sec-home"), para = home && home.querySelector(".v-para");
    if (!ans || !para || ans.classList.contains("m-merged")) return;
    const was = ans.querySelector(".v-bubble.model .v-text");
    const before = was ? was.getBoundingClientRect().top : null;
    Present.release(home);
    ans.classList.add("m-merged");
    if (before !== null) {
      adjusting = true;
      const m = main();
      m.scrollTop += para.getBoundingClientRect().top - before;
      lastTop = m.scrollTop;
      requestAnimationFrame(() => { adjusting = false; });
    }
  }

  // Opening ReCCon's full reasoning grows the page below; closing it puts its button back where it was on the
  // screen, so the page does not jump on into the next section.
  document.addEventListener("click", (e) => {
    if (!rc()) return;
    const btn = e.target.closest && e.target.closest(".v-details-btn, .v-details-hide");
    if (!btn) return;
    const box = btn.closest(".v-details"), closing = btn.classList.contains("v-details-hide") ? !btn.closest(".v-details").querySelector(".stk.v-cards-off") : box && box.classList.contains("open");
    if (!closing) return;
    const anchor = box.querySelector(".v-details-btn") || btn, before = anchor.getBoundingClientRect().top;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const m = main();
      adjusting = true;
      m.scrollTop += anchor.getBoundingClientRect().top - before;
      lastTop = m.scrollTop;
      requestAnimationFrame(() => { adjusting = false; });
    }));
  }, true);

  // ---------- the current-section ribbon ----------
  // Under the article strip, in the sections' own heading style and the page's colour: the heading of the section
  // being read, and under it its grey line (or, at the end of the answer, its question), which fade as they change.
  // The headings themselves are not shown again in the page.
  let shownTitle = null, shownSub = null;
  function current() {
    const m = main();
    if (m.scrollTop < 24) return { sec: m.querySelector("#sec-article"), intro: true };
    const line = m.getBoundingClientRect().top + m.clientHeight * 0.35;
    let cur = null;
    for (const sec of m.querySelectorAll(".v-sec:not(#sec-article)")) if (sec.getBoundingClientRect().top < line) cur = sec;
    cur = cur || m.querySelector(".v-sec:not(#sec-article)");
    // until the answer splits into its sentences, the text being read is still the answer
    if (cur && cur.id === "sec-home" && !cur.querySelector(".home-lines")) cur = m.querySelector("#sec-answer") || cur;
    return { sec: cur };
  }
  function nodes(el) { return el ? [...el.childNodes].map((n) => n.cloneNode(true)) : []; }
  function ribbon() {
    const shell = document.querySelector(".v-shell:not(.v-start)"), m = main();
    if (!shell || !m || !rc()) return;
    let el = shell.querySelector(":scope > .m-ribbon");
    if (!el) {
      el = document.createElement("div");
      el.className = "m-ribbon";
      el.innerHTML = '<div class="v-head"><h2></h2><p class="lead"></p></div>';
      shell.prepend(el);
      shownTitle = shownSub = null;
    }
    const { sec, intro } = current();
    if (!sec) return;
    let title, sub;
    if (intro) {
      title = [document.createTextNode("Reasoning Chain Consistency Demo")];
      sub = nodes(sec.querySelector(".v-tagline"));
    } else {
      title = nodes(sec.querySelector(".v-head h2"));
      const tease = sec.querySelector(".v-tease:not(.v-wait)");
      sub = tease ? nodes(tease) : nodes(sec.querySelector(".v-head .lead"));
    }
    const tKey = (intro ? "intro" : sec.id), sKey = sub.map((n) => n.textContent).join("");
    const h2 = el.querySelector("h2"), lead = el.querySelector(".lead");
    if (tKey !== shownTitle) { shownTitle = tKey; h2.replaceChildren(...title); h2.classList.remove("m-in"); void h2.offsetWidth; h2.classList.add("m-in"); }
    if (sKey !== shownSub) { shownSub = sKey; lead.replaceChildren(...sub); lead.hidden = !sKey; lead.classList.remove("m-in"); void lead.offsetWidth; lead.classList.add("m-in"); }
    shell.style.setProperty("--m-phase", getComputedStyle(sec).getPropertyValue("--phase").trim() || "#6e6e73");
  }

  // ---------- the Long Context demo: pulling on at the bottom presses the continue button in view ----------
  // Ordinary scrolling never moves the demo on (it once did, and skipped Evidence Retrieval: the page's own scroll
  // brought the next button into view, and the next swipe pressed it). Only a pull of PULL_PX at the very bottom
  // of the page does, and never just after a tap; the button can always be tapped too.
  const LC_NEXT = [".v-down:not(:disabled):not(.v-wait)", ".v-genbtn"];
  const PULL_PX = 200;
  let cooldown = 0, pull = 0;
  function lcPull(px) {
    pull += px;
    if (pull < PULL_PX) return;
    pull = 0;
    lcAdvance();
  }
  function lcAdvance() {
    const m = main();
    if (!m || !phone() || !lc() || Date.now() < cooldown || Date.now() - tapAt < 1500 || document.body.classList.contains("m-article")) return; // not while the page moves after a tap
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
    if (!m) { unlock(); return; }
    if (phone() && !lc()) { guard(m); merge(); }
    if (locked && !locked.isConnected) unlock();
    ribbon();
    lcRibbon();
    lcFacts();
    lcHeroNote();
    if (exploring() && !document.querySelector(".lc-opt.on")) exitExplore();
  }
  new MutationObserver(sync).observe(document.getElementById("app") || document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  sync();
})();
