// Phones, the ReCCon demo: the demo told by scrolling. "Review article with AI" opens the whole demo for the
// article at once, as four pinned panels: what is on screen is worked out from the scroll position alone, so
// it is the same every time and scrolling back up winds it back. Nothing scrolls by itself. The pipeline and
// unlearning drawings are the desktop page's own (window.RCV), scrubbed rather than played.
(() => {
  const phone = () => matchMedia("(max-width: 760px)").matches;
  if (document.body.classList.contains("lc")) return;
  const { h, fmt } = Kit;
  const get = (p) => fetch(`data/ragtruth/${p}.json`).then((r) => { if (!r.ok) throw new Error(p); return r.json(); });
  const NAMES = { "llama-2-7b-chat": "Llama-2-7B-Chat", "llama-2-7b-chat-unlearn-sift": "Llama-2-7B-Chat, unlearned (SIFT)" };
  const rounded = (q) => (q || "").replace(/within (\d+) words/, (_, n) => `within ${Math.round(n / 10) * 10} words`);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const seg = (f, a, b) => clamp((f - a) / (b - a)); // how far f is through [a, b]
  const ease = (x) => 1 - (1 - x) ** 3;
  const COLOR = { generate: "#2f66d0", label: "#7447c9", train: "#b26b0a", again: "#12808e" };
  const PHASES = [["generate", "Generate"], ["label", "Verify with ReCCon"], ["train", "Unlearn"], ["again", "Generate Again"]];
  const SQUISH = 110; // pixels of scrolling over which one heading gives way to the next

  // "Review article with AI" on a phone opens the story instead of the desktop page.
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".floating");
    const id = new URLSearchParams(location.hash.slice(1)).get("a");
    if (!b || !phone() || !id) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    open(id).catch((err) => document.getElementById("app").append(h("p", { class: "false" }, `Could not load the demo (${err.message}).`)));
  }, true);

  async function open(id) {
    const [article, metas, flagged, pool] = await Promise.all([get(`articles/${id}`), get(`articles/${id}/answers`), get("flagged"), get("pool")]);
    const meta = (arm) => metas.find((m) => m.arm === arm);
    const [base, unl] = await Promise.all([get(`answers/${meta("base").answer_id}`), meta("unlearned") ? get(`answers/${meta("unlearned").answer_id}`) : null]);
    const checksOf = async (a) => (a ? (await Promise.all(a.sentences.filter((s) => s.statement_id).map((s) => get(`checks/reccon/${s.statement_id}`).catch(() => null)))).filter(Boolean) : []);
    const [bc, uc] = await Promise.all([checksOf(base), checksOf(unl)]);
    const pooled = pool.find((p) => p.article_id === id);
    const worst = bc.filter((c) => c.judge).sort((a, b) => a.scores.reccon - b.scores.reccon)[0] || bc[0];
    render({ article, base, unl, bc, uc, flagged, pool, picked: (pooled && pooled.statement_id) || (worst && worst.statement_id) });
  }

  // ---------- pieces ----------

  // Text as words, each its own span, so a share of them can be shown without the text moving.
  function words(text, sentences) {
    const out = [], spans = [];
    let at = 0;
    const put = (chunk, into) => { for (const w of chunk.split(/(\s+)/)) if (w) into.append(/^\s+$/.test(w) ? w : h("span", { class: "st-w" }, w)); };
    for (const s of sentences || []) {
      const i = text.indexOf(s.text, at);
      if (i < 0) continue;
      if (i > at) { const g = h("span"); put(text.slice(at, i), g); out.push(g); }
      const sp = h("span", { class: "st-s", "data-id": s.statement_id || "" });
      put(s.text, sp);
      out.push(sp); spans.push(sp);
      at = i + s.text.length;
    }
    if (at < text.length) { const g = h("span"); put(text.slice(at), g); out.push(g); }
    const p = h("p", { class: "v-text st-words" }, out);
    return { p, spans, all: [...p.querySelectorAll(".st-w")] };
  }
  const reveal = (all, f) => { const n = Math.round(f * all.length); all.forEach((w, k) => w.classList.toggle("st-off", k >= n)); };
  // A drawing's CSS animations, held still and set to a share of their length.
  function scrubber(el) {
    let anims = null, total = 0;
    return (f) => {
      if (!anims) {
        anims = el.getAnimations({ subtree: true }).filter((a) => Number.isFinite(a.effect.getComputedTiming().endTime));
        anims.forEach((a) => a.pause());
        total = Math.max(1, ...anims.map((a) => a.effect.getComputedTiming().endTime));
      }
      for (const a of anims) a.currentTime = Math.min(a.effect.getComputedTiming().endTime, f * total);
    };
  }
  const mean = (cs) => (cs.length ? cs.reduce((t, c) => t + c.scores.reccon, 0) / cs.length : null);
  function badge(score) {
    const s = score >= 0.5 ? "true" : "false";
    return h("span", { class: `st-badge ${s}` }, h("b", {}, fmt(score)), h("span", {}, s === "true" ? "True" : "False"));
  }
  function sheet(title, ...body) {
    const close = () => { el.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const el = h("div", { class: "st-sheet" }, h("div", { class: "st-sheet-head" }, h("b", {}, title), h("button", { onclick: close }, "Close")), h("div", { class: "st-sheet-body" }, ...body));
    document.addEventListener("keydown", onKey);
    document.body.append(el);
    return el;
  }

  // ---------- the story ----------

  function render(D) {
    const { article, base, unl, bc, uc, flagged } = D;
    let picked = D.picked;
    const checkOf = (id) => bc.find((c) => c.statement_id === id) || null;
    const app = document.getElementById("app");
    document.body.dataset.phase = "generate";

    // top: Home and the name, the timeline, the article strip, the current-section ribbon
    const rail = h("nav", { class: "st-rail" });
    const strip = h("button", { class: "st-strip", onclick: () => sheet("The article", h("article", { class: "paper" }, h("h1", {}, article.title), Kit.paragraphs(article.text).map((p) => h("p", {}, p)))) },
      h("span", {}, article.title), h("span", { class: "st-chev", "aria-hidden": "true" }));
    strip.querySelector(".st-chev").innerHTML = '<svg viewBox="0 0 24 24"><path d="m7 6 5 5 5-5"/><path d="m7 13 5 5 5-5"/></svg>'; // Lucide "chevrons-down" (ISC licence)
    const layer = () => h("div", { class: "st-layer v-head" }, h("h2"), h("p", { class: "lead" }));
    const A = layer(), B = layer();
    const ribbon = h("div", { class: "st-ribbon" }, A, B);
    const scroll = h("div", { class: "st-scroll" });
    const track = h("div", { class: "st-track" });
    scroll.append(track);
    app.replaceChildren(h("div", { class: "st" },
      h("header", { class: "bar" }, h("a", { class: "kit-back", href: "../" }, "← Home"), h("span", { class: "title" }, "ReCCon Demo")),
      rail, strip, ribbon, scroll));

    const panel = (len) => { const inner = h("div", { class: "st-inner" }), pin = h("div", { class: "st-pin" }, inner), el = h("section", { class: "st-panel" }, pin); el.dataset.len = len; track.append(el); return { el, pin, inner }; };

    // 1. the prompt, the base model's answer written out, then the answer splitting into its checked sentences
    const P1 = panel(3.4);
    const prompt = h("div", { class: "askbox ask-one st-ask" },
      h("span", { class: "ask-body" }, h("span", { class: "ask-prompt" }, rounded(base.question)),
        h("span", { class: "ask-doc" }, article.text.split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 4).join("\n"))),
      h("span", { class: "ask-go", "aria-hidden": "true" }));
    prompt.querySelector(".ask-go").innerHTML = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'; // Lucide "search" (ISC licence)
    const me = h("div", { class: "v-bubble me st-me" }, rounded(base.question));
    const ans = words(base.text, base.sentences);
    const bubble = h("div", { class: "v-bubble model st-model" }, h("div", { class: "v-lab" }, NAMES[base.model] || base.model), ans.p);
    const rowsBox = h("div", { class: "st-rows" });
    const stage = h("div", { class: "st-stage" }, bubble, rowsBox);
    P1.inner.append(prompt, me, stage);
    let rows = null, deltas = [];
    function drawRows() {
      const el = Home.sentences({ check: checkOf(picked), answer: base, r: { s: picked }, checks: async () => bc }, bc,
        { says: null, minis: false, current: picked, onPick: choose, flagged: new Set(D.pool.map((p) => p.statement_id)), tint: true, badge: () => true });
      rowsBox.replaceChildren(el);
      rows = [...el.querySelectorAll(".home-line")];
      deltas = [];
      requestAnimationFrame(measure);
    }
    // where each sentence sits in the answer, from where it sits in its row: the split slides it across
    function measure() {
      if (!rows) return;
      const keep = rows.map((r) => r.querySelector(".home-line-text").style.transform);
      rows.forEach((r) => { r.querySelector(".home-line-text").style.transform = ""; });
      deltas = rows.map((r) => {
        const sp = ans.spans.find((s) => s.dataset.id && s.dataset.id === r.dataset.id);
        if (!sp) return [0, 0];
        const a = sp.getBoundingClientRect(), b = r.querySelector(".home-line-text").getBoundingClientRect();
        return [a.left - b.left, a.top - b.top];
      });
      rows.forEach((r, k) => { r.querySelector(".home-line-text").style.transform = keep[k]; });
      update();
    }

    // 2. the picked sentence's pipeline, and the full reasoning behind a button
    const P2 = panel(1.5);
    const chosen = h("div", { class: "st-chosen" });
    const cruxBox = h("div", { class: "st-crux" });
    const more = h("button", { class: "v-details-btn st-more", onclick: () => full() }, h("span", {}, "See ReCCon's full reasoning"));
    P2.inner.append(chosen, cruxBox, more);
    let scrubCrux = () => {};
    function drawCrux() {
      const c = checkOf(picked);
      chosen.replaceChildren(h("p", {}, c ? c.scores.original || c.scores.statement : ""), c ? badge(c.scores.reccon) : "");
      const el = c ? window.RCV.crux(c, false) : h("p", { class: "muted" }, "No ReCCon check for this sentence.");
      cruxBox.replaceChildren(el);
      scrubCrux = c ? scrubber(el) : () => {};
      requestAnimationFrame(update);
    }
    function full() {
      const c = checkOf(picked);
      if (!c) return;
      const mapEl = h("div", { class: "home still v-map" }, Home.map(c));
      let st = null;
      try { st = Stacks.build(c, { nav: "plain", find: Home.find }); Home.onBox = (id) => st && st.goTo(id); } catch { st = null; }
      sheet("ReCCon's full reasoning", h("p", { class: "st-sheet-s" }, c.scores.original || c.scores.statement), mapEl, st ? st.el : null);
      requestAnimationFrame(() => Home.count(mapEl, true));
    }
    function choose(id) {
      if (!id || id === picked) return;
      picked = id;
      for (const r of rows || []) r.classList.toggle("on", r.dataset.id === id);
      drawCrux();
    }

    // 3. unlearning: the desktop page's picture, then its three steps
    const P3 = panel(1.4);
    const ulMap = window.RCV.unlearnMap(NAMES[base.model] || base.model, () => {}, false);
    const span = (base.ragtruth_spans || []).slice().sort((x, y) => (y.label_type === "Evident Conflict") - (x.label_type === "Evident Conflict"))[0];
    let example = null;
    if (span) {
      const t = base.text, from = Math.max(0, t.lastIndexOf(". ", span.start) + 2 * (t.lastIndexOf(". ", span.start) >= 0)), to = Math.max(span.end, (t.indexOf(". ", span.end) + 1) || t.length);
      example = h("p", { class: "st-ex" }, t.slice(from, span.start), h("s", { class: "false" }, t.slice(span.start, span.end)), t.slice(span.end, to));
    }
    const steps = [
      h("div", { class: "st-step" }, h("b", {}, h("span", { class: "ul-rc" }, "ReCCon"), " flags false sentences"),
        h("p", {}, `${flagged.flagged.length} of the ${flagged.n_checked} sentences in these ${flagged.n_answers} base summaries are flagged.`)),
      h("div", { class: "st-step" }, h("b", {}, `${NAMES[base.model] || base.model} is retrained`),
        h("p", {}, "The unlearning team retrained the model on RAGTruth answers whose false spans are marked, so that those spans become less likely."),
        example ? h("div", { class: "v-ulex" }, h("div", { class: "v-ulex-k" }, `A false span RAGTruth marked in this answer (${span.label_type})`), example) : null),
      h("div", { class: "st-step" }, h("b", {}, h("span", { class: "v-hunl" }, "Unlearned model"), " is produced"), h("p", { class: "st-tag" }, "bfdxy/Unlearn_hallucination_sift")),
    ];
    P3.inner.append(h("div", { class: "v-ua st-ua" }, ulMap), ...steps);
    const scrubUl = scrubber(ulMap);

    // 4. the unlearned model's answer to the same prompt, ReCCon's verdicts on it, and the two answers' scores
    const P4 = panel(1.8);
    const me2 = h("div", { class: "v-bubble me" }, rounded(base.question));
    const ans2 = unl ? words(unl.text, unl.sentences) : null;
    const bubble2 = unl ? h("div", { class: "v-bubble model st-model unl" }, h("div", { class: "v-lab" }, NAMES[unl.model] || unl.model), ans2.p) : h("p", { class: "muted" }, "The unlearned model gave no answer to this prompt.");
    const m0 = mean(bc), m1 = mean(uc);
    const dotB = h("i", { class: "b" }), dotU = h("i", { class: "u" });
    const line = h("div", { class: "st-line" }, h("h3", {}, "ReCCon's scores, before and after"),
      h("div", { class: "st-line-row" }, h("span", { class: "false" }, "False"), h("div", { class: "st-track-l" }, dotB, dotU), h("span", { class: "true" }, "True")),
      h("p", { class: "st-line-key" }, h("span", { class: "b" }, `Base ${m0 === null ? "–" : fmt(m0)}`), " → ", h("span", { class: "u" }, `Unlearned ${m1 === null ? "–" : fmt(m1)}`)));
    const back = h("button", { class: "v-backlib", onclick: () => { location.hash = ""; location.reload(); } }, "← Back to all articles");
    P4.inner.append(me2, bubble2, line, back);
    const ucOf = (id) => uc.find((c) => c.statement_id === id);

    // ---------- headings: each takes over from the one before over the last stretch of scrolling ----------
    const T = (...k) => k;
    const HEADS = [
      { at: (P) => 0, phase: "generate", title: T("Reasoning Chain Consistency Demo"), sub: T("Judge models deliberate with reasoning chains to verify the accuracy of statements.") },
      { at: (P) => P[0].top + 0.05 * P[0].len, phase: "generate", title: T(h("span", { class: "v-hgen" }, "Generate"), " text for review"), sub: T() },
      { at: (P) => P[0].top + 0.13 * P[0].len, phase: "generate", title: T("The ", h("span", { class: "v-hgen" }, "Base"), " Model's answer"), sub: T() },
      { at: (P) => P[0].top + 0.47 * P[0].len, phase: "generate", title: T("The ", h("span", { class: "v-hgen" }, "Base"), " Model's answer"), sub: T(`But how correct was the model's summary…?`) },
      { at: (P) => P[0].top + 0.57 * P[0].len, phase: "label", title: T("Reasoning Chain Consistency (", h("span", { class: "ul-rc" }, "ReCCon"), ") verification"), sub: T("Three language model judges reason about each statement's truthfulness.") },
      { at: (P) => P[2].top, phase: "train", title: T(h("span", { class: "v-hunl" }, "Unlearn"), " wrong information"), sub: T("Sentences marked as ", h("span", { class: "false" }, "Unsupported"), " become the labels to “unlearn” false statements from the model by retraining.") },
      { at: (P) => P[3].top, phase: "again", title: T(h("span", { class: "v-hagain" }, "Generate"), " new text for review"), sub: T("The same article and prompt, given to the unlearned model, and checked by ReCCon again.") },
    ];
    const fill = (L, head) => {
      L.querySelector("h2").replaceChildren(...head.title.map((x) => (x instanceof Node ? x.cloneNode(true) : x)));
      const lead = L.querySelector(".lead");
      lead.replaceChildren(...head.sub.map((x) => (x instanceof Node ? x.cloneNode(true) : x)));
      lead.hidden = !head.sub.length;
    };
    let shownA = -1, shownB = -1;
    function headings(y, P) {
      const at = HEADS.map((x) => x.at(P));
      let i = 0;
      while (i + 1 < at.length && at[i + 1] <= y + SQUISH) i++;
      // i is the heading being reached; t how far it has taken over from the one before
      const t = i > 0 ? clamp((y + SQUISH - at[i]) / SQUISH) : 1;
      const prev = i > 0 && t < 1 ? i - 1 : i;
      if (shownA !== prev) { fill(A, HEADS[prev]); shownA = prev; }
      if (shownB !== i) { fill(B, HEADS[i]); shownB = i; }
      const k = prev === i ? 1 : ease(t);
      A.style.transform = prev === i ? "" : `translateY(${-k * 60}%) scaleY(${1 - k})`;
      A.style.opacity = prev === i ? "1" : String(1 - k);
      B.style.display = prev === i ? "none" : "";
      B.style.transform = `translateY(${(1 - k) * 45}%)`;
      B.style.opacity = String(k);
      const phase = HEADS[k > 0.5 ? i : prev].phase;
      app.querySelector(".st").style.setProperty("--st", COLOR[phase]);
      document.body.dataset.phase = phase;
      railOn(phase);
    }
    function railOn(phase) {
      if (rail.dataset.on === phase) return;
      rail.dataset.on = phase;
      const reached = PHASES.findIndex(([id]) => id === phase);
      rail.replaceChildren(...PHASES.map(([id, name], k) => h("button", { class: `st-ph ${k <= reached ? "done" : ""} ${id === phase ? "on" : ""}`, style: `--c:${COLOR[id]}`,
        onclick: () => { const y = HEADS.find((x) => x.phase === id).at(layout()); scroll.scrollTo({ top: y, behavior: "smooth" }); } }, h("span", {}, name), h("i"))));
    }

    // ---------- the scroll position decides everything ----------
    let L = null;
    function layout() {
      const V = scroll.clientHeight;
      if (!L || L.V !== V) {
        for (const p of [P1, P2, P3, P4]) { p.pin.style.height = `${V}px`; p.el.style.height = `${V + Number(p.el.dataset.len) * V}px`; }
        L = { V, list: [P1, P2, P3, P4].map((p) => ({ top: p.el.offsetTop, len: Number(p.el.dataset.len) * V })) };
      }
      return L.list;
    }
    const local = (P, k, y) => clamp((y - P[k].top) / P[k].len);
    // content taller than the screen rises through it as its panel plays
    const rise = (p, f) => { const over = p.inner.scrollHeight - L.V + 16; p.inner.style.transform = over > 0 ? `translateY(${-over * f}px)` : ""; };
    function update() {
      const P = layout(), y = scroll.scrollTop;
      headings(y, P);
      // 1
      const f1 = local(P, 0, y);
      const gone = ease(seg(f1, 0.1, 0.16));
      prompt.style.opacity = String(1 - gone);
      prompt.style.maxHeight = `${(1 - gone) * 14}rem`;
      prompt.style.marginBottom = `${(1 - gone) * 0.8}rem`;
      const shown = seg(f1, 0.12, 0.18);
      me.style.opacity = bubble.style.opacity = String(shown);
      reveal(ans.all, seg(f1, 0.18, 0.45));
      const split = ease(seg(f1, 0.57, 0.68));
      const meGone = ease(seg(f1, 0.55, 0.6));
      me.style.opacity = String(shown * (1 - meGone));
      me.style.maxHeight = `${(1 - meGone) * 8}rem`;
      me.style.marginBottom = `${(1 - meGone) * 0.7}rem`;
      bubble.style.visibility = split >= 1 ? "hidden" : "";
      bubble.style.opacity = String(shown * (split > 0 ? 1 - clamp(split * 4) : 1));
      rowsBox.style.visibility = split > 0 ? "visible" : "hidden";
      if (rows) {
        const badges = seg(f1, 0.68, 0.92), n = rows.length;
        rows.forEach((r, k) => {
          const d = deltas[k] || [0, 0], text = r.querySelector(".home-line-text");
          text.style.transform = split < 1 ? `translate(${d[0] * (1 - split)}px, ${d[1] * (1 - split)}px)` : "";
          const on = badges > (k + 0.5) / n;
          r.querySelector(".home-badge")?.classList.toggle("in", on);
          r.classList.toggle("st-plain", !on);
          r.classList.toggle("st-glow", r.dataset.id === picked && f1 > 0.93);
        });
      }
      rise(P1, seg(f1, 0.7, 0.95));
      // 2
      const f2 = local(P, 1, y);
      scrubCrux(seg(f2, 0.05, 0.85));
      more.style.opacity = String(seg(f2, 0.85, 0.95));
      more.style.pointerEvents = f2 > 0.85 ? "" : "none";
      rise(P2, seg(f2, 0, 1));
      // 3
      const f3 = local(P, 2, y);
      // the picture starts drawing as its panel comes up, so the panel never arrives empty
      scrubUl(clamp((y - (P[2].top - 0.7 * L.V)) / (0.7 * L.V + 0.55 * P[2].len)));
      steps.forEach((s, k) => { const v = seg(f3, 0.6 + k * 0.12, 0.7 + k * 0.12); s.style.opacity = String(v); s.style.transform = `translateY(${(1 - v) * 12}px)`; });
      rise(P3, seg(f3, 0.55, 1));
      // 4
      const f4 = local(P, 3, y);
      if (ans2) {
        reveal(ans2.all, seg(f4, 0.05, 0.45));
        const tints = seg(f4, 0.45, 0.72);
        ans2.spans.forEach((sp, k, all) => {
          const c = ucOf(sp.dataset.id), on = c && tints > (k + 0.5) / all.length;
          sp.classList.toggle("st-t-true", !!on && c.scores.reccon >= 0.5);
          sp.classList.toggle("st-t-false", !!on && c.scores.reccon < 0.5);
        });
      }
      const lv = ease(seg(f4, 0.72, 0.92));
      line.style.opacity = String(seg(f4, 0.7, 0.76));
      if (m0 !== null) dotB.style.left = `${m0 * 100}%`;
      if (m0 !== null && m1 !== null) dotU.style.left = `${(m0 + (m1 - m0) * lv) * 100}%`;
      dotU.style.opacity = String(lv > 0 ? 1 : 0);
      back.style.opacity = String(seg(f4, 0.9, 1));
      rise(P4, seg(f4, 0.2, 0.95));
    }
    let queued = false;
    scroll.addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } }, { passive: true });
    addEventListener("resize", () => { L = null; measure(); update(); });

    drawRows();
    drawCrux();
    layout();
    update();
    if (document.fonts) document.fonts.ready.then(() => { L = null; measure(); });
  }
})();
