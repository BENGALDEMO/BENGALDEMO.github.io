// Option 9, the vertical page. It opens on the same article page as the other options; "Review article
// with AI" turns it into one long page that grows downward, each button adding the next section below
// without redrawing the ones above. The timeline is a narrow rail on the left and the article is on the
// right; neither scrolls with the page. Borrows the kit's helpers and option 0's overview.
(() => {
  const { h, get, fmt, side, fmtDate, placeholder, paragraphs } = Kit;

  // RAGTruth: the answering models' names as shown, the word limit RAGTruth asked each article at, and a false
  // span RAGTruth's annotators marked in this answer, the kind of label the unlearned (SIFT) model was trained on.
  const SHOWN = { "llama-2-7b-chat": "Llama-2-7B-Chat", "llama-2-7b-chat-unlearn-sift": "Llama-2-7B-Chat, unlearned (SIFT)" };
  const modelName = (m) => SHOWN[m] || Kit.modelName(m);
  const limitsOf = (q) => [...new Set(S.answers.filter((a) => a.arm === "base" && a.question_id === q).map((a) => a.n_words))].sort((a, b) => a - b);
  function ragtruthExample() {
    const spans = ((S.answer && S.answer.ragtruth_spans) || []).slice().sort((x, y) => (y.label_type === "Evident Conflict") - (x.label_type === "Evident Conflict"));
    const span = spans[0];
    if (!span) return h("p", { class: "muted" }, "RAGTruth marked no false span in this answer.");
    const out = S.answer.text;
    let at = 0, from = span.start, to = span.end;
    for (const s of S.answer.sentences) {
      const i = out.indexOf(s.text, at);
      if (i < 0) continue;
      at = i + s.text.length;
      if (i <= span.start && span.start < at) from = i;
      if (i < span.end && span.end <= at) to = at;
    }
    return h("p", {}, out.slice(from, span.start), h("s", { class: "false" }, out.slice(span.start, span.end)), out.slice(span.end, to),
      h("span", { class: "v-ulex-note" }, ` (marked by RAGTruth's annotators: ${span.label_type})`));
  }
  const DATASET = "ragtruth";
  const api = (path) => get(`/api/datasets/${DATASET}${path}`);
  const LIMITS = [50, 75, 100];

  const SECTIONS = [
    { id: "article", name: "Article", phase: "generate" },
    { id: "question", name: "Prompt", phase: "generate" },
    { id: "answer", name: "Answer", phase: "generate" },
    { id: "home", name: "Overview", phase: "label" },
    { id: "unlearn", name: "Train", phase: "train" },
    { id: "compare", name: "Compare", phase: "again" },
  ];
  const AT = Object.fromEntries(SECTIONS.map((s, i) => [s.id, i]));
  const PHASES = [["generate", "Generate"], ["label", "Verify with ReCCon"], ["train", "Unlearn"], ["again", "Generate Again"]];

  const S = { streamed: new Set(), investigated: new Set(), after: null, articles: [], article: null, answers: [], questions: [], baseModel: "", q: null, n: null, prompt: null, pending: null, answer: null, checks: [], s: null, upto: 0 };
  const NODES = {}; // the sections on the page, by id
  const main = () => document.querySelector(".v-main");
  const check = () => S.checks.find((c) => c.statement_id === S.s) || null;

  function storage(key, value) {
    try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch { return null; }
  }

  // ---------- moving down the page ----------

  // Adds the sections after the last one on the page, up to `id`, and scrolls to it. The sections above
  // stay as they are; only the last section on the page carries the button down to the next.
  async function reveal(id) {
    let target = AT[id];
    if (target <= S.upto) return scrollTo(id);
    if (target > AT.home && !check()) target = AT.home; // no ReCCon results: the overview says so and stops
    if (target <= S.upto) return scrollTo(SECTIONS[target].id);
    const from = S.upto + 1;
    S.upto = target;
    for (const el of main().querySelectorAll(".v-sec > .v-down")) el.remove();
    for (const sec of SECTIONS.slice(from, target + 1)) main().insertBefore(await sectionEl(sec), main().querySelector(".v-tail"));
    rail();
    requestAnimationFrame(() => scrollTo(SECTIONS[target].id));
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
  async function sectionEl(sec, still = false) {
    const el = h("section", { class: `v-sec ${still ? "still" : ""}`, id: `sec-${sec.id}`, "data-phase": sec.phase }, await BUILD[sec.id](sec));
    NODES[sec.id] = el;
    return el;
  }
  // Option 0's overview calls Kit.go: a stage opens that section here, a sentence switches the check.
  Kit.go = (patch) => {
    if (patch.s) { if (!S.picked) return place(patch.s); S.s = patch.s; S.investigated.add(patch.s); return refresh("home").then(replay); }
    if (patch.step && AT[patch.step] !== undefined) return reveal(patch.step);
  };

  // ---------- the sections ----------

  // The small rewind button at the top of each animated section: it plays that section's animation again.
  const REPLAY = {
    answer: () => S.streamed.delete(S.answer.answer_id),
    home: () => (S.picked ? (replay(), "done") : (S.introDone = false, null)),
    unlearn: () => { S.ulPlayed = false; },
    compare: () => S.after && S.streamed.delete(`after:${S.after.answer.answer_id}`),
  };
  // The small fast-forward button beside it: the section jumps to the end of its animation.
  const FORWARD = {
    answer: () => S.streamed.add(S.answer.answer_id),
    home: () => { S.introDone = true; },
    unlearn: () => { S.ulPlayed = true; },
    compare: () => S.after && S.streamed.add(`after:${S.after.answer.answer_id}`),
  };
  function forward(sec) {
    const b = h("button", { class: "v-rewind v-forward", title: "Skip to the end", "aria-label": "Skip to the end of this section's animation", onclick: async () => {
      FORWARD[sec.id]();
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
      REPLAY[sec.id] ? h("div", { class: "v-anim" }, rewind(sec), forward(sec)) : null,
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
      h("h1", { class: "v-title" }, "Reasoning Chain Consistency (ReCCon) Demo"),
      h("p", { class: "v-tagline" }, "Judge models deliberate with reasoning chains to verify the accuracy of statements.")],

    question: (sec) => [head(sec, [h("span", { class: "v-hgen" }, "Generate"), " text for review"]), ask()],

    answer: (sec) => {
      const out = output(), go = next(sec, "Verify model output with ReCCon", "purple");
      // the question the next section answers, shown once the answer is written out
      const tease = h("p", { class: "v-tease" }, `But how correct was the model's ${S.q === "summary" ? "summary" : "answer"}…?`);
      if (!S.streamed.has(S.answer.answer_id)) {
        S.streamed.add(S.answer.answer_id);
        tease.classList.add("v-wait");
        stream(out.querySelector(".v-text"), go, 1500, () => tease.classList.remove("v-wait"));
      }
      return [head(sec, "The model's answer"), out, tease, go];
    },

    // The first time: the model output splits into its sentences, numbered, and the viewer picks one; only
    // then does the map appear and play, and the small maps fade in. After that, the whole overview at once.
    home: (sec) => {
      if (!check()) return [head(sec, rcTitle(), "Three language model judges reason about each statement's truthfulness."), placeholder("No ReCCon results for this answer.", "ReCCon could not score any sentence of this answer.")];
      if (!S.picked && S.introDone) {
        const rows = lines(true);
        for (const b of rows.querySelectorAll(".home-badge")) b.classList.add("in");
        rows.classList.add("v-picking");
        return [head(sec, rcTitle(), "Three language model judges reason about each statement's truthfulness."), hint(), h("div", { class: "home v-intro" }, rows)];
      }
      if (!S.picked) {
        const body = h("div", { class: "home v-intro" }, para());
        requestAnimationFrame(() => Present.later(() => split(body), 650));
        return [head(sec, rcTitle(), "Three language model judges reason about each statement's truthfulness."), hint(), body];
      }
      const body = h("div", { class: "home still" }, lines(), crux(check(), true), S.prChains && S.s === PR.s ? prChains(check(), true) : null, details());
      return [head(sec, rcTitle(), "Three language model judges reason about each statement's truthfulness."), hint(), body];
    },

    // The unlearning round, then the unlearned model's own answer to the same prompt, checked by ReCCon.
    unlearn: async (sec) => {
      await unlearnedAnswer();
      const fl = await flaggedAll();
      const hd = head(sec, [h("span", { class: "v-hunl" }, "Unlearn"), " wrong information"], ["Sentences flagged as ", h("span", { class: "false" }, "False"), " by ", h("span", { class: "ul-rc" }, "ReCCon"), " become labels used to “", h("span", { class: "v-hunl" }, "unlearn"),
        "” incorrect information by retraining the base model."]);
      hd.querySelector(".lead").classList.add("ink");
      // This answer's flagged sentences first, then the rest of the summaries' in a fixed shuffled order.
      const mine = S.checks.filter((c) => c.scores.reccon < 0.5).map((c) => ({ id: c.statement_id, score: c.scores.reccon, text: c.scores.original, mine: true }));
      const ids = new Set(mine.map((x) => x.id));
      const all = fl ? [...mine, ...shuffled(fl.flagged.filter((x) => !ids.has(x.id)))] : mine, rows = all.slice(0, 14);
      const model = modelName(S.answer.model);
      const tag = (...kids) => h("span", { class: "stk-tag" }, ...kids);
      const lead = (...kids) => [h("p", { class: "stk-lead" }, ...kids), h("div", { class: "stk-rule" })];
      const CARDS = [
        { id: "flag", name: "Flagged sentences", title: ["ReCCon flags", "false sentences"], line: () => tag(fl ? `${fmt0(fl.flagged.length)} of ${fmt0(fl.n_checked)} sentences flagged` : "Flagged sentences"),
          body: () => {
            const row = (x) => h("div", { class: `v-frow ${x.mine ? "mine" : ""}` }, h("b", { class: "false" }, fmt(x.score)), h("span", {}, clip(x.text, 9)));
            const list = h("div", { class: "v-flist" }, rows.map(row));
            // "and N more…" opens the whole list in place, scrolling inside the card.
            const more = fl && all.length > rows.length ? h("button", { class: "v-fmore", onclick: () => { list.replaceChildren(...all.map(row)); list.classList.add("all"); more.remove(); } },
              `and ${fmt0(all.length - rows.length)} more…`) : null;
            return [...lead(fl ? [`${fmt0(fl.flagged.length)} of ${fmt0(fl.n_checked)} summary sentences are flagged.`, h("br"), "The model is retrained on all of them at once, not on a single label."] : ""), list, more];
          } },
        { id: "retrain", name: "Retraining", title: [model, "undergoes retraining with false labels"], line: () => tag("False spans made less likely"),
          body: () => [...lead("Once ", h("span", { class: "ul-rc" }, "ReCCon"), " flags a sentence as ", h("span", { class: "false" }, "False"), ", the incorrect claim within the sentence is marked."),
            h("p", { class: "v-ulbox-sub" }, "The model is then retrained so that:"),
            h("div", { class: "v-ulrules" },
              h("div", {}, h("span", {}, "The false claim becomes:"), h("b", { class: "false" }, "↓ less likely")),
              h("div", {}, h("span", {}, "The rest of the original answer:"), h("b", {}, "= unchanged"))),
            h("p", { class: "v-ulbox-sub" }, "Nothing new is taught: the false claim is removed, not replaced."),
            h("div", { class: "v-ulex" }, h("div", { class: "v-ulex-k" }, "One training example"),
              ragtruthExample(),
              h("p", { class: "v-ulex-note" }, "The crossed out red text denotes a false claim, that the model is now less likely to reproduce."))] },
        { id: "model", name: "Unlearned model", title: ["Unlearned model", "is produced"], line: () => tag("bfdxy/Unlearn_hallucination_sift"),
          body: () => [...lead("Given the original prompt and source document, the ", h("span", { class: "v-hunl" }, "Unlearned model"), " will produce a more supported answer.", h("br"),
            h("span", { class: "ul-rc" }, "ReCCon"), " can reverify the new answer to confirm this."),
            h("p", { class: "v-ulmodel" }, h("b", {}, "Llama-2-7B-Chat, unlearned (SIFT)"), h("span", {}, "bfdxy/Unlearn_hallucination_sift"))] },
      ];
      const st = Stacks.build(null, { nav: "plain", cards: CARDS });
      S.ulStack = st; // the presentation version opens its cards in turn
      st.el.classList.add("v-ulstk");
      const anim = unlearnMap(model, (id) => st.goTo(id), S.ulPlayed);
      S.ulPlayed = true;
      return [hd, anim, st.el,
        S.after ? next(sec, "Generate new text with the unlearned model", "cyan") : placeholder("No unlearned answer for this question.", "The unlearned model gave no answer to this prompt.")];
    },

    // Generate again, check it with ReCCon again, and compare the two rounds.
    compare: async (sec) => {
      const a = S.after;
      const base = { who: "base", answer: S.answer, checks: S.checks, ...summary(S.checks) };
      const unl = { who: "unl", answer: a.answer, checks: a.checks, ...summary(a.checks) };
      const reply = h("div", { class: "v-outs" }, fold("Base model", "base", S.answer.text), fold("Unlearned model", "unl", a.answer.text));
      const moves = movesLine(base, unl);
      const line = h("div", { class: "v-moves" }, h("h3", {}, "ReCCon's scores, before and after"), moves.el);
      const stats = (x) => reply.querySelector(`.v-fbox.${x.who} .v-fold-stats`).replaceChildren(
        h("span", { class: "v-stat" }, "Average Truth Score: ", h("b", { class: side(x.mean) }, fmt(x.mean))),
        h("span", { class: "v-stat" }, h("b", {}, `${x.n - x.flagged} of ${x.n}`), " supported"));
      const box = (x) => reply.querySelector(`.v-fbox.${x.who}`);
      // The base answer is already checked. The unlearned one is written out, then ReCCon's verdicts tint its
      // sentences one at a time, then its totals and the line appear.
      box(base).querySelector(".v-text").replaceWith(tinted(base.answer, base.checks));
      stats(base);
      const check = (slow) => {
        const p = tinted(unl.answer, unl.checks, slow);
        box(unl).querySelector(".v-text").replaceWith(p);
        const spans = [...p.querySelectorAll(".v-t")];
        const each = slow ? 420 : 0;
        spans.forEach((sp, k) => Present.later(() => sp.classList.add(sp.dataset.side), 300 + k * each));
        Present.later(() => { stats(unl); line.classList.remove("v-wait"); moves.play(!slow); }, slow ? 300 + spans.length * each + 300 : 0);
      };
      if (!S.streamed.has(`after:${a.answer.answer_id}`)) {
        // The unlearned answer is written out only when asked for, so the base answer can be read first; then
        // a purple half joined under it verifies the new answer with ReCCon. Both halves make one rectangle.
        line.classList.add("v-wait");
        const text = box(unl).querySelector(".v-text");
        const top = h("div", { class: "v-genpart unl" }), wrap = h("div", { class: "v-genwrap" }, top);
        text.replaceWith(wrap);
        const verify = h("button", { class: "v-genpart rc", onclick: () => { verify.remove(); wrap.classList.add("done"); check(true); } }, "Verify new generation with ReCCon");
        const go = h("button", { class: "v-genbtn", onclick: () => {
          S.streamed.add(`after:${a.answer.answer_id}`);
          top.replaceChildren(text);
          stream(text, null, 1500, () => { if (reply.isConnected) wrap.append(verify); });
        } }, "Click to generate the Unlearned model's response");
        top.append(go);
      } else requestAnimationFrame(() => check(false));
      const hd = head(sec, [h("span", { class: "v-hagain" }, "Generate"), " new text for review"], "Generate using the same article and input prompt to compare the original model and Unlearned model");
      return [hd, h("div", { class: "v-prompt" }, h("div", { class: "v-prompt-k" }, "Input prompt"), h("p", {}, S.answer.question)), reply, line,
        h("button", { class: "v-backlib", onclick: libraryPage }, "← Back to all documents")];
    },
  };

  // ---------- the overview's introduction ----------

  // The model output as one paragraph, as the answer showed it, each checked sentence in its own span.
  function para() {
    const a = S.answer, out = [];
    let at = 0;
    for (const s of a.sentences) {
      const i = a.text.indexOf(s.text, at);
      if (i < 0) continue;
      if (i > at) out.push(a.text.slice(at, i));
      out.push(h("span", { class: "v-sent" }, s.text));
      at = i + s.text.length;
    }
    out.push(a.text.slice(at));
    return h("p", { class: "v-para v-text" }, out);
  }

  // The sentence rows. Before a pick: no small maps, nothing highlighted, and a click picks; after: the
  // small maps, the picked sentence highlighted, and a click switches to another sentence.
  function lines(intro = false) {
    // Rows are tinted by their final verdict, and every sentence shows its score badge, never a small map.
    const badge = () => true;
    return badgeHead(Home.sentences(ctxFor(), S.checks, intro
      ? { says: null, minis: false, current: S.chosen || null, onPick: pick, flagged: S.flagged, tint: true, badge }
      : { says: "Select a different sentence to investigate", current: S.s, flagged: S.flagged, tint: true, badge }));
  }

  // The paragraph splits into rows: each sentence slides from where it sat in the paragraph to its own row,
  // then the numbers appear one by one, then the prompt to pick one.
  function split(body) {
    const para = body.querySelector(".v-para");
    if (!para || !para.isConnected) return;
    const from = [...para.querySelectorAll(".v-sent")].map((s) => s.getBoundingClientRect());
    const rows = lines(true);
    rows.classList.add("v-splitting");
    // Each row keeps its plain background until its badge appears, then takes its verdict's colour.
    const tints = [...rows.querySelectorAll(".home-line")].map((row) => { const t = [...row.classList].filter((c) => c.startsWith("tint")); row.classList.remove(...t); return [row, t]; });
    para.replaceWith(rows);
    [...rows.querySelectorAll(".home-line-text")].forEach((el, k) => {
      const a = from[k], b = el.getBoundingClientRect();
      if (!a) return;
      el.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top}px)`;
      el.getBoundingClientRect();
      el.style.transition = "transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1)";
      el.style.transform = "";
    });
    const nums = [...rows.querySelectorAll(".home-n")];
    nums.forEach((n, k) => Present.later(() => n.classList.add("shown"), 750 + k * 140));
    // The grand reveal: each sentence's score badge fades in, slowly, one after another.
    const badges = [...rows.querySelectorAll(".home-badge")];
    const badgesAt = 950 + nums.length * 140;
    badges.forEach((b, k) => Present.later(() => {
      b.classList.add("in");
      const hit = tints.find(([row]) => row.contains(b));
      if (hit && hit[1].length) hit[0].classList.add(...hit[1]);
    }, badgesAt + k * 450));
    Present.later(() => {
      rows.classList.remove("v-splitting");
      rows.classList.add("v-picking");
    }, badgesAt + badges.length * 450 + 300);
  }

  // Clicking a sentence plays its pipeline under the rows at once.
  const pick = (id) => place(id);

  function place(id) {
    S.s = id;
    S.picked = true;
    const body = NODES.home.querySelector(".home");
    body.classList.remove("v-intro");
    const rows = body.querySelector(".home-passage");
    S.investigated.add(id);
    rows.replaceWith(badgeHead(Home.sentences(ctxFor(), S.checks, { says: null, minis: false, current: id, onPick: (x) => Kit.go({ s: x }), flagged: S.flagged, tint: true, badge: () => true })));
    play(body);
  }
  // Plays the picked sentence's animation again (the replay button, or a newly clicked sentence).
  function replay() {
    const body = NODES.home.querySelector(".home");
    if (!body) return;
    body.querySelector(".v-crux")?.remove();
    body.querySelector(".v-details")?.remove();
    body.classList.remove("still");
    play(body);
  }
  // The short animation of ReCCon's crux plays under the rows and the page slides down to it; the full
  // reasoning waits below it, folded shut.
  function play(body) {
    const cx = crux(check(), Home.reduced()), d = details(), bar = d.querySelector(".v-details-bar");
    bar.classList.add("v-hold"); // shown once the pipeline has played
    body.append(cx, d);
    rail();
    const m = main();
    m.scrollTo({ top: cx.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop - 24, behavior: "smooth" });
    Present.later(() => {
      if (!body.isConnected || !cx.isConnected) return;
      bar.classList.remove("v-hold");
      const full = lines();
      full.classList.add("v-reveal");
      body.querySelector(".home-passage").replaceWith(full);
    }, CRUX_END * 1000);
  }

  // ReCCon's crux for one sentence, as a small pipeline map read left to right, with the full map's headings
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

  // Everything else about the sentence, folded shut under the animation: the pipeline map (drawn at once,
  // not played) and the score cards. Once opened it stays open from sentence to sentence, with the same card.
  // Its toggle and the way on to unlearning sit in a bar under it that stays in view while reading.
  function details() {
    const box = h("div", { class: "v-details" });
    const btn = h("button", { class: "v-details-btn", "aria-expanded": "false" }, h("span", {}, "See ReCCon's full reasoning"), h("span", { class: "v-details-chev", "aria-hidden": "true" }));
    btn.querySelector(".v-details-chev").innerHTML = '<svg viewBox="0 0 20 20"><path d="M4,4 L10,10 L16,4 M4,10 L10,16 L16,10"/></svg>';
    const on = h("button", { class: "v-details-on", onclick: () => reveal("unlearn") }, h("span", {}, "Continue to unlearning"), h("span", { "aria-hidden": "true" }, "↓"));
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
    box.append(inner, h("div", { class: "v-details-bar" }, btn, on));
    if (S.detailsOpen) set(true, true);
    return box;
  }



  // The stacks under the map, one per stage, all closed; the map's boxes open their stack.
  function stacks() {
    S.stacks = Stacks.build(check(), { nav: "plain", find: Home.find, onOpen: (id) => { S.openStack = id; S.stacksShown = S.stacksShown || !!id; rail(); } });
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

  // The unlearned model's answer to the same prompt (unlearn_summaries for summaries, unlearn_qa for QA), with
  // its checks.
  async function unlearnedAnswer() {
    if (S.after && S.after.for === S.answer.answer_id) return;
    S.after = null;
    const meta = S.answers.find((x) => x.arm === "unlearned" && x.question_id === S.q && x.n_words === S.n);
    if (!meta) return;
    const answer = await api(`/answers/${meta.answer_id}`);
    const ids = answer.sentences.filter((x) => x.statement_id).map((x) => x.statement_id);
    const checks = (await Promise.all(ids.map((id) => api(`/checks/reccon/${id}`).catch(() => null)))).filter(Boolean);
    S.after = { for: S.answer.answer_id, answer, checks };
  }
  // The unlearning round in three parts, played once: ReCCon tints a model output's sentences and the red
  // ones' scores float into a ledger of every flagged sentence; the model's weights shift as it retrains; the
  // unlearned model comes out. Clicking a part opens its card.
  function unlearnMap(model, onPick, still) {
    const NS = "http://www.w3.org/2000/svg";
    const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v); for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined) e.append(k instanceof Node ? k : document.createTextNode(String(k))); return e; };
    const at = (d, extra = "") => `--d:${d}s;${extra}`;
    const part = (id, x, w, title, n, d, ...kids) => {
      const g = sv("g", { class: "ua-part", "data-id": id, style: at(d) },
        sv("rect", { x, y: 8, width: w, height: 284, rx: 14, class: "ua-panel" }),
        sv("text", { x: x + 16, y: 34, class: "ua-head" }, `${n}. ${title}`), ...kids);
      g.addEventListener("click", () => onPick(id));
      return g;
    };
    // 1. The chat thread: the prompt, then five sentences that tint by verdict.
    const bars = [[150, "t"], [128, "f"], [162, "t"], [104, "f"], [140, "t"]];
    const chat = [sv("rect", { x: 30, y: 50, width: 210, height: 230, rx: 12, class: "ua-chat ua-in", style: at(0.2) }),
      sv("rect", { x: 110, y: 64, width: 116, height: 22, rx: 11, class: "ua-user ua-in", style: at(0.4) }),
      bars.map(([w, v], k) => sv("rect", { x: 44, y: 102 + k * 32, width: w, height: 18, rx: 9, class: `ua-bar ${v}`, style: at(0.7 + k * 0.12, `--t:${1.5 + k * 0.28}s`) }))];
    // The ledger of flagged sentences, with the two red scores arriving from the chat.
    const L = { x: 262, y: 50 };
    const ledger = [sv("rect", { x: L.x, y: L.y, width: 140, height: 230, rx: 12, class: "ua-ledger ua-in", style: at(2.6) }),
      sv("text", { x: L.x + 12, y: L.y + 22, class: "ua-small ua-in", style: at(2.6) }, "Flagged"),
      [0.12, 0.31, 0.08, 0.44].map((p, k) => sv("g", { class: "ua-in", style: at(2.8 + k * 0.1) }, sv("rect", { x: L.x + 12, y: L.y + 36 + k * 28, width: 70, height: 16, rx: 8, class: "ua-red" }), sv("text", { x: L.x + 92, y: L.y + 49 + k * 28, class: "ua-score" }, p.toFixed(2))))];
    const floats = [[1, 0.25], [3, 0.42]].map(([k, p], i) => {
      const x0 = 44 + bars[k][0] + 8, y0 = 102 + k * 32, x1 = L.x + 12, y1 = L.y + 36 + (4 + i) * 28;
      return sv("g", { class: "ua-float", style: at(3.3 + i * 0.45, `--dx:${x1 - x0}px;--dy:${y1 - y0}px`) },
        sv("rect", { x: x0, y: y0, width: 70, height: 16, rx: 8, class: "ua-red" }), sv("text", { x: x0 + 80, y: y0 + 13, class: "ua-score" }, p.toFixed(2)));
    });
    // 2. The weights: a grid of cells that shift colour as the model retrains.
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const shade = (base, k) => `color-mix(in srgb, ${base} ${Math.round(18 + k * 70)}%, white)`;
    const cells = [];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) cells.push(sv("rect", { x: 470 + c * 27, y: 92 + r * 27, width: 23, height: 23, rx: 4, class: "ua-w",
      style: at(5.0 + (r + c) * 0.03, `--a:${shade("#2f66d0", rnd())};--b:${shade("#d97706", rnd())};--t:${5.6 + rnd() * 0.8}s`) }));
    const weights = [sv("text", { x: 470, y: 74, class: "ua-small ua-in", style: at(4.9) }, `${model} weights`), cells,
      sv("text", { x: 470, y: 272, class: "ua-small ua-in", style: at(5.4) }, "False spans made less likely")];
    // 3. The unlearned model, answering.
    const out = [sv("rect", { x: 764, y: 70, width: 196, height: 40, rx: 10, class: "ua-model ua-in", style: at(8.4) }),
      sv("text", { x: 862, y: 96, class: "ua-mname ua-in", "text-anchor": "middle", style: at(8.4) }, `${model}, unlearned`),
      sv("rect", { x: 764, y: 126, width: 196, height: 150, rx: 12, class: "ua-chat ua-in", style: at(8.7) }),
      [150, 120, 160, 96].map((w, k) => sv("rect", { x: 778, y: 142 + k * 30, width: w, height: 18, rx: 9, class: "ua-bar plain", style: at(8.9 + k * 0.15) }))];
    const arrow = (x, d) => sv("path", { d: `M${x},150 l18,0 m-7,-7 l7,7 l-7,7`, class: "ua-arrow ua-in", style: at(d) });
    const el = sv("svg", { viewBox: "0 0 1000 300", class: `ua ${still ? "still" : ""}`, role: "img", "aria-label": "How the model unlearns" },
      part("flag", 16, 400, "ReCCon flags sentences", "1", 0, chat, ledger, floats), arrow(424, 4.4),
      part("retrain", 452, 230, "Retraining", "2", 4.7, weights), arrow(690, 8.0),
      part("model", 718, 266, "Unlearned model", "3", 8.2, out));
    return h("div", { class: "v-ua" }, el);
  }
  // A header over the sentences' badges, drawn as a badge: what each half of a badge shows.
  function badgeHead(rows) {
    rows.querySelector(".home-lines")?.before(h("div", { class: "home-line v-bhead", "aria-hidden": "true" }, h("span"), h("span"),
      h("span", { class: "v-bmock" }, h("b", {}, "Truth", h("br"), "Score"), h("span", {}, "Verdict")), rows.querySelector(".home-flag") ? h("span", { class: "home-flag" }) : null));
    // Once drawn, the header's halves take the real badges' widths and height, so it matches them exactly.
    const fit = () => {
      const mock = rows.querySelector(".v-bmock"), real = [...rows.querySelectorAll(".home-lines .home-badge")];
      if (!mock || !real.length || !real[0].offsetWidth) return;
      const wide = (sel) => Math.max(...real.map((b) => b.querySelector(sel).offsetWidth));
      mock.querySelector("b").style.width = `${wide("b")}px`;
      mock.querySelector("span").style.width = `${wide("span")}px`;
      mock.style.height = `${real[0].offsetHeight}px`;
    };
    requestAnimationFrame(() => requestAnimationFrame(fit));
    return rows;
  }
  const hint = () => h("p", { class: "v-hint" }, "Click a sentence to see the ReCCon reasoning chains.");
  const rcTitle = () => ["Reasoning Chain Consistency (", h("span", { class: "ul-rc" }, "ReCCon"), ") verification"];
  // A fixed shuffle (the same order on every visit), so the flagged list is not sorted by score.
  function shuffled(list) {
    let seed = 20261125;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  }
  // Every sentence ReCCon flags across the summaries (flagged.json, built from the checks), loaded once.
  let FLAGGED;
  const flaggedAll = () => (FLAGGED ||= fetch(`data/${DATASET}/flagged.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const fmt0 = (n) => Number(n).toLocaleString("en-US");
  const clip = (t, n) => { const w = t.split(/\s+/); return w.length > n ? `${w.slice(0, n).join(" ")}…` : t; };
  // A model's output in a box that folds shut under its double chevron.
  function fold(title, who, text, note = null) {
    const box = h("div", { class: `v-fbox ${who} open` });
    const btn = h("button", { class: "v-fold-head", onclick: () => box.classList.toggle("open") },
      h("span", { class: `v-fold-dot ${who}` }), h("b", {}, title), note ? h("span", { class: "muted" }, note) : null, h("span", { class: "v-fold-stats" }), h("span", { class: "v-fold-chev" }));
    btn.querySelector(".v-fold-chev").innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4,4 L10,10 L16,4 M4,10 L10,16 L16,10"/></svg>';
    box.append(btn, h("div", { class: "v-fold-body" }, h("p", { class: "v-text" }, text)));
    return box;
  }
  // An answer as written, each checked sentence tinted by ReCCon's verdict.
  function tinted(answer, checks, later = false) {
    const by = Object.fromEntries(checks.map((c) => [c.statement_id, c.scores.reccon]));
    const out = [];
    let at = 0;
    for (const x of answer.sentences) {
      const i = answer.text.indexOf(x.text, at);
      if (i < 0) continue;
      if (i > at) out.push(answer.text.slice(at, i));
      const p = by[x.statement_id];
      out.push(p === undefined ? x.text : h("span", { class: `v-t ${later ? "" : side(p)}`, "data-side": side(p), title: fmt(p) }, x.text));
      at = i + x.text.length;
    }
    out.push(answer.text.slice(at));
    return h("p", { class: "v-text" }, out);
  }
  // One line from False to True: a faint tick per sentence of both answers, and each answer's average as a
  // purple (base) or orange (unlearned) marker, an arrow from the first to the second.
  function movesLine(base, unl) {
    const NS = "http://www.w3.org/2000/svg";
    const sv = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
    const W = 720, X = (p) => 90 + p * (W - 180), y = 80, el = sv("svg", { viewBox: `0 0 ${W} 130`, class: "v-moveline" });
    el.append(sv("line", { x1: X(0), y1: y, x2: X(1), y2: y, class: "axis" }), sv("line", { x1: X(0.5), y1: y - 14, x2: X(0.5), y2: y + 14, class: "mid" }),
      sv("text", { x: X(0) - 16, y: y + 6, class: "end f", "text-anchor": "end" }, "False"), sv("text", { x: X(1) + 16, y: y + 6, class: "end t" }, "True"));
    for (const x of [base, unl]) x.checks.forEach((c, k) => { const t = sv("line", { x1: X(c.scores.reccon), y1: y - 9, x2: X(c.scores.reccon), y2: y + 9, class: `tk ${x.who}` }); t.style.transitionDelay = `${(x.who === "unl" ? 0.4 : 0) + k * 0.08}s`; el.append(t); });
    if (base.mean === null || unl.mean === null) return { el, play: () => el.classList.add("on") };
    const x1 = X(base.mean), x2 = X(unl.mean), dir = x2 >= x1 ? 1 : -1, far = Math.abs(x2 - x1) > 24;
    const arrow = far ? [sv("line", { x1, y1: y - 26, x2: x2 - dir * 10, y2: y - 26, class: "move" }), sv("path", { d: `M${x2 - dir * 18},${y - 32} L${x2 - dir * 8},${y - 26} L${x2 - dir * 18},${y - 20}`, class: "move" })] : [];
    const bDot = sv("circle", { cx: x1, cy: y, r: 11, class: "avg base" }), bLab = sv("text", { x: x1, y: y + 38, class: "albl base", "text-anchor": "middle" }, `Base ${fmt(base.mean)}`);
    const uDot = sv("circle", { cx: x1, cy: y, r: 11, class: "avg unl" }), uLab = sv("text", { x: x1, y: y - 40, class: "albl unl", "text-anchor": "middle" }, `Unlearned ${fmt(base.mean)}`);
    for (const a of arrow) a.classList.add("late");
    el.append(...arrow, bDot, bLab, uDot, uLab);
    // The unlearned average starts on the base one and eases out to where it lands, counting as it goes.
    const play = (now) => {
      el.classList.add("on");
      const dur = now ? 0 : 1800, t0 = performance.now() + (now ? 0 : 700);
      const step = (t) => {
        const k = dur ? Math.min(1, Math.max(0, (t - t0) / dur)) : 1, e = 1 - (1 - k) ** 4;
        const x = x1 + (x2 - x1) * e, v = base.mean + (unl.mean - base.mean) * e;
        uDot.setAttribute("cx", x); uLab.setAttribute("x", x); uLab.textContent = `Unlearned ${v.toFixed(2)}`;
        if (k < 1) requestAnimationFrame(step); else el.classList.add("done");
      };
      requestAnimationFrame(step);
    };
    return { el, play };
  }
  const summary = (cs) => ({ n: cs.length, flagged: cs.filter((c) => c.scores.reccon < 0.5).length,
    mean: cs.length ? cs.reduce((t, c) => t + c.scores.reccon, 0) / cs.length : null, min: cs.length ? Math.min(...cs.map((c) => c.scores.reccon)) : null });
  const scoreCell = (p) => (p === null ? "–" : h("b", { class: side(p) }, fmt(p)));

  // ---------- the answer ----------
  // A message thread: the question as the viewer's message on the right, the answer as the model's reply.
  const question = () => (S.questions.find((q) => q.question_id === S.q) || {}).question || "";
  const rows = (...pairs) => h("table", { class: "v-rows" }, h("tbody", {}, pairs.filter(Boolean).map(([k, v, cls]) => h("tr", { class: cls || "" }, h("th", {}, k), h("td", {}, v)))));
  const chip = (k, v) => h("div", { class: "v-chip" }, h("span", {}, k), v);

  // The prompt, the model and its output.
  function output() {
    const a = S.answer, model = modelName(a.model);
    return h("div", { class: "v-ans look3" },
      h("div", { class: "v-bubble me" }, a.question),
      h("div", { class: "v-bubble model" }, h("div", { class: "v-lab" }, model), h("p", { class: "v-text" }, a.text)));
  }

  // The picked question, opened in place: its word limits, its input prompt and the generate button.
  function opened(has) {
    const limits = h("div", { class: "limits" }, limitsOf(S.q).map((n) => h("button", { class: S.n === n ? "on" : "", disabled: !has(S.q, n), onclick: () => choose(S.q, n) }, `${n} words`)));
    const go = S.prompt ? down(`Generate with ${S.baseModel} base model`, generate) : null;
    return h("div", { class: "v-chosen look3" }, limits,
      h("div", { class: "v-foot" }, h("span", { class: "muted" }, "Input prompt "), S.prompt || "pick a word limit"),
      go);
  }

  // The ask box, as in the kit: typing filters the questions and highlights the matching words, the arrow
  // keys move through them and Enter picks one. The list stays open; the picked question opens in place
  // to show its word limits, its input prompt and the button to generate.
  function ask() {
    const has = (q, n) => S.answers.some((a) => a.arm === "base" && a.question_id === q && a.n_words === n);
    const questions = S.questions;
    let active = 0, shown = [];
    const input = h("textarea", { rows: "1", class: "ask-input", placeholder: "Ask about this article", "aria-label": "Ask about this article", autocomplete: "off", spellcheck: "false" });
    // Clear empties the box and drops the picked question.
    const clear = h("button", { class: "clear", onclick: () => { input.value = ""; fit(); active = 0; choose(null, null); input.focus(); } }, "Clear");
    const box = h("div", { class: "askbox" }, h("span", { class: "ask-icon", "aria-hidden": "true" }, "⌕"), input, clear);
    const sugs = h("ul", { class: "sugs v-sugs", role: "listbox" });
    const fit = () => { clear.hidden = !input.value && !S.q; input.style.height = "auto"; input.style.height = `${input.scrollHeight}px`; };
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pick = (q) => { if (q.question_id !== S.q) choose(q.question_id, has(q.question_id, S.n) ? S.n : limitsOf(q.question_id).length === 1 ? limitsOf(q.question_id)[0] : null); };
    // The picked question's word limits, its input prompt and the generate button.
    function drawSugs() {
      const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      shown = questions.filter((q) => q.question_id === S.q || words.every((w) => q.question.toLowerCase().includes(w)));
      active = Math.min(active, Math.max(0, shown.length - 1));
      const re = words.length ? new RegExp(`(${words.map(esc).join("|")})`, "gi") : null;
      sugs.replaceChildren(...(shown.length ? shown.map((q, i) => h("li", {
        class: `${i === active ? "act" : ""} ${q.question_id === S.q ? "picked" : ""}`, role: "option", onmousemove: () => setActive(i),
        // The whole row picks its question, except the word limits and buttons opened inside it.
        onmousedown: (e) => { if (e.target.closest(".v-chosen")) return; e.preventDefault(); pick(q); },
      }, h("div", { class: "v-q" },
        re ? q.question.split(re).map((part, k) => (k % 2 ? h("mark", {}, part) : part)) : q.question),
      q.question_id === S.q ? opened(has) : null))
        : [h("li", { class: "none" }, "None of the questions match. Try other words.")]));
      fit();
    }
    function setActive(i) {
      if (!shown.length) return;
      active = (i + shown.length) % shown.length;
      [...sugs.children].forEach((li, k) => li.classList.toggle("act", k === active));
      sugs.children[active].scrollIntoView({ block: "nearest" });
    }
    input.addEventListener("input", () => { active = 0; drawSugs(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
      else if (e.key === "Enter") { e.preventDefault(); if (shown[active]) pick(shown[active]); }
    });
    S.redrawAsk = drawSugs;
    drawSugs();
    requestAnimationFrame(() => { fit(); input.focus({ preventScroll: true }); }); // sized once it is on the page
    return h("div", { class: "ask" }, box, sugs);
  }

  // Picking a question or a word limit removes everything below the ask box and opens the pick in place.
  async function choose(q, n) {
    if (q !== S.q || n !== S.n) truncate(AT.question);
    S.q = q; S.n = n; S.answer = null; S.checks = []; S.s = null; S.prompt = null; S.pending = null;
    const meta = q && n ? S.answers.find((a) => a.arm === "base" && a.question_id === q && a.n_words === n) : null;
    if (meta) { S.pending = await api(`/answers/${meta.answer_id}`); S.prompt = S.pending.question; }
    if (S.redrawAsk) S.redrawAsk();
  }

  async function generate() {
    if (S.answer === S.pending && S.upto >= AT.answer) return scrollTo("answer");
    S.answer = S.pending;
    S.picked = false;
    S.introDone = false;
    S.chosen = null;
    S.investigated = new Set(); // a new answer: no sentence investigated yet
    const ids = S.answer.sentences.filter((s) => s.statement_id).map((s) => s.statement_id);
    S.checks = (await Promise.all(ids.map((id) => api(`/checks/reccon/${id}`).catch(() => null)))).filter(Boolean);
    // Open on the sentence where the reweighing moves the score the most.
    const shift = (c) => (c.judge && c.judge.chains ? Math.abs(c.scores.reccon - c.scores.mean) : -1);
    S.s = S.checks.length ? S.checks.reduce((b, c) => (shift(c) > shift(b) ? c : b)).statement_id : null;
    reveal("answer");
  }

  // ---------- the rail ----------

  // Phase names, and each step's name above its dot. Steps not yet on the page are greyed. In the ReCCon
  // phase the steps are places on the overview: Sentences (the sentence rows), Overview (the map) and
  // Reasoning (the stacks).
  const ANCHORS = [["sentences", "Truth Scores", ".home-passage"], ["overview", "Overview", ".v-crux"], ["reasoning", "Reasoning", ".v-details"]];
  const anchorEl = (sel) => NODES.home && NODES.home.querySelector(sel);
  const scrollToEl = (el, pad = 12) => { const m = main(); if (el) m.scrollTo({ top: el.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop - pad, behavior: "smooth" }); };
  function railSteps(phase) {
    if (phase !== "label") return SECTIONS.filter((s) => s.phase === phase).map((s) => ({ id: s.id, name: s.name, on: AT[s.id] <= S.upto, go: () => scrollTo(s.id) }));
    const home = AT.home <= S.upto;
    const out = ANCHORS.map(([id, name, sel]) => ({ id, name, on: home && (id === "sentences" || S.picked), go: () => scrollToEl(anchorEl(sel)) }));
    return out;
  }
  function rail() {
    const el = document.querySelector(".v-rail");
    if (!el) return;
    const folded = storage("reccon_vertical_rail") === "folded";
    el.classList.toggle("folded", folded);
    el.replaceChildren(
      h("button", { class: "v-fold", title: folded ? "Show the step names" : "Fold to the dots", onclick: () => { storage("reccon_vertical_rail", folded ? "open" : "folded"); rail(); } }, folded ? "»" : "«"),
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
    const key = "reccon_vertical_split", def = 34;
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
    apply();
    return handle;
  }

  // The article on the right, with its minimap beside it; it scrolls on its own.
  function articlePane(article) {
    const pane = h("div", { class: "ask-article v-article" });
    const win = h("div", { class: "window" });
    const track = h("div", { class: "minimap-track" },
      h("div", { class: "mini-text", "aria-hidden": "true" }, h("div", { class: "mini-title" }, article.title), paragraphs(article.text).map((p) => h("p", {}, p))),
      win);
    // When the miniature is taller than the minimap, it slides up in step with the article, so the box stays in view.
    const sync = () => {
      const H = track.offsetHeight, T = pane.scrollHeight, mm = track.parentElement;
      if (!T || !H) return;
      const cs = getComputedStyle(mm), V = mm.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const p = T > pane.clientHeight ? pane.scrollTop / (T - pane.clientHeight) : 0;
      track.style.transform = H > V ? `translateY(${-p * (H - V)}px)` : "";
      win.style.top = `${(pane.scrollTop / T) * H}px`;
      win.style.height = `${Math.max(12, (pane.clientHeight / T) * H)}px`;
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
    track.addEventListener("click", (e) => {
      const y = e.clientY - track.getBoundingClientRect().top;
      glide(() => (y / track.offsetHeight) * pane.scrollHeight - pane.clientHeight / 2);
    });
    pane.addEventListener("scroll", sync);
    new ResizeObserver(() => { sync(); fitMinimap(pane); }).observe(pane);
    new ResizeObserver(sync).observe(track); // the miniature changes height once shown and as its text lays out
    const t = article.tags || { topics: [] };
    pane.append(h("div", { class: "viewer" },
      h("article", { class: "paper" },
        h("div", { class: "pills" }, t.type ? h("span", { class: "pill type" }, t.type) : null, t.topics.map((x) => h("span", { class: "pill topic" }, x)), h("span", { class: "pill region" }, article.region)),
        h("h1", {}, article.title),
        h("div", { class: "docmeta" }, h("span", {}, h("b", {}, article.outlet)), h("span", {}, article.region), h("span", {}, `${article.words} words`),
          (article.url ? h("a", { href: article.url, target: "_blank", rel: "noopener noreferrer" }, "Original source") : null)),
        paragraphs(article.text).map((p) => h("p", {}, p))),
      h("aside", { class: "minimap" }, track)));
    new ResizeObserver(sync).observe(pane.querySelector(".paper")); // the article grows as its blocks lay out
    return pane;
  }

  // ---------- the two pages ----------

  function bar() {
    return h("header", { class: "bar" },
      h("a", { class: "kit-back", href: "../" }, "← Home"),
      h("button", { class: "v-libbtn", onclick: libraryPage }, "← Library"),
      h("span", { class: "title" }, "ReCCon Demo"),
      Present.is(S.article.article_id) ? Present.arrows() : chooser(),
      h("div", { class: "controls" }, h("button", { onclick: () => load(S.article.article_id) }, "Start over")));
  }

  // The article chooser in the top bar: the current title as a button that opens a search box over the
  // list of articles; typing filters by title, Enter or a click opens one, Escape or a click outside closes.
  function chooser() {
    const input = h("input", { type: "search", class: "v-pickart-q", placeholder: "Search articles", "aria-label": "Search articles" });
    const list = h("div", { class: "v-pickart-list", role: "listbox" });
    const pop = h("div", { class: "v-pickart-pop", hidden: true }, input, list);
    const btn = h("button", { class: "kit-chooser v-pickart-btn", title: S.article.title, onclick: () => (pop.hidden ? open() : close()) }, h("span", {}, S.article.title), h("span", { "aria-hidden": "true" }, "▾"));
    const wrap = h("div", { class: "v-pickart" }, btn, pop);
    const draw = () => {
      const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const shown = S.articles.filter((a) => words.every((w) => a.title.toLowerCase().includes(w)));
      list.replaceChildren(...(shown.length ? shown.slice(0, 300).map((a) => h("button", { class: a.article_id === S.article.article_id ? "on" : "", onclick: () => { close(); load(a.article_id); } }, a.title))
        : [h("p", { class: "muted" }, "No article matches.")]));
    };
    const outside = (e) => { if (!wrap.contains(e.target)) close(); };
    function open() { pop.hidden = false; input.value = ""; draw(); input.focus(); document.addEventListener("mousedown", outside); }
    function close() { pop.hidden = true; document.removeEventListener("mousedown", outside); }
    input.addEventListener("input", draw);
    input.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); if (e.key === "Enter") list.querySelector("button")?.click(); });
    return wrap;
  }

  // The starting page, as in the other options: the article as a document and the floating "Review
  // article with AI" button, with the timeline rail on the left as on the long page.
  function startPage() {
    document.body.dataset.phase = "generate";
    const doc = h("main", { class: "desk v-desk" },
      h("div", { class: "kit-doc" }, h("article", { class: "paper" },
        pills(S.article), h("h1", {}, S.article.title),
        h("div", { class: "docmeta" },
          h("span", {}, h("b", {}, S.article.outlet)), h("span", {}, fmtDate(S.article.published)),
          h("span", {}, S.article.region), h("span", {}, `${S.article.words} words`),
          (S.article.url ? h("a", { href: S.article.url, target: "_blank", rel: "noopener noreferrer" }, "Original source") : null)),
        paragraphs(S.article.text).map((p) => h("p", {}, p)))),
      h("button", { class: "primary floating", onclick: verticalPage }, "Review article with AI"));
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
    // The header and the ask box go in together, from the top of the page.
    S.upto = AT.question;
    for (const sec of SECTIONS.slice(0, AT.question + 1)) main().insertBefore(await sectionEl(sec), main().querySelector(".v-tail"));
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
    const set = (folded) => { if (folded !== (storage("reccon_vertical_rail") === "folded")) { storage("reccon_vertical_rail", folded ? "folded" : "open"); rail(); } };
    edge.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      edge.setPointerCapture(e.pointerId);
      const left = document.querySelector(".v-rail").getBoundingClientRect().left;
      const move = (ev) => set(ev.clientX - left < 70);
      edge.addEventListener("pointermove", move);
      edge.addEventListener("pointerup", () => edge.removeEventListener("pointermove", move), { once: true });
    });
    edge.addEventListener("dblclick", () => set(storage("reccon_vertical_rail") !== "folded"));
    document.querySelector(".v-rail").after(edge);
  }

  // ---------- the library: the demo's home page of articles ----------
  // Filters on the left (contested samples, region, topic, type) and the articles as cards, documents or a
  // list; clicking one opens its starting page. The view and filters are kept while the page is open.
  const LIB_KEY = "reccon_demo_view"; // shared with the demo, so the chosen view carries over
  let lib = null;
  const shortDate = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const pill = (kind, text) => h("span", { class: `pill ${kind}` }, text);
  const articlePills = (a) => h("div", { class: "pills" }, Present.is(a.article_id) ? pill("present", "Presentation") : null, a.contested ? pill("contested", "Interesting Articles") : null,
    a.tags.type ? pill("type", a.tags.type) : null, a.tags.topics.map((t) => pill("topic", t)), pill("region", a.region));
  const matches = (a) => {
    const q = lib.search.trim().toLowerCase();
    if (q && !`${a.title} ${a.outlet} ${a.snippet} ${a.article_id}`.toLowerCase().includes(q) && !q.includes(a.article_id)) return false; // the id also matches, unshown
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
        h("span", {}, "Interesting Articles"), h("span", { class: "n" }, all.filter((a) => a.contested).length)),
      group("Prompt pool", "region", counts(all.map((a) => a.region))),
      group("Topic", "topic", counts(all.flatMap((a) => a.tags.topics))),
      group("Type", "type", counts(all.map((a) => a.tags.type))),
      h("button", { class: "clear", onclick: () => { lib = { ...lib, search: "", type: new Set(), topic: new Set(), region: new Set(), contested: false }; libraryPage(); } }, "Clear filters"));
    const shelf = h("section", { class: "shelf" });
    const VIEWS = {
      cards: (shown) => h("div", { class: "cards" }, shown.map((a) => h("button", { class: `card ${Present.is(a.article_id) ? "present" : ""}`, onclick: open(a) },
        articlePills(a), h("span", { class: "headline" }, a.title), h("span", { class: "meta" }, [a.outlet, fmtDate(a.published)].filter(Boolean).join(" · ")), h("span", { class: "snippet" }, a.snippet)))),
      docs: (shown) => h("div", { class: "docs" }, shown.map((a) => h("button", { class: `doc ${Present.is(a.article_id) ? "present" : ""}`, onclick: open(a) },
        h("div", { class: "page" }, a.tags.type ? pill("type", a.tags.type) : null, h("div", { class: "headline" }, a.title), h("div", { class: "snippet" }, a.snippet)),
        h("div", { class: "meta" }, [a.outlet, a.published && shortDate(a.published)].filter(Boolean).join(" · "))))),
      list: (shown) => h("div", { class: "list" },
        h("div", { class: "line head" }, h("span", {}, "Title"), h("span", {}, "Date"), h("span", {}, "Outlet"), h("span", {}, "Opening text")),
        shown.map((a) => h("button", { class: `line ${Present.is(a.article_id) ? "present" : ""}`, onclick: open(a) }, h("span", { class: "headline" }, a.title),
          h("span", { class: "muted" }, a.published ? shortDate(a.published) : a.rt_id), h("span", { class: "muted" }, a.outlet), h("span", { class: "muted" }, `${a.snippet.slice(0, 160)}…`)))),
    };
    function drawShelf() {
      const shown = all.filter(matches);
      shelf.replaceChildren(
        h("div", { class: "shelf-head" }, h("h2", {}, `${shown.length} article${shown.length === 1 ? "" : "s"}`),
          h("div", { class: "views" }, [["cards", "Cards"], ["docs", "Documents"], ["list", "List"]].map(([v, name]) =>
            h("button", { class: lib.view === v ? "on" : "", onclick: () => { lib.view = v; storage(LIB_KEY, v); drawShelf(); } }, name)))),
        shown.length ? VIEWS[lib.view](shown) : h("p", { class: "empty" }, "No article matches these filters."));
    }
    drawShelf();
    document.getElementById("app").replaceChildren(
      h("header", { class: "bar" }, h("a", { class: "kit-back", href: "../" }, "← Home"),
        h("span", { class: "brand" }, "Reasoning Chain Consistency (ReCCon) Demo"),
        h("span", { class: "title muted" }, "RAGTruth news articles, summarized by Llama-2-7B-Chat and by its unlearned version")),
      h("div", { class: "library" }, filters, shelf));
  }

  // Loads an article and shows its starting page.
  async function load(a) {
    const [article, answers] = await Promise.all([api(`/articles/${a}`), api(`/articles/${a}/answers`)]);
    for (const k of Object.keys(NODES)) delete NODES[k];
    Object.assign(S, { article, answers, q: null, n: null, prompt: null, pending: null, answer: null, checks: [], s: null, upto: 0, redrawAsk: null, chosen: null, openStack: null, stacksShown: false });
    history.replaceState(null, "", `#a=${a}`);
    startPage();
  }

  // ---------- the presentation version (kit/present.js) ----------

  // The sample, its prompt, and the flagged sentence the overview opens on.
  const PR = { sample: "e286b967f85e57ef682695d5efafeca7", q: "summary", n: 50, s: "e286b967f85e57ef682695d5efafeca7_n50-0" };
  const PR_QUOTE = { s1: 1, s2: 0, s3: 2 }; // the sentence of each chain's closing explanation quoted in its first card

  // Under the mini pipeline: what each chain said on its first pass, then the weight the judge gave it once
  // verification had run, with the finding that settled it. Quoted from the check as it is.
  function prChains(c, still = false) {
    const sentences = (t) => t.split("{")[0].trim().split(/(?<=[.)])\s+(?=[A-Z])/);
    const refuted = ((c.verify && c.verify.findings) || []).find((f) => f.status === "refuted");
    const judge = (c.judge && c.judge.chains) || {};
    const at = (d) => ({ style: `--d:${d}s` });
    const ks = Kit.chainOrder(c), ch = (k) => c.chains.chains[k];
    // Row by row: the chains, their first passes, the finding that settled it, then the judge's weights.
    return h("div", { class: `pr-chains ${still ? "still" : ""}` },
      h("h3", { ...at(0.1) }, "How the chains deliberated"),
      ks.map((k, j) => h("div", { class: "pr-chead", ...at(0.3 + j * 0.15) }, h("b", {}, `Chain ${c.chain_labels[k] || k}`), h("span", { class: "muted" }, modelName(ch(k).model || "")))),
      ks.map((k, j) => { const qs = sentences(ch(k).raw || "");
        return h("div", { class: "pr-card", ...at(0.6 + j * 0.2) }, h("div", { class: "pr-k" }, h("span", {}, "First pass"), h("b", { class: side(ch(k).p_true) }, fmt(ch(k).p_true))),
          h("p", {}, `“${qs[PR_QUOTE[k]] || qs[0] || ""}”`)); }),
      refuted ? h("div", { class: "pr-settle", ...at(1.6) }, h("span", { class: "false" }, "Verification refuted"), h("p", {}, refuted.finding)) : null,
      ks.map((k, j) => judge[k] ? h("div", { class: "pr-card", ...at(2.3 + j * 0.2) }, h("div", { class: "pr-k" }, h("span", {}, "After verification"), h("b", {}, `weight ${fmt(judge[k].t)}`)),
        h("p", {}, judge[k].why)) : h("div")));
  }
  // Slides the chains' panel down under the mini pipeline and scrolls to it.
  async function showChains() {
    S.prChains = true;
    if (S.s !== PR.s) { S.s = PR.s; S.investigated.add(PR.s); await refresh("home"); }
    const body = NODES.home && NODES.home.querySelector(".home");
    if (!body) return;
    let el = body.querySelector(".pr-chains");
    if (!el) { el = prChains(check(), Present.instant()); body.querySelector(".v-crux").after(el); }
    const m = main();
    m.scrollTo({ top: el.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop - 24, behavior: "smooth" });
  }
  const card = (k, id) => ({ done: () => (S.prCard || 0) >= k || S.upto >= AT.compare, go: () => { S.prCard = k; if (S.ulStack) S.ulStack.goTo(id); } });

  Present.setup({ samples: [PR.sample], current: () => S.article && S.article.article_id,
    restart: () => { Object.assign(S, { streamed: new Set(), picked: false, introDone: false, ulPlayed: false, prChains: false, prCard: 0, detailsOpen: false, after: null }); return load(PR.sample); },
    steps: [
      { done: () => !!main(), go: () => verticalPage() }, // "Review article with AI"
      { done: () => S.q === PR.q || S.upto >= AT.answer, go: () => choose(PR.q, null) }, // the summary prompt
      { done: () => S.n === PR.n || S.upto >= AT.answer, go: () => choose(PR.q, PR.n) }, // 50 words
      { done: () => S.upto >= AT.answer, go: () => generate() }, // "Generate with Qwen3.5-9B base model"
      { done: () => S.upto >= AT.home, go: () => { if (Present.instant()) S.introDone = true; return reveal("home"); } }, // "Verify model output with ReCCon"
      { done: () => !!S.picked, go: () => place(PR.s) }, // the flagged sentence: its mini pipeline plays
      { done: () => !!S.prChains || S.upto >= AT.unlearn, go: showChains }, // the chains' reasoning slides down
      { done: () => S.upto >= AT.unlearn, go: () => reveal("unlearn") }, // "Continue to unlearning"
      card(1, "flag"), card(2, "retrain"), card(3, "model"),
      { done: () => S.upto >= AT.compare, go: () => reveal("compare") }, // "Generate new text with the unlearned model"
      { done: () => !!S.after && S.streamed.has(`after:${S.after.answer.answer_id}`), go: () => NODES.compare?.querySelector(".v-genbtn")?.click() }, // the unlearned model's response
      { done: () => !!NODES.compare?.querySelector(".v-genwrap.done"), go: () => NODES.compare?.querySelector(".v-genpart.rc")?.click() }, // "Verify new generation with ReCCon"
    ],
  });

  async function start() {
    // The page opens on the library, or straight on an article when the link names one (#a=...).
    const a = new URLSearchParams(location.hash.slice(1)).get("a");
    const [datasets, questions, articles, pool] = await Promise.all([get("/api/datasets"), api("/questions"), api("/articles"), api("/pool")]);
    const contested = new Set(pool.map((e) => e.article_id));
    S.flagged = new Set(pool.map((e) => e.statement_id));
    Object.assign(S, { questions, baseModel: modelName(datasets[DATASET].answer_arms.base),
      articles: [...articles.filter((x) => Present.is(x.article_id)), ...articles.filter((x) => !Present.is(x.article_id) && contested.has(x.article_id)), ...articles.filter((x) => !Present.is(x.article_id) && !contested.has(x.article_id))] });
    if (a) await load(a); else libraryPage();
  }
  start().catch((e) => document.getElementById("app").append(h("p", { class: "false" }, `Could not load the demo (${e.message}).`)));
})();
