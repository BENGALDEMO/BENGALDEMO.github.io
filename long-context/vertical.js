// Option 11, the long-context demo, built on option 9. A question about a long LongBench document; Paragraph
// Selection compares three ways of showing the model the document (all of it, BM25's paragraphs, attention
// retrieval's 32), marked in the document on the right; the model answers with each; ReCCon checks all three,
// and a sentence of the BM25 or attention answer opens its full check, as in option 9.
(() => {
  const { h, get, fmt, side, modelName, fmtDate, placeholder, paragraphs, about } = Kit;
  const DATASET = "longbench";
  const api = (path) => get(`/api/datasets/${DATASET}${path}`);
  const LIMITS = ["full", "bm25", "attn"]; // the three ways of showing the model the document
  const RETRIEVAL = { full: "Full context", bm25: "BM25 Keywords", attn: "Attention retrieval" };
  const ABOUT = { full: "Use the full document", bm25: "Use paragraphs that overlap most with the question", attn: "Use the paragraphs the model focuses on" };
  const SPLIT = 54; // the share of the window the document takes; the method buttons snap back to it
  const RAIL_KEY = "reccon_lc_rail", SPLIT_KEY = "reccon_lc_split"; // this page's own, so the rail starts folded here
  const num = (n) => Number(n).toLocaleString("en-US"); // token counts (fmt is for scores)

  const SECTIONS = [
    { id: "article", name: "Document", phase: "context", rail: false },
    { id: "question", name: "Question", phase: "context" },
    { id: "chunks", name: "Retrieval", phase: "context" },
    { id: "facts", name: "Facts", phase: "facts" },
    { id: "answer", name: "Answers", phase: "generate" },
    { id: "home", name: "Overview", phase: "label", rail: false },
  ];
  const AT = Object.fromEntries(SECTIONS.map((s, i) => [s.id, i]));
  const PHASES = [["context", "Evidence Retrieval"], ["facts", "Retrieval Verification"], ["generate", "Answer Question"]];
  const OVERALL = { attn: 97, bm25: 89, full: 82 }; // key facts whose passage each method provided, averaged over the 129 questions (longbench_qa README, paragraph retrieval: 97.2, 88.7, 81.6)

  const S = { streamed: new Set(), investigated: new Set(), after: null, articles: [], article: null, answers: [], questions: [], baseModel: "", q: null, n: null, prompt: null, pending: null, answer: null, checks: [], s: null, upto: 0 };
  const NODES = {}; // the sections on the page, by id
  const main = () => document.querySelector(".v-main");
  const check = () => S.checks.find((c) => c.statement_id === S.s) || null;

  function storage(key, value) {
    try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch { return null; }
  }

  // ---------- moving down the page ----------

  // Adds the sections after the last one on the page, up to `id`, and scrolls to it (or to `focus`). The
  // sections above stay as they are; only the last section on the page carries the button down to the next.
  async function reveal(id, focus = null) {
    let target = AT[id];
    if (target <= S.upto) return focus === false ? null : scrollTo(focus || id);
    if (target > AT.home && !check()) target = AT.home; // no ReCCon results: the overview says so and stops
    if (target <= S.upto) return focus === false ? null : scrollTo(focus || SECTIONS[target].id);
    const from = S.upto + 1;
    S.upto = target;
    for (const el of main().querySelectorAll(".v-sec > .v-down")) el.remove();
    const added = [];
    for (const sec of SECTIONS.slice(from, target + 1)) { const el = await sectionEl(sec); added.push(el); main().insertBefore(el, main().querySelector(".v-tail")); }
    rail();
    // "end": the new section waits unseen while the page scrolls to it, then fades in slowly.
    if (focus === "end") {
      for (const el of added) el.classList.add("v-await");
      requestAnimationFrame(() => scrollToEnd(SECTIONS[target].id, () => { for (const el of added) { el.classList.remove("v-await"); el.classList.add("v-slowin"); } }));
    }
    else if (focus !== false) requestAnimationFrame(() => scrollTo(focus || SECTIONS[target].id));
  }
  // Removes every section after index k.
  function truncate(k) {
    for (const sec of SECTIONS.slice(k + 1)) if (NODES[sec.id]) { NODES[sec.id].remove(); delete NODES[sec.id]; }
    S.upto = Math.min(S.upto, k);
    rail();
  }
  // Redraws the sections from `id` down in place, holding the scroll position (a sentence switch).
  async function refresh(id) {
    const top = main().scrollTop;
    for (const sec of SECTIONS.slice(AT[id], S.upto + 1)) {
      const old = NODES[sec.id];
      if (old) old.replaceWith(await sectionEl(sec, true));
    }
    main().scrollTop = top;
    spy();
  }
  function scrollTo(id) {
    const el = NODES[id], m = main();
    if (el) m.scrollTo({ top: el.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop - 8, behavior: "smooth" });
  }
  // Scrolls just far enough that the end of a section (its button on) meets the bottom of the view, so what is
  // above it stays in sight when there is room; a section taller than the view stops with its heading at the top.
  // `done` runs once the scroll has settled (at once when there is nothing to scroll).
  function scrollToEnd(id, done = () => {}) {
    const el = NODES[id], m = main();
    if (!el) return done();
    const top = el.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop;
    const want = Math.max(m.scrollTop, Math.min(top - 8, top + el.offsetHeight - m.clientHeight + 16));
    if (Math.abs(want - m.scrollTop) < 2) return done();
    let fired = false;
    const once = () => { if (!fired) { fired = true; done(); } };
    m.addEventListener("scrollend", once, { once: true });
    setTimeout(once, 1200); // browsers without scrollend
    m.scrollTo({ top: want, behavior: "smooth" });
  }
  async function sectionEl(sec, still = false) {
    const el = h("section", { class: `v-sec ${still ? "still" : ""}`, id: `sec-${sec.id}`, "data-phase": sec.phase }, await BUILD[sec.id](sec));
    NODES[sec.id] = el;
    return el;
  }
  // Option 0's overview calls Kit.go: a stage opens that section here, a sentence switches the check.
  Kit.go = (patch) => {
    if (patch.s) { S.s = patch.s; S.investigated.add(patch.s); return refresh("home"); }
    if (patch.step && AT[patch.step] !== undefined) return reveal(patch.step);
  };

  // ---------- the sections ----------

  // The small rewind button at the top of each animated section: it plays that section's animation again.
  const REPLAY = {
    facts: () => { S.factOn = null; },
    answer: () => { S.streamed.delete(`attn:${S.q}`); },
  };
  // The small fast-forward button beside it: the section jumps to the end of its animation.
  const FORWARD = {
    facts: () => { NODES.facts?.classList.add("still"); reveal("answer", false); return "done"; },
    answer: () => { S.streamed.add(`attn:${S.q}`); },
  };
  function forward(sec) {
    const b = h("button", { class: "v-rewind v-forward", title: "Skip to the end", "aria-label": "Skip to the end of this section's animation", onclick: async () => {
      if (FORWARD[sec.id]() === "done") return;
      const old = NODES[sec.id];
      if (old) old.replaceWith(await sectionEl(sec, true));
    } });
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="13 19 22 12 13 5 13 19"/><polygon points="2 19 11 12 2 5 2 19"/></svg>'; // Lucide "fast-forward" (ISC licence)
    return b;
  }
  function rewind(sec) {
    const b = h("button", { class: "v-rewind", title: "Replay this section", "aria-label": "Replay this section", onclick: async () => {
      if (REPLAY[sec.id]() === "done") return;
      const old = NODES[sec.id];
      if (old) old.replaceWith(await sectionEl(sec));
      scrollTo(sec.id);
    } });
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>'; // Lucide "rotate-ccw" (ISC licence)
    return b;
  }

  function head(sec, title, lead) {
    return h("div", { class: "v-head" },
      REPLAY[sec.id] ? (FORWARD[sec.id] ? h("div", { class: "v-anim" }, rewind(sec), forward(sec)) : rewind(sec)) : null,
      h("h2", {}, title),
      lead ? h("p", { class: "lead" }, lead) : null);
  }
  // The wide button down to the next section, at the bottom of the last section on the page.
  function down(text, onclick, { disabled = false } = {}) {
    return h("button", { class: "v-down", disabled, onclick }, h("span", {}, text), h("span", { class: "glyph", "aria-hidden": "true" }, "↓"));
  }
  function next(sec, text, cls = "") {
    const k = AT[sec.id];
    if (k !== S.upto || !SECTIONS[k + 1]) return null;
    const b = down(text, () => reveal(SECTIONS[k + 1].id));
    if (cls) b.classList.add(cls);
    return b;
  }

  const BUILD = {
    article: () => [
      h("h1", { class: "v-title" }, "Long Context Demo"),
      h("p", { class: "v-tagline" }, "Language models struggle at finding evidence when provided too much context."), hero(),
      // The page opens on the document alone; a rhetorical question and its button bring in the question.
      S.upto === AT.article ? [h("p", { class: "v-tease" }, "Can we improve a model's performance by choosing which parts of the document it sees…?"),
        slate(down(docQuestions().length === 1 ? "Continue to Question" : "Continue to Questions", () => reveal("question")))] : null],

    question: (sec) => [head(sec, docQuestions().length === 1 ? "Question:" : "Select a question about the text:", "A complex question is used to test if the model can collect the best information to answer it."), ask()],

    // The three methods as buttons on the left; picking one marks its paragraphs in the document and the minimap
    // on the right at once, so they can be compared by clicking back and forth.
    chunks: (sec) => {
      const body = h("div", { class: "lc-sel" });
      S.drawChunks = () => { body.replaceChildren(...retrievalView()); mark(); };
      S.drawChunks();
      requestAnimationFrame(() => jumpTo(Math.min(...S.pending.retrieval.selected), false)); // the document shows where the kept paragraphs begin
      return [head(sec, [h("span", { class: "v-hctx" }, "Evidence"), " Retrieval"], "Explore how each method determines which paragraphs the model is provided."), body,
        S.upto === AT.chunks ? [h("p", { class: "v-tease" }, "Each method provides the model different text.", h("br"), "Which provided the best text to answer the question…?"),
          green(down("Compare how each method did", () => reveal("facts")))] : null];
    },

    // Whether each key fact's passage was among what each method provided: the labelled check of which
    // retrieval worked best, before any answer is read. Clicking a mark shows that method's paragraphs and the
    // fact's passage in the document.
    facts: (sec) => [head(sec, [h("span", { class: "v-hfacts" }, "Retrieval"), " Verification"],
      "Check which methods found the Key Facts required to answer the question"),
      factsTable(), overall(), S.upto === AT.facts ? answerLater() : null],

    // The attention retrieval answer alone, in a box that stays open (it can be folded). It starts empty, as the
    // unlearning demo's: a click writes the answer in word by word. The way back to the documents ends the page.
    answer: (sec) => {
      const n = S.arms.attn ? "attn" : LIMITS.find((k) => S.arms[k]), a = S.arms[n], text = (a.text || "").trim(), key = `attn:${S.q}`;
      const none = () => h("p", { class: "lc-none" }, "No answer: the model ran out of space while reasoning and never wrote one.");
      let body;
      if (S.streamed.has(key)) body = text ? h("p", { class: "v-text" }, text) : none();
      else {
        const top = h("div", { class: "v-genpart" });
        body = h("div", { class: "v-genwrap" }, top);
        top.append(h("button", { class: "v-genbtn", onclick: () => {
          S.streamed.add(key);
          body.classList.add("done");
          if (!text) return top.replaceChildren(none());
          const p = h("p", { class: "v-text" }, text);
          top.replaceChildren(p);
          stream(p, null, WRITE_S * 1000);
        } }, `Click to generate the ${RETRIEVAL[n]} model's response`));
      }
      const box = fold(n, body);
      box.classList.add("open");
      return [head(sec, [h("span", { class: "v-hgen" }, "Generate"), " model answer with evidence"], "View how the model responded, given the selected evidence."),
        h("div", { class: "lc-modelrow" }, h("span", {}, "Answer written by"), h("span", { class: "v-lab lc-model" }, modelName(a.model))),
        h("div", { class: "v-outs" }, box),
        h("button", { class: "v-backlib", onclick: libraryPage }, "← Back to all documents")];
    },

    // The check of the clicked sentence, as the unlearning demo now has it: the sentence, ReCCon's crux as a
    // small pipeline map, and the full reasoning (the pipeline map and the chains) folded under it.
    home: (sec) => {
      const lead = "Three language model judges reason about each statement's truthfulness.";
      if (!check()) return [head(sec, rcTitle(), lead), placeholder("No ReCCon results for this sentence.", "ReCCon checked only the sentences of the first sample of each answer.")];
      const c = check();
      const body = h("div", { class: "home still" },
        h("div", { class: "lc-picked" }, h("span", { class: `lc-mname m-${S.invArm}` }, RETRIEVAL[S.invArm]), h("p", {}, `“${c.scores.original || (S.answer.sentences.find((x) => x.statement_id === S.s) || {}).text || ""}”`)),
        h("button", { class: "about-link", onclick: aboutReccon }, h("span", { class: "about-icon" }, "!"), "About ReCCon"),
        crux(c, true), details());
      return [head(sec, rcTitle(), lead), body];
    },

  };

  // ReCCon's crux for one sentence, as a small pipeline map read left to right (copied from 09-vertical), with the full map's headings
  // above and short captions below: the three chains and their scores, the credibility the judge gave each
  // (the most credible are outlined and their scores grow, the doubtful fade, the pipes to the verdict widen with weight),
  // and the weighted score. With no second pass every chain counts the same and the score is the plain average.
  const CRUX_END = 5;
  function crux(c, still = false) {
    const NS = "http://www.w3.org/2000/svg";
    const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v); for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k))); return e; };
    const judge = c.judge && c.judge.chains;
    const rows = Kit.chainOrder(c).map((k) => ({ name: c.chain_labels[k] || k, p: c.chains.chains[k].p_true, w: judge ? judge[k].t : 1 }));
    const mean = rows.reduce((t, r) => t + r.p, 0) / rows.length, final = c.scores.reccon, top = Math.max(...rows.map((r) => r.w));
    const role = (r) => (!judge ? "" : r.w >= top - 0.05 ? "lead" : r.w < top * 0.5 ? "dim" : "");
    const at = (d, extra = "") => `--d:${d}s;${extra}`;
    const Y = [62, 122, 182], MID = 122, IN = [MID - 22, MID, MID + 22]; // each pipe meets the verdict at its own height
    const pipe = (d, delay, extra = "") => sv("path", { d, class: "cx-pipe cx-draw", style: at(delay, extra) });
    const bracket = (x0, x1, label, d) => sv("g", { class: "cx-in", style: at(d) }, sv("text", { x: (x0 + x1) / 2, y: 14, class: "cx-head" }, label), sv("path", { d: `M${x0},30 v-6 H${x1} v6 M${(x0 + x1) / 2},24 v-3`, class: "cx-brk" }));
    const caption = (text, d) => h("p", { class: "cx-cap cx-in", style: at(d) }, text);
    return h("div", { class: `v-crux ${still ? "still" : ""}` }, sv("svg", { viewBox: "0 0 760 214", class: "cx-map", role: "img", "aria-label": "Three chains, their credibility, and the weighted score" },
      sv("text", { x: 60, y: 14, class: "cx-head cx-in", style: at(0) }, "Provide a statement"),
      bracket(168, 292, "Initial Score", 0.6), bracket(330, 530, "Verify and Reweigh", 1.6), sv("text", { x: 682, y: 14, class: "cx-head cx-in", style: at(3.8) }, "Final Score"),
      sv("rect", { x: 8, y: MID - 22, width: 104, height: 44, rx: 9, class: "cx-box start cx-in", style: at(0) }), sv("text", { x: 60, y: MID + 5, class: "cx-t cx-in", style: at(0) }, "Sentence"),
      rows.map((r, k) => [
        pipe(`M112,${MID} C140,${MID} 140,${Y[k]} 168,${Y[k]}`, 0.3),
        sv("g", { class: `cx-chain ${role(r)}`, style: at(2.9) },
          sv("rect", { x: 168, y: Y[k] - 21, width: 124, height: 42, rx: 9, class: "cx-box cx-in", style: at(0.6 + k * 0.15) }),
          sv("text", { x: 182, y: Y[k] + 5, class: "cx-tl cx-in", style: at(0.6 + k * 0.15) }, `Chain ${r.name}`),
          sv("text", { x: 280, y: Y[k] + 6, class: `cx-tr ${side(r.p)} cx-in`, style: at(0.6 + k * 0.15) }, fmt(r.p))),
        pipe(`M292,${Y[k]} L340,${Y[k]}`, 1.3),
        sv("rect", { x: 340, y: Y[k] - 9, width: 150, height: 18, rx: 9, class: "cx-trk cx-in", style: at(1.6) }),
        sv("rect", { x: 340, y: Y[k] - 9, width: 150 * r.w, height: 18, rx: 9, class: `cx-wbar ${role(r)} cx-growx`, style: at(1.8 + k * 0.15) }),
        sv("text", { x: 500, y: Y[k] + 5, class: "cx-tl small cx-in", style: at(2.3) }, fmt(r.w)),
        pipe(`M535,${Y[k]} C575,${Y[k]} 572,${IN[k]} 612,${IN[k]}`, 3.3, `stroke-width:${judge ? 1.5 + (r.w / top) * 6 : 3}`)]),
      sv("rect", { x: 612, y: MID - 38, width: 140, height: 76, rx: 12, class: `cx-box final f-${side(final)} cx-in`, style: at(3.8) }),
      sv("text", { x: 682, y: MID + 3, class: `cx-big ${side(final)} cx-in`, style: at(3.9) }, fmt(final)),
      sv("text", { x: 682, y: MID + 24, class: `cx-tc ${side(final)} cx-in`, style: at(3.9) }, final >= 0.5 ? "True" : "False"),
      judge ? sv("text", { x: 682, y: MID + 58, class: "cx-tc small muted cx-in", style: at(4.4) }, `Initial Average ${fmt(mean)}`) : null),
      // captions in the columns of the map above them, as the full map has
      h("div", { class: "cx-caps" }, h("span"), caption("Three independent chains reason", 0.6), h("span"),
        caption("The chains reason and reweigh initial scores", 1.6), h("span"), caption("A weighted mean is produced", 3.8)));
  }

  // Everything else about the sentence, folded shut under the small map: the full pipeline map (drawn at once,
  // not played) and the score cards. Once opened it stays open from sentence to sentence, with the same card.
  // Its toggle sits in a bar under it that stays in view while reading. (Copied from 09-vertical.)
  function details() {
    const box = h("div", { class: "v-details" });
    const btn = h("button", { class: "v-details-btn", "aria-expanded": "false" }, h("span", {}, "See ReCCon's full reasoning"), h("span", { class: "v-details-chev", "aria-hidden": "true" }));
    btn.querySelector(".v-details-chev").innerHTML = '<svg viewBox="0 0 20 20"><path d="M4,4 L10,10 L16,4 M4,10 L10,16 L16,10"/></svg>';
    const inner = h("div", { class: "v-details-body" });
    const set = (open, keep = false) => {
      S.detailsOpen = open;
      box.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
      btn.firstChild.textContent = open ? "Hide ReCCon's full reasoning" : "See ReCCon's full reasoning";
      if (open && !inner.childElementCount) {
        const mapEl = h("div", { class: "home still v-map" }, Home.map(check()));
        const st = stacks(), card = keep ? S.openStack : null;
        // folds the score cards alone, leaving the map open
        const hide = h("button", { class: "v-details-hide", onclick: () => { const off = st.el.classList.toggle("v-cards-off"); hide.textContent = off ? "Show" : "Hide"; } }, "Hide");
        inner.append(mapEl, hide, st.el);
        requestAnimationFrame(() => Home.count(mapEl, true));
        if (card) st.open(card, { still: true });
      }
      rail();
    };
    btn.addEventListener("click", () => set(!box.classList.contains("open")));
    box.append(inner, h("div", { class: "v-details-bar" }, btn));
    if (S.detailsOpen) set(true, true);
    return box;
  }

  // About ReCCon, as in about-reccon/ (copied, not loaded from there): the pipeline map on a made-up
  // statement, the chains' claims as a small evidence board, then the one check that settles it, in an
  // overlay that Close, Escape or a click outside shuts.
  function aboutReccon() {
    const EX = {
      statement: "Donald Trump was President on January 10, 2017.",
      chains: [["A", "gpt-oss-20b", 0.92, 0.15, ["Trump was president in 2017.", "January 10, 2017 falls in 2017."]],
        ["B", "qwen3.6-35b-a3b", 0.85, 0.15, ["Trump won the 2016 election.", "So he was president in early 2017."]],
        ["C", "qwen3.6-35b-a3b", 0.1, 0.9, ["Trump took office on January 20, 2017.", "On January 10, Obama was still president."]]],
    };
    const ids = ["a", "b", "c"];
    const w = EX.chains.reduce((t, c) => t + c[3], 0), final = EX.chains.reduce((t, c) => t + c[2] * c[3], 0) / w;
    // A check in the shape Home.map reads: the chains' scores and models, the judge's weights, the final score.
    const mock = { statement_id: "about", chain_labels: Object.fromEntries(ids.map((k, i) => [k, EX.chains[i][0]])),
      chains: { chains: Object.fromEntries(ids.map((k, i) => [k, { p_true: EX.chains[i][2], model: EX.chains[i][1] }])) },
      judge: { chains: Object.fromEntries(ids.map((k, i) => [k, { t: EX.chains[i][3] }])) }, scores: { reccon: final, mean: EX.chains.reduce((t, c) => t + c[2], 0) / 3 } };
    const map = h("div", { class: "home still ab-map" }, Home.map(mock));
    const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const box = h("div", { class: "about ab" });
    const overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === overlay) close(); } }, box);
    box.append(
      h("div", { class: "about-head" }, h("div", {}, h("h2", {}, "How ReCCon Works"), h("p", { class: "ab-sub" }, "3 judges deliberate, and the most correct chains get the most say")), h("button", { onclick: close }, "Close")),
      h("hr", { class: "ab-rule" }),
      h("p", { class: "ab-statement" }, h("span", { class: "muted" }, "The statement  "), EX.statement),
      map,
      h("h3", { class: "ab-h" }, "What each chain claims"),
      h("div", { class: "ab-board" }, EX.chains.map(([n, model, p, , claims]) => h("div", { class: "ab-col" },
        h("div", { class: "ab-token" }, h("span", { class: "disc" }, n), h("div", {}, h("b", {}, `Chain ${n}`), h("div", { class: "muted" }, model)), h("b", { class: `ab-p ${side(p)}` }, fmt(p))),
        claims.map((t) => h("div", { class: `ab-claim ${side(p)}` }, t))))),
      h("h3", { class: "ab-h" }, "The check that settles it"),
      h("div", { class: "ab-check" },
        h("div", { class: "ab-q" }, h("span", { class: "muted" }, "Key question"), h("b", {}, "When did Donald Trump take office?")), h("span", { class: "ab-arrow" }, "→"),
        h("div", { class: "ab-q" }, h("span", { class: "muted" }, "The source says"), h("b", {}, "January 20, 2017")), h("span", { class: "ab-arrow" }, "→"),
        h("div", { class: "ab-q refuted" }, h("span", { class: "false" }, "Refuted"), h("b", {}, "Chains A and B are discounted"))),
      h("p", { class: "muted small" }, "An illustration: the statement, the chains and the numbers are made up to show the method."));
    document.body.append(overlay);
    document.addEventListener("keydown", onKey);
    requestAnimationFrame(() => Home.count(map, true));
  }

  // The stacks under the map, one per stage, all closed; the map's boxes open their stack.
  function stacks() {
    S.stacks = Stacks.build(check(), { nav: "plain", find: Home.find, title: ["Investigate ", h("span", { class: "ul-rc" }, "ReCCon"), "'s Reasoning Chains"], onOpen: (id) => { S.openStack = id; S.stacksShown = S.stacksShown || !!id; rail(); } });
    Home.onBox = (id) => S.stacks && S.stacks.goTo(id);
    return S.stacks;
  }

  function ctxFor() {
    return { check: check(), answer: S.answer, r: { s: S.s }, checks: async () => S.checks };
  }

  // Writes a text out a word at a time, as if the model were generating it: a "Generating…" line first,
  // then the words, all in about a second and a half. `after` (the button on) appears once it is done.
  function stream(el, after, ms = 1500, done = null) {
    if (!el) return;
    if (Present.instant()) { if (done) done(); return; } // going back: the text stays written out
    const words = el.textContent.split(/(\s+)/), n = words.length;
    el.textContent = "";
    el.classList.add("v-streaming");
    if (after) after.classList.add("v-wait");
    const note = h("span", { class: "v-gen" }, "Generating");
    el.append(note);
    let k = 0;
    Present.later(() => {
      note.remove();
      const step = Math.max(8, ms / Math.max(1, n));
      const t = setInterval(() => {
        if (!el.isConnected) return clearInterval(t);
        const w = 2 * Present.rate();
        el.append(words.slice(k, k + w).join(""));
        k += w;
        if (k >= n) { clearInterval(t); el.classList.remove("v-streaming"); if (after) after.classList.remove("v-wait"); if (done) done(); }
      }, step * 2);
    }, 500);
  }

  const rcTitle = () => ["Reasoning Chain Consistency (", h("span", { class: "ul-rc" }, "ReCCon"), ") verification"];


  // ---------- the answer ----------
  // A message thread: the question as the viewer's message on the right, the answer as the model's reply.
  const question = () => (S.questions.find((q) => q.question_id === S.q) || {}).question || "";
  const rows = (...pairs) => h("table", { class: "v-rows" }, h("tbody", {}, pairs.filter(Boolean).map(([k, v, cls]) => h("tr", { class: cls || "" }, h("th", {}, k), h("td", {}, v)))));
  const chip = (k, v) => h("div", { class: "v-chip" }, h("span", {}, k), v);

  // The ask box, as in the kit: typing filters the questions and highlights the matching words, the arrow
  // keys move through them and Enter picks one. The list stays open; the picked question opens in place
  // to show its word limits, its input prompt and the button to generate.
  const docQuestions = () => S.questions.filter((q) => q.article_id === S.article.article_id && S.answers.some((a) => a.question_id === q.question_id)); // each document has its own questions
  // The document's size, as a badge: its pages, words and tokens side by side, each large (the "Three
  // numbers" option of lc-hero).
  function hero() {
    const words = S.article.text.split(/\s+/).filter(Boolean).length, pages = Math.max(1, Math.round(words / 500));
    const cell = (n, one, many) => h("div", {}, h("b", {}, num(n)), h("span", {}, n === 1 ? one : many));
    return h("div", { class: "lc-hero" }, cell(pages, "page", "pages"), cell(words, "word", "words"), cell(S.article.words, "token", "tokens"));
  }
  // Once a question is picked, the others shrink to thin lines; clicking one opens the list again, and
  // clicking another question there makes it the new one. The picked question opens Evidence Retrieval.
  function ask() {
    const questions = docQuestions();
    const list = h("ul", { class: `sugs v-sugs lc-qs lc-qs-in ${questions.length === 1 ? "one" : ""}`, role: "listbox" });
    const prompt = h("div", { class: "v-pick lc-qprompt" }, h("span", { class: "glyph", "aria-hidden": "true" }, "↓"), "Select a question");
    const draw = () => {
      const folded = S.q && questions.length > 1 && !S.qOpen;
      list.classList.toggle("folded", !!folded);
      prompt.hidden = !!S.q || questions.length === 1;
      list.replaceChildren(...questions.map((q) => {
        const picked = q.question_id === S.q, thin = folded && !picked;
        return h("li", { class: `${picked ? "picked" : ""} ${thin ? "thin" : ""}`, role: "option", title: thin ? "Show the other questions" : "",
          onmousedown: (e) => {
            e.preventDefault();
            if (thin) { S.qOpen = true; return draw(); }
            S.qOpen = false;
            if (picked) { draw(); return goOn(); } // the question itself moves on, as the button does
            choose(q.question_id, false, true);
          } },
          h("div", { class: "v-q" }, q.question));
      }));
    };
    S.redrawAsk = draw;
    draw();
    if (questions.length === 1 && S.q !== questions[0].question_id) choose(questions[0].question_id, true); // one question: picked already
    // A document with a question chosen for the demo opens on it, the others folded to thin lines.
    const featured = FEATURED[S.article.article_id];
    if (questions.length > 1 && !S.q && questions.some((q) => q.question_id === featured)) choose(featured, true);
    return h("div", { class: "ask" }, prompt, list);
  }

  const QFADE = 1.3; // seconds until the question has faded in under its heading
  const FEATURED = { "67040983bb02136c067cd996": "p0020" }; // Handbook of Asian Criminology: the cybercrime question
  // "Test Evidence Retrieval methods" at the bottom of the question page; it goes once clicked.
  function testButton() {
    const sec = NODES.question;
    if (!sec || S.upto !== AT.question || sec.querySelector(":scope > .v-down")) return;
    sec.append(slate(down("Test Evidence Retrieval methods", goOn)));
  }
  // Clicking the picked question (or the button under it) opens Evidence Retrieval; clicked before the
  // question's answers have loaded, it opens once they have.
  function goOn() {
    if (S.pending) reveal("chunks", "end"); else S.wantGo = true;
  }
  // Picking a question removes everything below the ask box and loads the three answers; `go` (a click on the
  // question) then opens Evidence Retrieval, and otherwise the button to it comes in under the question.
  async function choose(q, auto = false, go = false) {
    if (q !== S.q) truncate(AT.question);
    S.q = q; S.answer = null; S.checks = []; S.s = null; S.prompt = null; S.pending = null; S.arms = {}; S.pickedChunk = null; S.factOn = null;
    if (S.redrawAsk) S.redrawAsk();
    if (!q) return;
    const metas = S.answers.filter((a) => a.question_id === q);
    for (const m of metas) S.arms[m.arm] = await api(`/answers/${m.answer_id}`);
    if (S.q !== q) return;
    S.n = S.arms.full ? "full" : LIMITS.find((n) => S.arms[n]); // Full context first
    S.pending = S.arms[S.n];
    S.prompt = S.pending.question;
    if (S.redrawAsk) S.redrawAsk();
    if (go || S.wantGo) { S.wantGo = false; return reveal("chunks", "end"); }
    // The button on to Evidence Retrieval comes in under the question, once the only question has faded in.
    Present.later(() => { if (S.q === q && S.upto === AT.question) testButton(); }, auto ? QFADE * 1000 : 0);
  }
  // Switching method in Evidence Retrieval marks its paragraphs and snaps the panes back to the set split;
  // clicking the method already picked unpicks it, and the document shows no method's paragraphs.
  function setArm(n) {
    if (!S.arms[n]) return;
    if (n === S.n) S.n = null;
    else { S.n = n; S.pending = S.arms[n]; if (S.snap) S.snap(); }
    S.drawChunks(); // the page and the document stay where the viewer had them
  }


  // The three answers, and the ReCCon checks of the BM25 and attention ones (full context's scores ride on
  // its sentences).
  // Once the facts table and Overall Results have played in, the answer section appears below them; the page
  // stays where it is, and the viewer scrolls on.
  function answerLater() {
    const q = S.q;
    Present.later(() => { if (S.q === q && S.upto === AT.facts) reveal("answer", false); }, (FACTS_DONE() + 0.8) * 1000);
    return null;
  }
  // Opens a sentence of the BM25 or attention answer in the full check below the comparison, its map
  // drawn at once, without the animation.
  async function investigate(n, id) {
    S.answer = S.arms[n]; S.checks = S.armChecks[n] || []; S.s = id; S.picked = true; S.chosen = id; S.investigated.add(id); S.invArm = n;
    if (S.upto >= AT.home) await refresh("home"); else await reveal("home");
    requestAnimationFrame(() => scrollTo("home"));
  }
  // Each sentence's score for one answer: from its check, or, for full context, from the sentence itself.
  function scoreOf(n, x) {
    const c = (S.armChecks[n] || []).find((k) => k.statement_id === x.statement_id);
    return x.scores ? x.scores.reccon : c ? c.scores.reccon : undefined;
  }
  function scoresOf(n) { return S.arms[n].sentences.map((x) => scoreOf(n, x)).filter((p) => p !== undefined); }
  const avg = (ps) => (ps.length ? ps.reduce((t, p) => t + p, 0) / ps.length : null);

  // An answer as written, each sentence in its own span, untinted until ReCCon reaches it. A tinted BM25 or
  // attention sentence opens its check.
  function rcText(n) {
    const a = S.arms[n], spans = [], out = [];
    let at = 0;
    for (const x of a.sentences) {
      const i = a.text.indexOf(x.text, at);
      if (i < 0) continue;
      if (i > at) out.push(a.text.slice(at, i));
      const p = scoreOf(n, x), open = !x.scores && x.statement_id && p !== undefined;
      const el = h("span", { class: "v-t", onclick: (e) => { if (el.classList.contains("open")) { e.stopPropagation(); investigate(n, x.statement_id); } } }, x.text);
      spans.push({ el, p, open, id: x.statement_id });
      out.push(el);
      at = i + x.text.length;
    }
    out.push(a.text.slice(at));
    (S.rcView[n] = S.rcView[n] || {}).spans = spans;
    return h("p", { class: "v-text" }, out);
  }
  // An answer's two counts in its header: sentences supported so far, then the average, which fills in last.
  function rcStats(n) {
    const v = (S.rcView[n] = S.rcView[n] || {}), total = scoresOf(n).length;
    v.sup = h("b", {}, `0 of ${total}`); v.avg = h("b", {}, "–"); v.total = total; v.n = 0;
    return [h("span", { class: "v-stat" }, v.sup, " supported"), h("span", { class: "v-stat" }, "Average Truth Score: ", v.avg)];
  }
  // ReCCon on all three answers at once: sentence 1 of each answer is tinted by its verdict at the same
  // moment, then sentence 2, and so on, each answer's "supported" count rising as it goes; then the averages
  // count up to their values as the dots move along the line.
  // The sentences share a fixed time, split by the longest answer's sentence count, so a long answer is checked
  // faster per sentence (8 sentences: 0.75 s each); each step stays between 0.35 and 1.2 seconds.
  const RC_TOTAL = 6, RC_MIN = 0.35, RC_MAX = 1.2, RC_AVG = 1.4, WRITE_S = 2.6; // seconds: all the sentences, a step's bounds, the averages, writing an answer in
  function verifyAll() {
    stopRC();
    S.rc = "running";
    S.rcBody.className = "rc rc-running";
    NODES.answer?.querySelector(".rc-go")?.remove();
    const views = Object.values(S.rcView), steps = Math.max(0, ...views.map((v) => (v.spans || []).length));
    const step = Math.min(RC_MAX, Math.max(RC_MIN, RC_TOTAL / Math.max(1, steps)));
    let k = 0;
    const tick = () => {
      for (const v of views) if (v.spans && v.spans[k]) tint(v, v.spans[k]);
      k++;
      if (k < steps) S.rcTimer = setTimeout(tick, step * 1000);
      else S.rcTimer = setTimeout(() => averages(false), step * 1000);
    };
    S.rcTimer = setTimeout(tick, 400);
  }
  function tint(v, s) {
    if (s.done || s.p === undefined) return;
    s.done = true;
    s.el.classList.add(side(s.p));
    if (s.open) { s.el.classList.add("open"); s.el.title = `${fmt(s.p)} · click to see how ReCCon reached it`; } else s.el.title = fmt(s.p);
    if (s.p >= 0.5) v.n++;
    v.sup.textContent = `${v.n} of ${v.total}`;
  }
  // The averages count up from zero and the dots slide to them; `now` jumps to the end instead.
  function averages(now) {
    const ns = LIMITS.filter((n) => S.rcView[n]), t0 = performance.now();
    S.rcBody.classList.add("rc-scored");
    if (now) S.rcMoves.place(true); else requestAnimationFrame(() => requestAnimationFrame(() => S.rcMoves.place(false))); // after the line has appeared, so the dots slide
    const step = (t) => {
      const e = now ? 1 : 1 - (1 - Math.min(1, (t - t0) / (RC_AVG * 1000))) ** 3;
      for (const n of ns) { const m = avg(scoresOf(n)); const b = S.rcView[n].avg; if (m === null) continue; b.textContent = fmt(m * e); b.className = e === 1 ? side(m) : ""; }
      if (e < 1) S.rcFrame = requestAnimationFrame(step); else { S.rc = "done"; S.rcBody.className = "rc rc-done rc-scored"; }
    };
    if (now) step(t0); else S.rcFrame = requestAnimationFrame(step);
  }
  // Skip to end: every sentence tinted and the averages and the line in place at once.
  function finishRC() {
    stopRC();
    for (const v of Object.values(S.rcView)) for (const s of v.spans || []) tint(v, s);
    averages(true);
  }
  function stopRC() { clearTimeout(S.rcTimer); cancelAnimationFrame(S.rcFrame); }
  // Retry: back to the answers as they first appeared, with the button to run ReCCon, and no check open below.
  async function retryRC() {
    stopRC();
    S.rc = "idle";
    truncate(AT.answer);
    NODES.answer.replaceWith(await sectionEl(SECTIONS[AT.answer], true));
    scrollTo("answer");
  }
  // One method's answer in a box that folds shut under its double chevron.
  function fold(n, body, extra = null) {
    const box = h("div", { class: `v-fbox m-${n} preview` });
    const open = () => { box.classList.add("open"); markFor(n); }; // the document shows the paragraphs this answer was given
    const btn = h("button", { class: "v-fold-head", onclick: () => (box.classList.contains("open") ? box.classList.remove("open") : open()) },
      h("span", { class: `v-fold-dot m-${n}` }), h("b", { class: "v-fold-name" }, RETRIEVAL[n]), h("span", { class: "v-fold-stats" }, body ? extra : null), h("span", { class: "v-fold-chev" }));
    btn.querySelector(".v-fold-chev").innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4,4 L10,10 L16,4 M4,10 L10,16 L16,10"/></svg>';
    box.append(btn, h("div", { class: "v-fold-body", onclick: (e) => { if (!box.classList.contains("open") && !e.target.closest(".v-t.open")) open(); } }, body instanceof Node ? body : body ? h("p", { class: "v-text" }, body) : h("p", { class: "lc-none" }, "No answer: the model ran out of space while reasoning and never wrote one.")));
    return box;
  }
  // One line from False to True with each answer's average on it, in its method's colour. The dots wait at
  // the False end; place() slides them to their averages (at once when `now`).
  function movesLine(ns) {
    const NS = "http://www.w3.org/2000/svg";
    const sv = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
    const W = 720, X = (p) => 90 + p * (W - 180), y = 70, el = sv("svg", { viewBox: `0 0 ${W} 150`, class: "v-moveline on done" });
    el.append(sv("line", { x1: X(0), y1: y, x2: X(1), y2: y, class: "axis" }), sv("line", { x1: X(0.5), y1: y - 14, x2: X(0.5), y2: y + 14, class: "mid" }),
      sv("text", { x: X(0) - 16, y: y + 6, class: "end f", "text-anchor": "end" }, "False"), sv("text", { x: X(1) + 16, y: y + 6, class: "end t" }, "True"));
    const dots = [];
    ns.forEach((n, k) => {
      const m = avg(scoresOf(n));
      if (m === null) return;
      const g = sv("g", { class: "rc-dot" });
      g.append(sv("circle", { cx: X(0), cy: y, r: 10, class: `avg m-${n}` }), sv("text", { x: X(0), y: y + 34 + k * 20, class: `albl m-${n}`, "text-anchor": "middle" }, `${RETRIEVAL[n]} ${fmt(m)}`));
      el.append(g);
      dots.push([g, X(m) - X(0)]);
    });
    return { el, place: (now) => { for (const [g, dx] of dots) { g.classList.toggle("now", now); g.style.transform = `translateX(${dx}px)`; } } };
  }

  // ---------- paragraph selection ----------

  // One retrieval's paragraphs: which it keeps, and for each key fact which paragraphs hold its evidence (the place
  // retrieval found, else the first place).
  function chunkModel(a) {
    const r = a.retrieval, sel = new Set(r.selected), facts = a.key_facts || [], evid = new Map();
    for (const f of facts) {
      const alt = (f.evidence || []).find((x) => x.every((c) => sel.has(c))) || (f.evidence || [])[0] || [];
      for (const c of alt) evid.set(c, [...(evid.get(c) || []), f.n]);
    }
    return { r, sel, facts, evid, found: facts.filter((f) => f.found).length };
  }
  function retrievalView() {
    const m = chunkModel(S.pending), sel = S.n ? m.sel : new Set(); // no method picked: no paragraphs marked
    const card = (n) => h("button", { class: `lc-opt m-${n} ${n === S.n ? "on" : ""}`, onclick: () => setArm(n) },
      h("span", { class: "lc-opt-name" }, RETRIEVAL[n]), h("span", { class: "lc-opt-about" }, ABOUT[n]));
    return [h("div", { class: "lc-opts" }, LIMITS.filter((n) => S.arms[n]).map(card)),
      ruler(m.r.n_chunks, sel),
      h("div", { class: "lc-ends" }, h("span", {}, "start of document"), h("span", { class: "muted" }, S.n ? `${num(sel.size)} of ${num(m.r.n_chunks)} paragraphs provided to model` : `${num(m.r.n_chunks)} paragraphs · no method chosen`), h("span", {}, "end"))];
  }

  // The document's paragraphs as a ruler from its start to its end, the provided passages raised on it in the
  // method's colour, the clicked paragraph marked; clicking the ruler shows that paragraph in the document. (The
  // other designs tried are in ../_archive/11-long-context-strip-designs-2026-11-29/.)
  const mcls = () => (S.n ? `m-${S.n}` : "");
  // Runs of consecutive provided paragraphs, as [first, last].
  const runsOf = (n, sel) => { const out = []; for (let i = 0; i < n; i++) if (sel.has(i)) { if (out.length && out[out.length - 1][1] === i - 1) out[out.length - 1][1] = i; else out.push([i, i]); } return out; };
  function ruler(n, sel) {
    const el = h("div", { class: `lc-viz lc-ruler ${mcls()}` });
    el.append(h("div", { class: "lc-ruler-track" }),
      ...Array.from({ length: 11 }, (_, k) => h("i", { class: `lc-tick ${k % 5 === 0 ? "major" : ""}`, style: `left: ${k * 10}%` })),
      ...[0, 25, 50, 75, 100].map((p) => h("span", { class: "lc-tick-label", style: `left: ${p}%` }, `${p}%`)),
      ...runsOf(n, sel).map(([a, b]) => h("b", { class: "lc-run", style: `left: ${(a / n) * 100}%; width: max(3px, ${((b - a + 1) / n) * 100}%)`, title: `paragraphs ${a + 1}–${b + 1} · provided to model` })),
      ...(S.pickedChunk !== null && S.pickedChunk !== undefined ? [h("i", { class: "lc-ruler-pick", style: `left: ${((S.pickedChunk + 0.5) / n) * 100}%` })] : []));
    el.addEventListener("click", (e) => { const r = el.getBoundingClientRect(); pickChunk(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n)))); });
    return el;
  }
  // Clicking a paragraph selects it: marked in the strip and highlighted in the document until it is clicked
  // again. The selection survives switching method.
  function pickChunk(i) {
    const pane = document.querySelector(".v-article");
    S.pickedChunk = S.pickedChunk === i ? null : i;
    S.drawChunks();
    if (S.pickedChunk === null) { for (const x of (pane ? pane.querySelectorAll(".lc-text .flash") : [])) x.classList.remove("flash"); return; }
    jumpTo(i);
  }
  const blue = (b) => { b.classList.add("blue"); return b; };
  const green = (b) => { b.classList.add("green"); return b; };
  const slate = (b) => { b.classList.add("slate"); return b; };
  // Marks one method's paragraphs in the document and the minimap, without moving either.
  function markFor(n) {
    const a = S.arms[n], pane = document.querySelector(".v-article");
    if (!a || !pane) return;
    for (const k of LIMITS) pane.classList.toggle(`m-${k}`, k === n);
    markArticle(new Set(a.retrieval.selected), new Map());
  }
  // A row per key fact, a column per method: found (its passage was provided) or missed. The key facts come
  // in first under the column headers; then each method's column fades in whole, totals included, one after
  // another, so each method's score can be read before the next. A long fact shows two lines; clicking it
  // opens it in full and highlights where the document states it, and clicking again closes it.
  const ROW_S = 0.12, COL_S = 1.0; // seconds between the facts coming in, and between the columns
  const factsOf = () => S.arms[LIMITS.find((n) => S.arms[n])].key_facts || [];
  const COL0 = () => factsOf().length * ROW_S + 0.7; // the first column, once the facts are in
  const FACTS_DONE = () => COL0() + LIMITS.filter((n) => S.arms[n]).length * COL_S; // the Overall Results button after the last
  function factsTable() {
    const ns = LIMITS.filter((n) => S.arms[n]), facts = factsOf();
    const d = (t) => ({ style: `--d: ${t.toFixed(2)}s` }), col = (j) => d(COL0() + j * COL_S);
    const cell = (n, k, j) => { const f = (S.arms[n].key_facts || [])[k]; if (!f) return h("td", {}, "–");
      const alt = (f.evidence || []).find((x) => x.every((c) => S.arms[n].retrieval.selected.includes(c))) || (f.evidence || [])[0] || [];
      return h("td", {}, h("button", { class: `lc-fmark ${f.found ? "hit" : "miss"} m-${n}`, ...col(j), title: f.found ? "Its passage was provided. Click to see it." : "Its passage was not provided. Click to see where it is.",
        onclick: () => { showFact(null); markFor(n); if (alt.length) jumpTo(alt[0]); } }, f.found ? "✓" : "✗")); };
    const total = (n) => (S.arms[n].key_facts || []).filter((f) => f.found).length;
    const table = h("table", { class: "lc-ftable" },
      h("thead", {}, h("tr", {}, h("th", {}, "Key fact"), ns.map((n) => h("th", { class: `m-${n}` }, RETRIEVAL[n])))),
      h("tbody", {}, facts.map((f, k) => h("tr", { class: "lc-frow", "data-k": k, ...d(k * ROW_S) },
        h("td", { class: "lc-ftext", onclick: () => showFact(S.factOn === k ? null : k) }, h("div", { class: "lc-fclip" }, f.fact)),
        ns.map((n, j) => cell(n, k, j))))),
      h("tfoot", {}, h("tr", { ...d(facts.length * ROW_S) }, h("td", {}, "Facts found"), ns.map((n, j) => h("td", { class: `lc-fcol m-${n}`, ...col(j) }, h("b", {}, `${total(n)} of ${facts.length}`))))));
    // Facts longer than two lines are cut with an ellipsis and a fade.
    requestAnimationFrame(() => { for (const c of table.querySelectorAll(".lc-fclip")) c.classList.toggle("long", c.scrollHeight > c.clientHeight + 2); });
    return table;
  }
  // Highlights every paragraph of every place that states key fact k, and scrolls the document to the first;
  // null clears it.
  function showFact(k) {
    S.factOn = k;
    const pane = document.querySelector(".v-article"), f = k === null ? null : (S.arms[LIMITS.find((n) => S.arms[n])].key_facts || [])[k];
    const paras = new Set(f ? (f.evidence || []).flat() : []);
    for (const r of document.querySelectorAll(".lc-frow")) r.classList.toggle("on", Number(r.dataset.k) === k); // the open row shows its fact in full
    if (!pane) return;
    for (const sp of pane.querySelectorAll(".lc-text [data-i]")) sp.classList.toggle("fact", paras.has(Number(sp.dataset.i)));
    if (paras.size) jumpTo(Math.min(...paras), false);
  }
  // Across all 129 questions: each method's share of key facts whose passage it provided. It starts hidden,
  // as a button saying "Overall Results"; the button slides it open, the percentages counting up as the
  // bars fill, and slides it shut again.
  function overall() {
    const ns = LIMITS.filter((n) => OVERALL[n] !== undefined); // full context, BM25, attention
    const panel = h("div", { class: "lc-ov-panel" },
      h("div", { class: "lc-results-row" }, ns.map((n) => h("div", { class: `lc-res m-${n}` },
        h("span", {}, RETRIEVAL[n]), h("b", { "data-v": OVERALL[n] }, `${OVERALL[n]}%`), h("i", { class: "lc-res-bar" }, h("i", { style: `--w: ${OVERALL[n]}%` }))))),
      h("p", { class: "lc-ov-sub" }, "Percentage of Key Facts each method retrieved across all 129 questions"));
    const icon = h("span", { class: "lc-ov-icon", "aria-hidden": "true" });
    icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>'; // a small bar chart
    const btn = h("button", { class: "lc-ov-btn", "aria-expanded": "false" }, icon, h("span", { class: "lc-ov-label" }, "Overall Results"), h("span", { class: "lc-ov-chev", "aria-hidden": "true" }));
    const box = h("div", { class: "lc-ov lc-ov-count" }, btn, h("div", { class: "lc-ov-wrap" }, panel));
    btn.addEventListener("click", () => {
      const open = !box.classList.contains("open");
      box.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
      if (open) countUp(panel);
    });
    return h("div", { class: "lc-ov-host", style: `--d: ${FACTS_DONE().toFixed(2)}s` }, box);
  }
  // Count-up: each percentage counts from 0 and its bar fills, over about a second.
  function countUp(panel) {
    const t0 = performance.now(), T = 900;
    const els = [...panel.querySelectorAll(".lc-res b[data-v]")];
    const step = (t) => {
      const k = Math.min(1, (t - t0) / T), e = 1 - (1 - k) ** 3;
      for (const b of els) b.textContent = `${Math.round(Number(b.dataset.v) * e)}%`;
      if (k < 1 && panel.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const mark = () => {
    const m = chunkModel(S.pending), pane = document.querySelector(".v-article");
    if (!pane) return;
    for (const n of LIMITS) pane.classList.toggle(`m-${n}`, n === S.n);
    if (!S.n) { pane.classList.remove("lc-marked"); for (const sp of pane.querySelectorAll(".lc-text [data-i]")) sp.classList.remove("sel", "ev"); return; }
    markArticle(m.sel, new Map());
  };
  // Marks the kept paragraphs (and the evidence paragraphs) in the article pane.
  function markArticle(sel, evid) {
    const pane = document.querySelector(".v-article");
    if (!pane) return;
    pane.classList.add("lc-marked");
    for (const sp of pane.querySelectorAll(".lc-text [data-i]")) {
      const i = Number(sp.dataset.i);
      sp.classList.toggle("sel", sel.has(i));
      sp.classList.toggle("ev", evid.has(i));
    }
  }
  // Scrolls the article pane to a paragraph and flashes it. The blocks passed on the way take their real
  // heights as they are drawn, so once the scroll settles it is corrected to land on the paragraph.
  let jumpN = 0;
  function jumpTo(i, flash = true) {
    const pane = document.querySelector(".v-article"), sp = pane && pane.querySelector(`.viewer .paper .lc-text [data-i="${i}"]`);
    if (!sp) return;
    const want = () => pane.scrollTop + sp.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 3, n = ++jumpN;
    pane.scrollTo({ top: want(), behavior: "smooth" });
    let tries = 0; // each correction draws more blocks, so it repeats until the paragraph stays put
    const settle = () => {
      if (n !== jumpN || tries > 6 || Math.abs(pane.scrollTop - want()) <= 30) return;
      tries++;
      pane.scrollTo({ top: want(), behavior: "instant" });
      requestAnimationFrame(() => requestAnimationFrame(settle));
    };
    pane.addEventListener("scrollend", settle, { once: true });
    setTimeout(settle, 1500); // browsers without scrollend
    for (const x of pane.querySelectorAll(".lc-text .flash")) x.classList.remove("flash");
    if (flash) sp.classList.add("flash");
  }

  // ---------- the rail ----------

  // Phase names, and each step's name above its dot. Steps not yet on the page are greyed. In the ReCCon
  // phase the steps are places on the overview: Sentences (the sentence rows), Overview (the map) and
  // Reasoning (the stacks).
  const ANCHORS = [["sentences", "Truth Scores", ".home-passage"], ["overview", "Overview", ".home-map"], ["reasoning", "Reasoning", ".stk"]];
  const anchorEl = (sel) => NODES.home && NODES.home.querySelector(sel);
  const scrollToEl = (el, pad = 12) => { const m = main(); if (el) m.scrollTo({ top: el.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop - pad, behavior: "smooth" }); };
  function railSteps(phase) {
    if (phase !== "label") return SECTIONS.filter((s) => s.phase === phase && s.rail !== false).map((s) => ({ id: s.id, name: s.name, on: AT[s.id] <= S.upto, go: () => scrollTo(s.id) }));
    const home = AT.home <= S.upto;
    return [...ANCHORS.filter(([id]) => id !== "sentences").map(([id, name, sel]) => ({ id, name, on: home && S.picked, go: () => scrollToEl(anchorEl(sel)) }))];
  }
  function rail() {
    const el = document.querySelector(".v-rail");
    if (!el) return;
    const folded = storage(RAIL_KEY) !== "open";
    el.classList.toggle("folded", folded);
    el.replaceChildren(
      h("button", { class: "v-fold", title: folded ? "Show the step names" : "Fold to the dots", onclick: () => { storage(RAIL_KEY, folded ? "open" : "folded"); rail(); } }, folded ? "»" : "«"),
      // A phase with one step has no step name: the phase's own name labels its dot.
      ...PHASES.map(([id, name]) => { const steps = railSteps(id), solo = steps.length === 1;
        return h("div", { class: `v-phase ${solo ? "solo" : ""}`, "data-phase": id },
          solo ? null : h("div", { class: "v-phase-name" }, name),
          steps.map((s) => h("button", { class: `v-step ${s.on ? "open" : ""} ${s.sub ? "sub" : ""}`, "data-id": s.id, disabled: !s.on, title: solo ? name : s.name, onclick: s.go },
            h("span", { class: `v-label ${solo ? "v-phase-name" : ""}` }, solo ? name : s.name), h("span", { class: "dot" })))); }));
    spy();
  }

  // Marks the place in view on the rail, gives the page that section's colour, and folds the stacks'
  // dots away while the stacks are well out of view.
  function spy() {
    const m = main();
    const steps = [...document.querySelectorAll(".v-step")];
    if (!m) { for (const b of steps) b.classList.toggle("current", b.dataset.id === "article"); return; }
    const top = m.getBoundingClientRect().top, line = top + m.clientHeight * 0.35;
    let cur = null;
    for (const sec of m.querySelectorAll(".v-sec")) if (sec.getBoundingClientRect().top <= line) cur = sec;
    cur = cur || m.querySelector(".v-sec");
    if (!cur) return;
    let id = cur.id.slice(4);
    document.body.dataset.phase = cur.dataset.phase;
    if (id === "home") {
      id = "sentences";
      for (const [aid, , sel] of ANCHORS) { const e = anchorEl(sel); if (e && e.getBoundingClientRect().top <= line) id = aid; }
    }
    const order = steps.map((b) => b.dataset.id);
    for (const b of steps) {
      b.classList.toggle("current", b.dataset.id === id || (id.startsWith("stack:") && b.dataset.id === "reasoning"));
      b.classList.toggle("done", b.classList.contains("open")); // every part reached for this article stays solid
    }
    const st = anchorEl(".stk");
    const far = !st || st.getBoundingClientRect().bottom < top - 300 || st.getBoundingClientRect().top > top + m.clientHeight + 300;
    for (const b of steps) if (b.classList.contains("sub")) b.classList.toggle("folded-away", far);
  }

  // The minimap scales with the article pane's share of the page and article together, as in the kit:
  // hidden at the default third, growing as the pane is dragged wider, full size past about half.
  function fitMinimap(pane) {
    const shell = pane.parentElement, rail = shell && shell.querySelector(".v-rail");
    if (!shell || !shell.clientWidth) return;
    const share = pane.clientWidth / (shell.clientWidth - (rail ? rail.offsetWidth : 0));
    const t = Math.max(0, Math.min(1, (share - 0.37) / 0.2));
    const w = Math.round(176 * t);
    const on = w >= 40;
    pane.classList.toggle("with-minimap", on);
    pane.style.setProperty("--mmw", `${on ? w : 0}px`);
    pane.style.setProperty("--mms", String(on ? w / 176 : 0));
  }

  // The handle between the page and the article: drag to resize, double-click to reset; remembered.
  function splitter(shell) {
    const key = SPLIT_KEY, def = SPLIT;
    let pct = parseFloat(storage(key)) > 0 ? parseFloat(storage(key)) : def;
    const apply = () => shell.style.setProperty("--art", `${pct}%`);
    const handle = h("div", { class: "splitter v-split", role: "separator", title: "Drag to resize. Double-click to reset." });
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      shell.classList.add("dragging");
      const rect = shell.getBoundingClientRect(), left = rect.left + shell.querySelector(".v-rail").offsetWidth;
      const move = (ev) => { pct = Math.min(75, Math.max(18, ((rect.right - ev.clientX) / (rect.right - left)) * 100)); apply(); };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", () => { shell.classList.remove("dragging"); handle.removeEventListener("pointermove", move); storage(key, String(pct)); }, { once: true });
    });
    handle.addEventListener("dblclick", () => { pct = def; apply(); storage(key, String(pct)); });
    // The method buttons call this: the panes ease back to the set split, so the minimap stays open.
    S.snap = () => { pct = def; apply(); storage(key, String(pct)); requestAnimationFrame(() => fitMinimap(shell.querySelector(".v-article"))); };
    apply();
    return handle;
  }

  // The documents come from PDFs, with a hard line break at the end of every printed line. For display, a
  // break stays where a paragraph or heading ends: next to a blank line, after a short line (a heading or a
  // paragraph's last line), or between a line closing a sentence and one opening another. The rest become
  // spaces, or nothing after a hyphen. A run of blank lines shrinks to one, and a fragment (a page number,
  // a roman numeral, a word or two: 12 characters or fewer, or a line of 4 or fewer after it) joins its
  // neighbour, so a table of contents or a page break does not take a line per fragment. Each break is
  // replaced by one character, so the paragraphs' character offsets still line up.
  const REFLOWED = new Map();
  function reflow(text) {
    if (REFLOWED.has(text)) return REFLOWED.get(text);
    const lines = text.split("\n"), out = [];
    const blank = (l) => l === undefined || !l.trim();
    for (let i = 0; i < lines.length; i++) {
      out.push(lines[i]);
      if (i === lines.length - 1) break;
      const cur = lines[i], nxt = lines[i + 1], end = cur.trimEnd().slice(-1), start = nxt.trimStart()[0] || "";
      if (blank(cur) && blank(nxt)) { out.push(" "); continue; } // a run of blank lines shows as one
      if (!blank(cur) && !blank(nxt) && (cur.trim().length <= 12 || nxt.trim().length <= 4)) { out.push(" "); continue; } // fragments join
      const keep = blank(cur) || blank(nxt) || cur.trim().length < 50 && /[A-Z0-9“"(•▪●]/.test(start)
        || /[.:;!?”")\]]/.test(end) && /[A-Z0-9“"(•▪●\-–]/.test(start);
      out.push(keep ? "\n" : end === "-" && /[a-z]/.test(start) ? "\u200b" : " ");
    }
    const r = out.join("");
    REFLOWED.set(text, r);
    return r;
  }

  // The document as paragraph spans, grouped into blocks of about eight paragraphs that each end at a line break,
  // so the browser can skip laying out the blocks off screen (content-visibility); a document of a
  // million characters otherwise stalls every resize.
  function chunkText(article) {
    const text = reflow(article.text), blocks = [];
    let cur = [];
    article.chunks.forEach(([a, b], i) => {
      const s = text.slice(a, b);
      cur.push(h("span", { "data-i": i }, s));
      if (cur.length >= 8 && s.endsWith("\n")) { blocks.push(h("div", { class: "lc-block" }, cur)); cur = []; }
    });
    if (cur.length) blocks.push(h("div", { class: "lc-block" }, cur));
    return h("div", { class: "lc-text" }, blocks);
  }

  // The article on the right, with its minimap beside it; it scrolls on its own.
  function articlePane(article) {
    const pane = h("div", { class: "ask-article v-article" });
    const win = h("div", { class: "window" });
    const track = h("div", { class: "minimap-track" },
      h("div", { class: "mini-text", "aria-hidden": "true" }, h("div", { class: "mini-title" }, article.title),
        article.chunks ? chunkText(article) : paragraphs(article.text).map((p) => h("p", {}, p))),
      win);
    // A long document lays out only the blocks near the screen, so heights elsewhere are guesses in both the
    // article and the miniature; heights are carried across block by block rather than by proportion.
    const pageAt = (el) => el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
    const miniAt = (el) => el.getBoundingClientRect().top - track.getBoundingClientRect().top;
    const page = { at: pageAt, end: () => pane.scrollHeight, blocks: () => pane.querySelectorAll(".paper .lc-block") };
    const mini = { at: miniAt, end: () => track.offsetHeight, blocks: () => track.querySelectorAll(".lc-block") };
    const across = (y, a, b) => {
      const A = a.blocks(), B = b.blocks(), endA = a.end(), endB = b.end();
      if (!A.length || A.length !== B.length) return endA ? (y / endA) * endB : 0;
      const a0 = a.at(A[0]);
      if (y < a0) return a0 > 0 ? (y / a0) * b.at(B[0]) : 0;
      let lo = 0, hi = A.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a.at(A[m]) <= y) lo = m; else hi = m - 1; }
      const top = a.at(A[lo]), ht = A[lo].offsetHeight, bTop = b.at(B[lo]), bHt = B[lo].offsetHeight;
      if (y <= top + ht || lo < A.length - 1) return bTop + (ht ? Math.min(1, (y - top) / ht) : 0) * bHt;
      const rest = endA - top - ht;
      return bTop + bHt + (rest > 0 ? (y - top - ht) / rest : 0) * (endB - bTop - bHt);
    };
    // When the miniature is taller than the minimap, it slides up in step with the article, so the box stays in view.
    const sync = () => {
      const H = track.offsetHeight, T = pane.scrollHeight, mm = track.parentElement;
      if (!T || !H) return;
      const cs = getComputedStyle(mm), V = mm.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const p = T > pane.clientHeight ? pane.scrollTop / (T - pane.clientHeight) : 0;
      const y0 = across(pane.scrollTop, page, mini), wh = Math.max(12, across(pane.scrollTop + pane.clientHeight, page, mini) - y0);
      const shift = H > V ? Math.max(0, Math.min(H - V, y0 - p * Math.max(0, V - wh))) : 0;
      track.style.transform = shift ? `translateY(${-shift}px)` : "";
      win.style.top = `${y0}px`;
      win.style.height = `${wh}px`;
    };
    // Glides the article to a spot: quick at first, easing out over the last stretch (ease-out cubic).
    // The target is read again on every frame, so it stays right as the article lays out on the way.
    let glideId = 0;
    const glide = (target) => {
      const id = ++glideId, from = pane.scrollTop, t0 = performance.now(), ms = 450;
      const step = (now) => {
        if (id !== glideId) return;
        const t = Math.min(1, (now - t0) / ms), k = 1 - (1 - t) ** 3;
        pane.scrollTop = from + (target() - from) * k;
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    const stopGlide = () => { glideId++; };
    pane.addEventListener("wheel", stopGlide, { passive: true });
    pane.addEventListener("touchstart", stopGlide, { passive: true });
    // A click glides that spot to the middle of the article.
    track.addEventListener("click", (e) => {
      const y = e.clientY - track.getBoundingClientRect().top;
      glide(() => across(y, mini, page) - pane.clientHeight / 2);
    });
    pane.addEventListener("scroll", sync);
    new ResizeObserver(() => { sync(); fitMinimap(pane); }).observe(pane);
    new ResizeObserver(sync).observe(track); // the miniature changes height once shown and as its text lays out
    const t = article.tags || { topics: [] };
    pane.append(h("div", { class: "viewer" },
      h("article", { class: "paper" },
        h("div", { class: "pills" }, t.type ? h("span", { class: "pill type" }, t.type) : null, t.topics.map((x) => h("span", { class: "pill topic" }, x)), h("span", { class: "pill region" }, article.region)),
        h("h1", {}, article.title),
        h("div", { class: "docmeta" }, h("span", {}, h("b", {}, article.outlet)), h("span", {}, article.tags.type || ""), h("span", {}, `${num(article.words)} tokens`),
          (article.url ? h("a", { href: article.url, target: "_blank", rel: "noopener noreferrer" }, "Original source") : null)),
        article.chunks ? chunkText(article) : paragraphs(article.text).map((p) => h("p", {}, p))),
      h("aside", { class: "minimap" }, track)));
    new ResizeObserver(sync).observe(pane.querySelector(".paper")); // the article grows as its blocks lay out
    return pane;
  }

  // ---------- the two pages ----------

  function bar() {
    return h("header", { class: "bar" },
      h("a", { class: "kit-back", href: "../" }, "← Home"),
      h("button", { class: "v-libbtn", onclick: libraryPage }, "← Library"),
      h("span", { class: "title" }, "Long Context Demo"),
      Present.is(S.article.article_id) ? [modePicker(), Present.arrows()] : chooser(),
      h("div", { class: "controls" }, h("button", { onclick: () => load(S.article.article_id) }, "Start over")));
  }

  // The document chooser in the top bar, as the news demo's (copied from 09-vertical): the current title as a
  // button that opens a search box over the documents; typing filters by the words in each document's title,
  // its opening text and its questions, Enter or a click opens one, Escape or a click outside closes.
  function chooser() {
    const input = h("input", { type: "search", class: "v-pickart-q", placeholder: "Search documents", "aria-label": "Search documents" });
    const list = h("div", { class: "v-pickart-list", role: "listbox" });
    const pop = h("div", { class: "v-pickart-pop", hidden: true }, input, list);
    const btn = h("button", { class: "kit-chooser v-pickart-btn", title: S.article.title, onclick: () => (pop.hidden ? open() : close()) }, h("span", {}, S.article.title), h("span", { "aria-hidden": "true" }, "▾"));
    const wrap = h("div", { class: "v-pickart" }, btn, pop);
    const draw = () => {
      const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const asks = (a) => S.questions.filter((q) => q.article_id === a.article_id).map((q) => q.question).join(" ");
      const shown = S.articles.filter((a) => { const t = `${a.title} ${a.snippet || ""} ${asks(a)}`.toLowerCase(); return words.every((w) => t.includes(w)); });
      list.replaceChildren(...(shown.length ? shown.slice(0, 300).map((a) => h("button", { class: a.article_id === S.article.article_id ? "on" : "", onclick: () => { close(); load(a.article_id); } }, a.title))
        : [h("p", { class: "muted" }, "No document matches.")]));
    };
    const outside = (e) => { if (!wrap.contains(e.target)) close(); };
    function open() { pop.hidden = false; input.value = ""; draw(); input.focus(); document.addEventListener("mousedown", outside); }
    function close() { pop.hidden = true; document.removeEventListener("mousedown", outside); }
    input.addEventListener("input", draw);
    input.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); if (e.key === "Enter") list.querySelector("button")?.click(); });
    return wrap;
  }

  // The starting page, as in the other options: the article as a document and the floating "Review
  // large documents with AI" button, with the timeline rail on the left as on the long page.
  function startPage() {
    document.body.dataset.phase = "context";
    const doc = h("main", { class: "desk v-desk" },
      h("div", { class: "kit-doc" }, h("article", { class: "paper" },
        pills(S.article), h("h1", {}, S.article.title),
        h("div", { class: "docmeta" },
          h("span", {}, h("b", {}, S.article.outlet)), h("span", {}, S.article.tags.type || ""),
          h("span", {}, `${num(S.article.words)} tokens`),
          (S.article.url ? h("a", { href: S.article.url, target: "_blank", rel: "noopener noreferrer" }, "Original source") : null)),
        paragraphs(S.article.text).map((p) => h("p", {}, p)))),
      h("button", { class: "primary floating", onclick: verticalPage }, "Review large documents with AI"));
    document.getElementById("app").replaceChildren(bar(), h("div", { class: "v-shell v-start" }, h("nav", { class: "v-rail", "aria-label": "Timeline" }), doc));
    railEdge();
    rail();
  }

  // The long page: the header and the ask box to begin with; everything else is added below as it is reached.
  async function verticalPage() {
    const shell = h("div", { class: "v-shell" }, h("nav", { class: "v-rail", "aria-label": "Timeline" }), h("main", { class: "v-main" }, h("div", { class: "v-tail" })));
    document.getElementById("app").replaceChildren(bar(), shell);
    shell.append(splitter(shell), articlePane(S.article));
    railEdge();
    main().addEventListener("scroll", () => requestAnimationFrame(spy));
    // The page opens on the title and the document badge alone, with the document beside them.
    S.upto = AT.article;
    for (const sec of SECTIONS.slice(0, AT.article + 1)) main().insertBefore(await sectionEl(sec), main().querySelector(".v-tail"));
    rail();
  }

  function pills(article) {
    const t = article.tags || { topics: [] };
    return h("div", { class: "pills" }, t.type ? h("span", { class: "pill type" }, t.type) : null,
      t.topics.map((x) => h("span", { class: "pill topic" }, x)), h("span", { class: "pill region" }, article.region));
  }

  // The rail's right edge can be dragged: pulled in past about half its width it folds to the dots.
  function railEdge() {
    const edge = h("div", { class: "v-rail-edge", title: "Drag to fold the timeline. Double-click to switch." });
    const set = (folded) => { if (folded !== (storage(RAIL_KEY) !== "open")) { storage(RAIL_KEY, folded ? "folded" : "open"); rail(); } };
    edge.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      edge.setPointerCapture(e.pointerId);
      const left = document.querySelector(".v-rail").getBoundingClientRect().left;
      const move = (ev) => set(ev.clientX - left < 70);
      edge.addEventListener("pointermove", move);
      edge.addEventListener("pointerup", () => edge.removeEventListener("pointermove", move), { once: true });
    });
    edge.addEventListener("dblclick", () => set(storage(RAIL_KEY) === "open"));
    document.querySelector(".v-rail").after(edge);
  }

  // ---------- the library: the demo's home page of articles ----------
  // Filters on the left (contested samples, region, topic, type) and the articles as cards, documents or a
  // list; clicking one opens its starting page. The view and filters are kept while the page is open.
  const LIB_KEY = "reccon_demo_view"; // shared with the demo, so the chosen view carries over
  let lib = null;
  const shortDate = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const pill = (kind, text) => h("span", { class: `pill ${kind}` }, text);
  const articlePills = (a) => h("div", { class: "pills" }, Present.is(a.article_id) ? pill("present", "Presentation") : null, a.contested ? pill("contested", "Contested") : null,
    a.tags.type ? pill("type", a.tags.type) : null, a.tags.topics.map((t) => pill("topic", t)), pill("region", a.region));
  const matches = (a) => {
    const q = lib.search.trim().toLowerCase();
    const qid = (x) => S.questions.some((s) => s.article_id === a.article_id && s.question_id.toLowerCase() === x);
    if (q && !`${a.title} ${a.outlet} ${a.snippet} ${a.article_id}`.toLowerCase().includes(q) && !q.includes(a.article_id) && !qid(q)) return false; // ids also match, unshown
    if (lib.contested && !a.contested) return false;
    if (lib.type.size && !lib.type.has(a.tags.type)) return false;
    if (lib.topic.size && !a.tags.topics.some((t) => lib.topic.has(t))) return false;
    if (lib.region.size && !lib.region.has(a.region)) return false;
    return true;
  };
  const counts = (values) => {
    const c = new Map();
    for (const v of values) if (v) c.set(v, (c.get(v) || 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  function libraryPage() {
    if (!lib) lib = { view: storage(LIB_KEY) || "cards", search: "", type: new Set(), topic: new Set(), region: new Set(), contested: false };
    history.replaceState(null, "", location.pathname);
    document.body.dataset.phase = "";
    const all = S.articles, open = (a) => () => load(a.article_id);
    const group = (title, key, entries) => [h("h3", {}, title), entries.map(([v, n]) => h("button", {
      class: `tag pill ${key} ${lib[key].has(v) ? "on" : ""}`, onclick: () => { lib[key].has(v) ? lib[key].delete(v) : lib[key].add(v); libraryPage(); },
    }, h("span", {}, v), h("span", { class: "n" }, n)))];
    const search = h("input", { type: "search", placeholder: "Search titles and text", value: lib.search });
    search.addEventListener("input", () => { lib.search = search.value; drawShelf(); });
    const filters = h("aside", { class: "filters" }, search,
      h("h3", {}, "Samples"),
      h("button", { class: `tag pill contested ${lib.contested ? "on" : ""}`, onclick: () => { lib.contested = !lib.contested; libraryPage(); } },
        h("span", {}, "Contested statements"), h("span", { class: "n" }, all.filter((a) => a.contested).length)),
      group("Region", "region", counts(all.map((a) => a.region))),
      group("Topic", "topic", counts(all.flatMap((a) => a.tags.topics))),
      group("Type", "type", counts(all.map((a) => a.tags.type))),
      h("button", { class: "clear", onclick: () => { lib = { ...lib, search: "", type: new Set(), topic: new Set(), region: new Set(), contested: false }; libraryPage(); } }, "Clear filters"));
    const shelf = h("section", { class: "shelf" });
    const VIEWS = {
      cards: (shown) => h("div", { class: "cards" }, shown.map((a) => h("button", { class: `card ${Present.is(a.article_id) ? "present" : ""}`, onclick: open(a) },
        articlePills(a), h("span", { class: "headline" }, a.title), h("span", { class: "meta" }, `${a.outlet} · ${num(a.words)} tokens`), h("span", { class: "snippet" }, a.snippet)))),
      docs: (shown) => h("div", { class: "docs" }, shown.map((a) => h("button", { class: `doc ${Present.is(a.article_id) ? "present" : ""}`, onclick: open(a) },
        h("div", { class: "page" }, a.tags.type ? pill("type", a.tags.type) : null, h("div", { class: "headline" }, a.title), h("div", { class: "snippet" }, a.snippet)),
        h("div", { class: "meta" }, `${a.outlet} · ${num(a.words)} tokens`)))),
      list: (shown) => h("div", { class: "list" },
        h("div", { class: "line head" }, h("span", {}, "Title"), h("span", {}, "Date"), h("span", {}, "Outlet"), h("span", {}, "Opening text")),
        shown.map((a) => h("button", { class: `line ${Present.is(a.article_id) ? "present" : ""}`, onclick: open(a) }, h("span", { class: "headline" }, a.title),
          h("span", { class: "muted" }, `${num(a.words)} tokens`), h("span", { class: "muted" }, a.outlet), h("span", { class: "muted" }, `${a.snippet.slice(0, 160)}…`)))),
    };
    function drawShelf() {
      const shown = all.filter(matches);
      shelf.replaceChildren(
        h("div", { class: "shelf-head" }, h("h2", {}, `${shown.length} document${shown.length === 1 ? "" : "s"}`),
          h("div", { class: "views" }, [["cards", "Cards"], ["docs", "Documents"], ["list", "List"]].map(([v, name]) =>
            h("button", { class: lib.view === v ? "on" : "", onclick: () => { lib.view = v; storage(LIB_KEY, v); drawShelf(); } }, name)))),
        shown.length ? VIEWS[lib.view](shown) : h("p", { class: "empty" }, "No article matches these filters."));
    }
    drawShelf();
    document.getElementById("app").replaceChildren(
      h("header", { class: "bar" }, h("a", { class: "kit-back", href: "../" }, "← Home"),
        h("span", { class: "brand" }, "Reasoning Chain Consistency (ReCCon) Demo"),
        h("span", { class: "title muted" }, "Long context · LongBench v2 documents")),
      h("div", { class: "library" }, filters, shelf));
  }

  // Loads an article and shows its starting page.
  async function load(a) {
    const [article, answers] = await Promise.all([api(`/articles/${a}`), api(`/articles/${a}/answers`)]);
    for (const k of Object.keys(NODES)) delete NODES[k];
    Object.assign(S, { article, answers, q: null, n: null, arms: {}, prompt: null, pending: null, answer: null, checks: [], s: null, upto: 0, redrawAsk: null, chosen: null, openStack: null, stacksShown: false, qOpen: false, factOn: null, wantGo: false });
    history.replaceState(null, "", `#a=${a}`);
    startPage();
  }

  // ---------- the presentation version (kit/present.js) ----------

  // The sample, its question, and the paragraphs shown for BM25 (460, a reference list thick with "Council of
  // Europe" and "Convention on Cybercrime") and for attention retrieval (435, the botnets passage, which BM25 missed).
  const PR = { sample: "67040983bb02136c067cd996", q: "p0020", bm25: 460, attn: 435, keyword: /Council of Europe/g };
  const sub = (k) => () => S.upto > AT.chunks || (S.pr || 0) >= k; // a step inside Evidence Retrieval
  const at = (k, fn) => () => { S.pr = k; return fn(); };
  // TEMPORARY: ways of moving the document, to try side by side with the dashed picker in the top bar.
  const SCROLL_MODES = { standard: "Scroll: standard", fade: "Scroll: fade and cut", dim: "Scroll: dim while moving", minimap: "Scroll: cut, minimap glides", short: "Scroll: short eased glide", pulse: "Scroll: pulse minimap (full only)" };
  const scrollMode = () => (SCROLL_MODES[storage("reccon_lc_scrollmode")] ? storage("reccon_lc_scrollmode") : "standard");
  function modePicker() {
    const sel = h("select", { class: "pr-mode", title: "Temporary: how the document moves in the presentation", onchange: () => storage("reccon_lc_scrollmode", sel.value) },
      Object.entries(SCROLL_MODES).map(([k, v]) => h("option", { value: k }, v)));
    sel.value = scrollMode();
    return sel;
  }
  const docPane = () => document.querySelector(".v-article");
  const spanOf = (i) => docPane()?.querySelector(`.viewer .paper .lc-text [data-i="${i}"]`);
  const wantFor = (pane, sp) => pane.scrollTop + sp.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 3;
  // Puts paragraph i a third of the way down at once, correcting as the blocks on the way lay out.
  function placeAt(i, k = 0) {
    const pane = docPane(), sp = spanOf(i);
    if (!pane || !sp) return;
    const want = wantFor(pane, sp);
    if (Math.abs(pane.scrollTop - want) > 4 && k < 8) { pane.scrollTop = want; requestAnimationFrame(() => placeAt(i, k + 1)); }
  }
  function flashAt(i) {
    const pane = docPane();
    if (!pane) return;
    for (const x of pane.querySelectorAll(".lc-text .flash")) x.classList.remove("flash");
    spanOf(i)?.classList.add("flash");
  }
  const withClass = (cls, ms) => { const pane = docPane(); pane?.classList.add(cls); Present.later(() => pane?.classList.remove(cls), ms); };
  // Paragraph i picked and brought into view, in the chosen way.
  function prPick(i) {
    S.pickedChunk = i;
    S.drawChunks();
    const pane = docPane(), mode = scrollMode();
    if (!pane) return;
    if (mode === "fade") { withClass("pr-fade-out", 260); Present.later(() => { placeAt(i); flashAt(i); }, 250); }
    else if (mode === "dim") { withClass("pr-dim", 1300); jumpTo(i); }
    else if (mode === "minimap") { withClass("pr-mmglide", 1000); placeAt(i); flashAt(i); }
    else if (mode === "short") { const sp = spanOf(i); if (sp) Present.scroll(pane, wantFor(pane, sp), 500); Present.later(() => { placeAt(i); flashAt(i); }, 520); }
    else jumpTo(i);
  }
  function fullScroll() { // Full context: show how long the document is, in the chosen way
    if (S.n !== "full") setArm("full");
    const pane = docPane(), mode = scrollMode();
    if (!pane) return;
    const top = pane.clientHeight * 1.1;
    if (mode === "fade") { withClass("pr-fade-out", 260); Present.later(() => { pane.scrollTop = top; }, 250); }
    else if (mode === "dim") { withClass("pr-dim", 2400); Present.scroll(pane, top, 2200); }
    else if (mode === "minimap") { withClass("pr-mmglide", 1000); pane.scrollTop = top; }
    else if (mode === "short") Present.scroll(pane, top, 500);
    else if (mode === "pulse") withClass("pr-pulse", 3300);
    else Present.scroll(pane, top, 2200);
  }
  // Marks the keyword BM25 matched inside the BM25 paragraph, once the document has drawn it.
  function markKeyword(tries = 0) {
    const spans = document.querySelectorAll(`.v-article .viewer .paper .lc-text [data-i="${PR.bm25}"]`);
    if (!spans.length) { if (tries < 20) Present.later(() => markKeyword(tries + 1), 150); return; }
    for (const sp of spans) {
      const walk = document.createTreeWalker(sp, NodeFilter.SHOW_TEXT), nodes = [];
      while (walk.nextNode()) if (!walk.currentNode.parentElement.closest(".pr-kw")) nodes.push(walk.currentNode);
      for (const n of nodes) {
        const t = n.textContent, parts = [];
        let at = 0;
        for (const m of t.matchAll(PR.keyword)) { parts.push(t.slice(at, m.index), h("mark", { class: "pr-kw" }, m[0])); at = m.index + m[0].length; }
        if (parts.length) n.replaceWith(...parts, t.slice(at));
      }
    }
  }
  // Clears the BM25 paragraph and its keyword marks, so nothing of it shows while attention retrieval comes in.
  function unmarkBm25() {
    if (S.pickedChunk !== null && S.pickedChunk !== undefined) pickChunk(S.pickedChunk);
    for (const m of document.querySelectorAll(".v-article mark.pr-kw")) m.replaceWith(m.textContent);
  }
  function openOverall() {
    const b = document.querySelector(".lc-ov:not(.open) .lc-ov-btn");
    if (!b) return;
    b.click();
    b.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  async function generateAnswer() {
    if (S.upto < AT.answer) await reveal("answer"); else scrollTo("answer");
    NODES.answer?.querySelector(".v-genbtn")?.click();
  }

  Present.setup({ samples: [PR.sample], current: () => S.article && S.article.article_id,
    land: () => { const id = SECTIONS[S.upto] && SECTIONS[S.upto].id; if (main() && NODES[id]) scrollTo(id); },
    restart: () => { S.streamed = new Set(); S.pr = 0; return load(PR.sample); },
    steps: [
      { done: () => !!main(), go: () => verticalPage() }, // "Review large documents with AI"
      { done: () => S.upto >= AT.question, go: () => reveal("question") }, // "Continue to Questions"
      { done: () => S.upto >= AT.chunks, go: () => (S.q === PR.q && S.pending ? goOn() : choose(PR.q, false, true)) }, // the cybercrime question, then "Test Evidence Retrieval methods"
      { done: sub(1), go: at(1, fullScroll) },
      { done: sub(2), go: at(2, () => setArm("bm25")) },
      { done: sub(3), go: at(3, () => { prPick(PR.bm25); markKeyword(); }) }, // the paragraph, with "Council of Europe" marked
      { done: sub(4), go: at(4, () => { unmarkBm25(); setArm("attn"); }) },
      { done: sub(5), go: at(5, () => prPick(PR.attn)) },
      { done: () => S.upto >= AT.facts, go: () => reveal("facts") }, // "Compare how each method did"
      { done: () => !!document.querySelector(".lc-ov.open") || S.streamed.has(`attn:${S.q}`), go: openOverall }, // "Overall Results"
      { done: () => S.streamed.has(`attn:${S.q}`), go: generateAnswer }, // the attention retrieval model's response
    ],
  });

  async function start() {
    // The page opens on the library, or straight on an article when the link names one (#a=...).
    const a = new URLSearchParams(location.hash.slice(1)).get("a");
    const [datasets, questions, articles, pool] = await Promise.all([get("/api/datasets"), api("/questions"), api("/articles"), api("/pool")]);
    const contested = new Set(pool.map((e) => e.article_id));
    S.flagged = new Set(pool.map((e) => e.statement_id));
    Object.assign(S, { questions, baseModel: modelName(Object.values(datasets[DATASET].answer_arms)[0]),
      articles: [...articles.filter((x) => Present.is(x.article_id)), ...articles.filter((x) => !Present.is(x.article_id) && contested.has(x.article_id)), ...articles.filter((x) => !Present.is(x.article_id) && !contested.has(x.article_id))] });
    if (a) await load(a); else libraryPage();
  }
  start().catch((e) => document.getElementById("app").append(h("p", { class: "false" }, `Could not load the demo (${e.message}).`)));
})();
