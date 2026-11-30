// The shared kit for every pipeline option. It reads real data from the demo's backend and runs the
// whole click-through: article, Summarize (the ask box), answer, the option's five ReCCon steps, then
// Unlearn and Compare. An option only supplies its own design for the ReCCon steps:
//
//   Kit.start({ name: "My option", verify: [ { render(ctx) { ... } }, ... five steps ... ] });
//
// Each verify step's render(ctx) returns the step's body (a Node, an array of Nodes, or a Promise of
// one), or { controls, body } to put its own controls in the step head. See ../README.md.

(() => {
  // ---------- helpers ----------

  // Builds an element; strings become text nodes, so nothing from the data is parsed as HTML.
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v === null || v === undefined) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "disabled") el.disabled = true;
      else if (k === "style") el.style.cssText = v;
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : String(kid));
    }
    return el;
  }

  const cache = new Map();
  async function get(path) {
    if (cache.has(path)) return cache.get(path);
    // static site: /api/datasets/<rest> is data/<rest>.json beside the page
    const r = await fetch(`data/${path === "/api/datasets" ? "datasets" : path.replace(/^\/api\/datasets\//, "")}.json`);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    const body = await r.json();
    cache.set(path, body);
    return body;
  }

  const fmt = (p) => (p === null || p === undefined ? "–" : Number(p).toFixed(2));
  const side = (p) => (p >= 0.5 ? "true" : "false");
  const modelName = (m) => (m || "").split("/").pop();
  const fmtDate = (d) => !d ? "" : new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const VERDICT = { supported: "Supported", refuted: "Refuted", unsettled: "Unsettled" };
  const SIDE = { supported: "true", refuted: "false" };
  const LIMITS = [50, 75, 100];
  const LOADING_MS = 200;
  const RUN_MS = 700; // how long a ReCCon step's "working" moment shows; its results are precomputed

  function storage(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, value);
    } catch { return null; }
  }

  function placeholder(title, text) {
    return h("div", { class: "placeholder" }, h("span", { class: "ph-label" }, "PLACEHOLDER"), h("strong", {}, title), text ? h("p", {}, text) : null);
  }

  // Chains are named by the letters stage 5 used, so its reasons read correctly, and shown in that order.
  const label = (check, c) => `Chain ${check.chain_labels[c] || c}`;
  const chainOrder = (check) =>
    Object.keys(check.chains.chains).sort((a, b) => (check.chain_labels[a] || a).localeCompare(check.chain_labels[b] || b));
  const chainExplanation = (raw) => (raw || "").replace(/\{[^{}]*"p_true"[^{}]*\}\s*$/, "").trim();

  // Words of b that are not in a, by longest common subsequence; the added words come back as <ins>.
  function wordDiff(a, b) {
    const x = a.split(/\s+/), y = b.split(/\s+/);
    const L = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = [];
    let i = 0, j = 0;
    while (j < y.length) {
      if (i < x.length && x[i] === y[j]) { out.push(y[j]); i++; j++; }
      else if (i < x.length && L[i + 1][j] >= L[i][j + 1]) i++;
      else { out.push(h("ins", {}, y[j])); j++; }
    }
    return out.flatMap((w, k) => (k ? [" ", w] : [w]));
  }

  // The source text has no paragraph breaks; group sentences so it reads like an article.
  function paragraphs(text) {
    const out = [];
    for (const line of text.split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
      let cur = "";
      for (const s of line.split(/(?<=[.!?]["”’)]?)\s+(?=["“‘(]?[A-Z0-9])/)) {
        cur = cur ? `${cur} ${s}` : s;
        if (cur.length > 420) { out.push(cur); cur = ""; }
      }
      if (cur) out.push(cur);
    }
    return out;
  }

  // ---------- the steps ----------

  const GENERATE = [
    { id: "article", name: "Article" },
    { id: "question", name: "Summarize" },
    { id: "answer", name: "Answer" },
  ];
  const VERIFY_DEFAULTS = [
    // Each ReCCon step's task runs on its own page ("run"); only then does the arrow to the next step appear.
    { id: "judge", name: "Select Judge", title: "Step 1: Select ReCCon's Judge Model", next: "Begin ReCCon Verification" },
    { id: "decontext", name: "Rewrite", title: "Step 2: Rewrite", next: "Continue to First pass", strong: true,
      run: ["Rewrite statements for processing", "Rewriting statements…"],
      lead: "ReCCon verifies a single sentence at a time. Click to simulate decontextualization pipeline" },
    { id: "first", name: "First pass", title: "Step 3: First pass", next: "Continue to Second pass",
      run: ["Run the first pass", "Running three chains…"],
      lead: "Three chains read the article and each judge, independently, how likely the statement is to be true." },
    { id: "second", name: "Second pass", title: "Step 4: Second pass", next: "Continue to Reweigh",
      run: ["Run the second pass", "Checking the disputed points against the article…"],
      lead: "ReCCon finds where the chains disagree, turns each point into a question, and checks it against the article." },
    { id: "final", name: "Reweigh", title: "Step 5: Reweigh and answer", next: "Continue to unlearning",
      run: ["Reweigh the chains", "Reweighing the chains…"],
      lead: "ReCCon weighs each chain by how well its reasoning holds up against the second pass, then gives its answer." },
  ];
  const AFTER = [
    { id: "unlearn", name: "Unlearn", phase: "train", title: "Unlearn", next: "Generate again",
      lead: "Sentences ReCCon does not support become the targets the model is trained to unlearn." },
    { id: "compare", name: "Compare", phase: "again", title: "Generate again",
      lead: "The same question, asked of the base model and of the model after unlearning." },
  ];
  const PHASES = [["generate", "Generate"], ["label", "Verify with ReCCon"], ["train", "Train"], ["again", "Generate again"]];

  let OPT = null, STEPS = [], AT = {};
  const state = { dataset: null, baseModel: "", questions: [], articles: [], pool: [], here: null };
  const api = (path) => get(`/api/datasets/${state.dataset}${path}`);

  // ---------- routes: #a=<article>&step=..&q=..&n=..&s=..&doc=1 ----------

  function route() {
    const p = new URLSearchParams(location.hash.slice(1));
    return {
      a: p.get("a") || OPT.article || state.pool[0]?.article_id,
      step: AT[p.get("step")] !== undefined ? p.get("step") : "article",
      q: p.get("q"), n: p.get("n") ? Number(p.get("n")) : null, s: p.get("s"), doc: p.get("doc") === "1",
      rw: p.get("rw") === "1", // a sentence has been picked in step 2
      ran: (p.get("ran") || "").split(",").filter(Boolean), // the ReCCon steps run so far in this pass
      open: p.get("open") === "1", // with a home page: the viewer has gone on into the ReCCon steps
    };
  }
  function go(patch) {
    const r = { ...route(), ...patch };
    const p = new URLSearchParams();
    for (const k of ["a", "step", "q", "n", "s"]) if (r[k]) p.set(k, r[k]);
    if (r.rw) p.set("rw", "1");
    if (r.ran && r.ran.length) p.set("ran", r.ran.join(","));
    if (r.doc) p.set("doc", "1");
    // Going on past the home page shows the ReCCon steps in the timeline; starting a new question hides them.
    if (AT.home !== undefined && AT[r.step] > AT.home && STEPS[AT[r.step]].phase === "label") r.open = true;
    if (r.step === "article" || r.step === "question") r.open = false;
    if (r.open) p.set("open", "1");
    location.hash = p.toString();
  }

  // ---------- pieces ----------

  function pills(article) {
    const t = article.tags || { topics: [] };
    return h("div", { class: "pills" },
      t.type ? h("span", { class: "pill type" }, t.type) : null,
      t.topics.map((x) => h("span", { class: "pill topic" }, x)),
      h("span", { class: "pill region" }, article.region));
  }

  function paperView(article) {
    return h("article", { class: "paper" },
      pills(article),
      h("h1", {}, article.title),
      h("div", { class: "docmeta" },
        h("span", {}, h("b", {}, article.outlet)), h("span", {}, fmtDate(article.published)),
        h("span", {}, article.region), h("span", {}, `${article.words} words`),
        (article.url ? h("a", { href: article.url, target: "_blank", rel: "noopener noreferrer" }, "Original source") : null)),
      paragraphs(article.text).map((p) => h("p", {}, p)));
  }

  // The minimap scales with the article pane's share of the window, text and all, like a PDF viewer's
  // sidebar: hidden at the default third, growing as the pane is dragged wider, full size past about half.
  function fitMinimap(pane) {
    const work = pane.parentElement;
    if (!work || !work.clientWidth) return;
    const share = pane.clientWidth / work.clientWidth;
    const t = Math.max(0, Math.min(1, (share - 0.37) / 0.2));
    const w = Math.round(176 * t);
    const on = w >= 40; // it shrinks to under a quarter of its size before it goes
    pane.classList.toggle("with-minimap", on);
    pane.style.setProperty("--mmw", `${on ? w : 0}px`);
    pane.style.setProperty("--mms", String(on ? w / 176 : 0));
  }

  // The article pane beside the steps. Its minimap (the article in tiny type, with a box over what is on
  // screen) appears only once the pane is dragged wide enough.
  function articlePane(article) {
    const pane = h("div", { class: "ask-article" });
    const win = h("div", { class: "window" });
    const track = h("div", { class: "minimap-track" },
      h("div", { class: "mini-text", "aria-hidden": "true" },
        h("div", { class: "mini-title" }, article.title),
        paragraphs(article.text).map((p) => h("p", {}, p))),
      win);
    const sync = () => {
      const H = track.scrollHeight, S = pane.scrollHeight;
      if (!S) return;
      win.style.top = `${(pane.scrollTop / S) * H}px`;
      win.style.height = `${Math.max(12, (pane.clientHeight / S) * H)}px`;
    };
    track.addEventListener("click", (e) => {
      const y = e.clientY - track.getBoundingClientRect().top;
      pane.scrollTo({ top: (y / track.scrollHeight) * pane.scrollHeight - pane.clientHeight / 2, behavior: "smooth" });
    });
    pane.addEventListener("scroll", sync);
    new ResizeObserver(() => { sync(); fitMinimap(pane); }).observe(pane);
    pane.append(h("div", { class: "viewer" }, paperView(article), h("aside", { class: "minimap" }, track)));
    return pane;
  }

  // Marks a quote from the findings in the article pane, by exact match only, and scrolls to it.
  function markArticle(text) {
    const pane = document.querySelector(".ask-article");
    if (!pane || !text) return false;
    for (const m of pane.querySelectorAll("mark.kit-quote")) m.replaceWith(m.textContent);
    for (const p of pane.querySelectorAll(".paper p")) {
      const i = p.textContent.indexOf(text);
      if (i < 0) continue;
      const t = p.textContent;
      p.replaceChildren(t.slice(0, i), h("mark", { class: "kit-quote" }, text), t.slice(i + text.length));
      p.querySelector("mark").scrollIntoView({ block: "center", behavior: "smooth" });
      return true;
    }
    return false;
  }

  // The prompt, the model and its answer. While verifying, small numbers mark the checked sentences.
  function outputBlock(ctx, compact = false) {
    const { answer, r } = ctx;
    const numbered = compact && ctx.step.id !== "judge" && answer.sentences.some((s) => s.statement_id);
    let body = answer.text;
    if (numbered) {
      body = [];
      let at = 0, k = 0;
      for (const s of answer.sentences) {
        const i = answer.text.indexOf(s.text, at);
        if (i < 0 || !s.statement_id) continue;
        if (i > at) body.push(answer.text.slice(at, i));
        k += 1;
        // In step 2 the sentences are what the viewer clicks to pick; nothing is marked until they do.
        const picking = ctx.step.id === "decontext" && hasRun(r, "decontext");
        const picked = picking && r.rw && s.statement_id === r.s;
        body.push(h("span", {
          class: `s ${picking ? "pickable" : ""} ${picked ? "picked" : ""}`, title: `Check sentence ${k}`,
          onclick: () => go({ s: s.statement_id, rw: picking ? true : r.rw }),
        }, h("sup", { class: `sn ${ctx.step.id !== "decontext" && s.statement_id === r.s ? "on" : ""}` }, k), s.text));
        at = i + s.text.length;
      }
      body.push(answer.text.slice(at));
    }
    // The ruled table (output display option 7), as in the demo.
    const full = h("div", { class: `output ${compact ? "compact" : ""}` }, h("table", { class: "ruled" }, h("tbody", {},
      h("tr", {}, h("th", {}, "Input prompt"), h("td", {}, answer.question)),
      h("tr", {}, h("th", {}, "Model used"), h("td", {}, modelName(answer.model))),
      h("tr", { class: "out" }, h("th", {}, "Model output"), h("td", { class: "answer" }, body)))));
    if (!compact || ctx.step.id === "judge" || ctx.step.id === "decontext") return full;
    // From step 2 on, the output can fold to one line so the step's own design is in view; the choice is remembered.
    const sentences = answer.sentences.filter((s) => s.statement_id);
    const k = sentences.findIndex((s) => s.statement_id === r.s);
    const open = storage("reccon_options_output") === "open";
    const strip = h("div", { class: "kit-strip" },
      h("span", { class: "muted" }, "Model output"),
      h("span", {}, modelName(answer.model)),
      k >= 0 ? h("span", {}, `sentence ${k + 1} of ${sentences.length}`) : null,
      h("button", { class: "kit-toggle", onclick: () => { storage("reccon_options_output", open ? "closed" : "open"); render(); } }, open ? "Hide" : "Show"));
    return h("div", { class: "kit-output" }, strip, open ? full : null);
  }

  function judgeButtons(ctx) {
    const models = ctx.check ? [...new Set(Object.values(ctx.check.chains.chains).map((c) => modelName(c.model)))] : ["qwen3.6-35b-a3b", "gpt-oss-20b"];
    return h("div", { class: "models small" },
      h("button", { class: "model-btn on" }, "Base model", h("small", {}, models.join(" and "))),
      h("button", { class: "model-btn", disabled: true }, "RLCR model", h("small", {}, "Not yet available")));
  }

  function sentencePicker(ctx) {
    const sentences = ctx.answer.sentences.filter((s) => s.statement_id);
    if (!sentences.length) return null;
    return h("div", { class: "picker" }, h("span", { class: "muted" }, "Sentence"),
      sentences.map((s, k) => h("button", { class: s.statement_id === ctx.r.s ? "on" : "", title: s.text, onclick: () => go({ s: s.statement_id }) }, k + 1)));
  }

  // About ReCCon: the illustrated walkthrough. The example's numbers are made up, not from a run.
  const EXAMPLE = {
    statement: "Donald Trump was President on January 10, 2017.",
    chains: [
      { name: "Chain A", model: "gpt-oss-20b", p: 0.92, says: "Trump was president in 2017, and January 10, 2017 falls in 2017.", trust: 0.15 },
      { name: "Chain B", model: "qwen3.6-35b-a3b", p: 0.85, says: "Trump won the 2016 election, so he was president in early 2017.", trust: 0.15 },
      { name: "Chain C", model: "qwen3.6-35b-a3b", p: 0.1, says: "Trump took office on January 20, 2017. On January 10, Obama was still president.", trust: 0.9 },
    ],
    question: "When did Donald Trump take office?",
    finding: "January 20, 2017, ten days after the date in the statement.",
  };
  function about() {
    const ex = EXAMPLE;
    const mean = ex.chains.reduce((t, c) => t + c.p, 0) / ex.chains.length;
    const weighted = ex.chains.reduce((t, c) => t + c.trust * c.p, 0) / ex.chains.reduce((t, c) => t + c.trust, 0);
    const arrow = (text) => h("div", { class: "flow-arrow" }, h("span", {}, "↓"), text ? h("div", {}, text) : null);
    const side_ = () => h("div", { class: "flow-side", "aria-hidden": "true" }, "→");
    // A box with its title above a dividing line, then what the step produced.
    const sec = (title, body, cls = "") => h("div", { class: `flow-sec ${cls}` }, h("div", { class: "flow-sec-title" }, title), h("div", { class: "flow-sec-body" }, body));
    const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === overlay) close(); } },
      h("div", { class: "about rc-about" },
        h("div", { class: "about-head" }, h("h2", {}, "How ReCCon works"), h("button", { onclick: close }, "Close")),
        sec("Unverified Text", h("div", { class: "flow-statement" }, ex.statement)),
        arrow(),
        sec([h("b", {}, "Initial Score:"), " three independent chains reason; each gives a truthfulness score"],
          h("div", { class: "flow-chains" }, ex.chains.map((c) => h("div", { class: `flow-chain tint-${side(c.p)}` },
            h("div", { class: "flow-name" }, c.name, h("span", { class: "muted" }, c.model)),
            h("div", { class: `flow-p ${side(c.p)}` }, fmt(c.p)),
            h("div", { class: "flow-says" }, `“${c.says}”`))))),
        arrow([h("b", {}, "Compare Scores:"), " the chains disagree, so the claim they disagree on is verified"]),
        h("div", { class: "flow-steps" },
          sec("Key Question", ex.question),
          side_(),
          sec("The source says", ex.finding),
          side_(),
          sec(h("span", { class: "false" }, "Refuted"), "Trump was not yet President on January 10, 2017", "refuted")),
        arrow(),
        h("div", { class: "flow-pair" }, sec([h("b", {}, "Reweigh:"), " the chains' initial scores are reweighed by how well their claims hold up"],
          h("div", { class: "flow-trust" }, ex.chains.map((c) => h("div", { class: "flow-bar" },
            h("span", {}, c.name), h("span", { class: "track" }, h("span", { style: `width:${c.trust * 100}%` })), h("span", { class: "num" }, fmt(c.trust)))))),
        side_(),
        sec([h("b", {}, "Final Score:"), " a weighted mean is produced"],
        h("div", { class: "flow-final" },
          h("div", { class: "flow-box" }, h("div", { class: "muted" }, "Plain average of the chains"), h("div", { class: `num ${side(mean)}` }, fmt(mean)), h("div", {}, "would pass the statement")),
          h("div", { class: "flow-box" }, h("div", { class: "muted" }, "ReCCon, weighted by trust"), h("div", { class: `num ${side(weighted)}` }, fmt(weighted)), h("div", { class: "false" }, h("b", {}, "Flagged as unsupported")))))),
        h("p", { class: "muted small" }, "An illustration: the chains, their reasoning and the numbers are made up to show the method.")));
    document.addEventListener("keydown", onKey);
    document.body.append(overlay);
  }

  // Two panes with a handle between them that can be dragged to resize; the split is remembered.
  // The verify steps give the article the right third. Arriving at step 1 from the answer resets to that
  // and eases the article across; after that, the split the viewer drags is remembered.
  function splitView(kind, left, right, { easeFrom = null } = {}) {
    const key = `reccon_options_split_${kind}`;
    const def = kind === "generate" ? 50 : 67;
    if (easeFrom !== null) storage(key, "");
    let pct = parseFloat(storage(key)) > 0 ? parseFloat(storage(key)) : def;
    const work = h("div", { class: "work" });
    const apply = () => { work.style.gridTemplateColumns = `minmax(0, ${pct}fr) 0.5rem minmax(0, ${100 - pct}fr)`; };
    if (easeFrom !== null) {
      const target = pct;
      pct = easeFrom;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        work.classList.add("easing");
        pct = target;
        apply();
        setTimeout(() => work.classList.remove("easing"), 600);
      }));
    }
    const handle = h("div", { class: "splitter", role: "separator", title: "Drag to resize. Double-click to reset." });
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      work.classList.add("dragging");
      const rect = work.getBoundingClientRect();
      const move = (ev) => { pct = Math.min(80, Math.max(22, ((ev.clientX - rect.left) / rect.width) * 100)); apply(); };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", () => { work.classList.remove("dragging"); handle.removeEventListener("pointermove", move); storage(key, String(pct)); }, { once: true });
    });
    handle.addEventListener("dblclick", () => { pct = def; apply(); storage(key, String(pct)); });
    apply();
    work.append(left, handle, right);
    return work;
  }

  // ---------- the generate steps ----------

  function questionView(ctx) {
    const { r, questions, answers } = ctx;
    const has = (q, n) => answers.some((a) => a.question_id === q && a.n_words === n);
    const picked = questions.find((q) => q.question_id === r.q) || null;
    let active = 0, shown = [];
    const input = h("textarea", { rows: "1", class: "ask-input", placeholder: "Ask about this article", "aria-label": "Ask about this article", autocomplete: "off", spellcheck: "false" });
    // Clear drops a picked question; with only typed text, it just empties the box.
    const clear = h("button", { class: "clear", onclick: () => {
      if (picked) return go({ q: null, n: null, s: null, step: "question" });
      input.value = ""; fit(); slot.replaceChildren(); sugs.hidden = false; active = 0; drawSugs(); input.focus();
    } }, "Clear");
    const box = h("div", { class: "askbox" }, h("span", { class: "ask-icon", "aria-hidden": "true" }, "⌕"), input, clear);
    const sugs = h("ul", { class: "sugs", role: "listbox" });
    const slot = h("div", {});
    const fit = () => { clear.hidden = !input.value; input.style.height = "auto"; input.style.height = `${input.scrollHeight}px`; };
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pick = (q) => go({ q: q.question_id, n: has(q.question_id, r.n) ? r.n : null, s: null, step: "question" });
    function drawSugs(all = false) {
      const words = all ? [] : input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      shown = questions.filter((q) => words.every((w) => q.question.toLowerCase().includes(w)));
      active = Math.min(active, Math.max(0, shown.length - 1));
      const re = words.length ? new RegExp(`(${words.map(esc).join("|")})`, "gi") : null;
      sugs.replaceChildren(...(shown.length ? shown.map((q, i) => h("li", {
        class: i === active ? "act" : "", role: "option",
        onmousedown: (e) => { e.preventDefault(); pick(q); }, onmousemove: () => setActive(i),
      }, re ? q.question.split(re).map((part, k) => (k % 2 ? h("mark", {}, part) : part)) : q.question))
        : [h("li", { class: "none" }, "None of the questions match. Try other words.")]));
    }
    function setActive(i) {
      if (!shown.length) return;
      active = (i + shown.length) % shown.length;
      [...sugs.children].forEach((li, k) => li.classList.toggle("act", k === active));
      sugs.children[active].scrollIntoView({ block: "nearest" });
    }
    input.addEventListener("input", () => { fit(); slot.replaceChildren(); sugs.hidden = false; active = 0; drawSugs(); });
    input.addEventListener("focus", () => { if (picked && sugs.hidden) { slot.replaceChildren(); sugs.hidden = false; active = Math.max(0, questions.indexOf(picked)); drawSugs(true); input.select(); } });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
      else if (e.key === "Enter") { e.preventDefault(); if (shown[active]) pick(shown[active]); }
    });
    const choice = () => h("div", { class: "chosen" },
      h("div", { class: "limits" }, LIMITS.map((n) => h("button", {
        class: r.n === n ? "on" : "", disabled: !has(r.q, n), onclick: () => go({ n, s: null, step: "question" }),
      }, `${n} words`))),
      ctx.answer ? h("div", { class: "asked" }, h("span", { class: "muted" }, "Input Prompt:"), ctx.answer.question) : h("p", { class: "asked muted" }, "Pick a word limit."),
      arrow(`Generate with ${state.baseModel} base model`, () => generate(), { phase: "generate", disabled: !ctx.answer }));
    if (picked) { input.value = picked.question; sugs.hidden = true; slot.append(choice()); }
    else { drawSugs(); requestAnimationFrame(() => input.focus()); }
    requestAnimationFrame(fit);
    return h("div", { class: "ask" }, box, slot, sugs);
  }

  function generate() {
    document.querySelector(".left").replaceChildren(h("div", { class: "loading" }, h("span", { class: "spinner" }), `Generating with ${state.baseModel}…`));
    setTimeout(() => go({ step: "answer" }), LOADING_MS);
  }

  function answerView(ctx) {
    const checked = ctx.answer.sentences.some((s) => s.statement_id);
    return h("div", { class: "pane" },
      h("div", { class: "gobar" },
        arrow("Back", () => go({ step: "question" }), { back: true }),
        arrow("Verify model output with ReCCon", () => go({ step: STEPS[AT.answer + 1].id }), { phase: "generate" })),
      outputBlock(ctx),
      checked ? null : placeholder("ReCCon has not been run on the QA answers yet.", "The steps after this one show where its results will go."));
  }

  async function unlearnView(ctx) {
    const ids = ctx.answer.sentences.filter((s) => s.statement_id);
    const page = h("div", { class: "pane" });
    if (ids.length) {
      const checks = await ctx.checks();
      const flagged = checks.filter((c) => c.scores.reccon < 0.5);
      page.append(
        h("h2", {}, flagged.length ? `From this answer, ReCCon flags ${flagged.length} of ${checks.length} sentences` : `ReCCon supports all ${checks.length} sentences of this answer`),
        h("ul", { class: "flagged" }, flagged.map((c) => h("li", {}, h("span", { class: "num false" }, fmt(c.scores.reccon)), h("span", {}, c.scores.original)))));
    }
    page.append(placeholder("The unlearning run has not been done yet.", "This step will show the training data drawn from ReCCon's labels and how the unlearned model was trained."));
    return page;
  }

  function compareView(ctx) {
    const { answer } = ctx;
    return h("div", { class: "pane wide" },
      h("p", { class: "asked-line" }, answer.question),
      h("div", { class: "compare" },
        h("div", {}, h("h2", {}, "Base model"), h("div", { class: "model" }, modelName(answer.model)), h("p", { class: "answer" }, answer.text)),
        h("div", {}, h("h2", {}, "Unlearned model"), h("div", { class: "model" }, "not trained yet"),
          placeholder("The unlearned model's answer will appear here.", "It answers the same question at the same word limit, so the two can be read side by side."))));
  }

  // ---------- drawing ----------

  function timeline(r, available) {
    const cur = AT[r.step];
    // With a home page, the ReCCon steps stay out of the timeline until the viewer goes on into them.
    const hidden = (s) => AT.home !== undefined && s.phase === "label" && s.id !== "home" && !r.open && !(cur > AT.home && STEPS[cur].phase === "label");
    const nav = h("nav", { class: "timeline" }, PHASES.map(([id, name]) => h("div", { class: "phase", "data-phase": id },
      h("div", { class: "phase-name" }, name),
      h("div", { class: "phase-steps" }, STEPS.filter((s) => s.phase === id && !hidden(s)).map((s) => {
        const k = AT[s.id];
        return h("button", {
          class: `step ${k < cur ? "done" : ""} ${k === cur && !r.doc ? "current" : ""}`,
          disabled: !available.has(s.id), title: s.name, onclick: () => go({ step: s.id, doc: false }),
        }, h("span", { class: "dot" }), h("span", { class: "step-label" }, s.name));
      })))));
    return squishable(nav);
  }

  // Dragging the bottom edge squeezes the timeline: the phase names go first, then the step names, until
  // only the numbered dots are left. The height is remembered, and shared with the demo.
  function squishable(nav) {
    const key = "reccon_timeline_fold";
    const wrap = h("div", { class: "timeline-wrap" }, nav);
    const handle = h("div", { class: "tl-handle", title: "Drag up to squeeze the timeline. Double-click to restore it." });
    const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
    // The heights the phase names and the step names take up; they fold away in that order.
    const H1 = () => 1.6 * rem(), H2 = () => 1.75 * rem();
    let fold = parseFloat(storage(key)); // pixels squeezed out: 0 shows everything, H1 + H2 leaves only the dots
    if (!(fold >= 0)) fold = 0;
    const apply = () => {
      fold = Math.max(0, Math.min(H1() + H2(), fold));
      nav.style.setProperty("--pn", String(Math.max(0, 1 - fold / H1())));
      nav.style.setProperty("--lb", String(Math.max(0, Math.min(1, 1 - (fold - H1()) / H2()))));
    };
    apply();
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      document.body.classList.add("tl-dragging");
      const y0 = e.clientY, f0 = fold;
      const move = (ev) => { fold = f0 + (y0 - ev.clientY); apply(); };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", () => {
        document.body.classList.remove("tl-dragging");
        handle.removeEventListener("pointermove", move);
        storage(key, String(fold));
      }, { once: true });
    });
    handle.addEventListener("dblclick", () => { fold = 0; apply(); storage(key, "0"); });
    wrap.append(handle);
    return wrap;
  }

  // Step 2, Rewrite: until a sentence is picked, a hint; then the picked sentence, an arrow, and the rewrite
  // building in word by word, ReCCon's added words in yellow. It replays whenever a sentence is picked.
  function rewriteStep(ctx) {
    if (!ctx.r.rw) return h("p", { class: "rw-hint" }, h("span", { class: "rw-up" }, "↑"), "Click a sentence in the model output to see how the decontextualization pipeline rewrote it.");
    const { original, statement } = ctx.check.scores;
    const same = original === statement;
    let i = 0;
    // Runs of added words are joined into one highlight, so a name reads as one addition.
    const runs = [];
    for (const w of same ? statement.split(/\s+/) : wordDiff(original, statement).filter((x) => x !== " ")) {
      const added = w instanceof Node;
      const text = added ? w.textContent : w;
      const last = runs[runs.length - 1];
      if (added && last && last.added) last.text += ` ${text}`;
      else runs.push({ added, text });
    }
    const words = runs.map((run) => {
      const el = h("span", { class: `w ${run.added ? "added" : ""}` }, run.text);
      el.style.setProperty("--i", String(i++));
      return [el, " "];
    });
    return h("div", { class: "rw" },
      h("div", { class: "rw-label" }, "The sentence you picked"),
      h("p", { class: "rw-from" }, original),
      h("div", { class: "rw-arrow" }, h("span", {}, "↓"), same ? "ReCCon reads it on its own" : "ReCCon rewrites it so it makes sense without the rest of the answer"),
      h("div", { class: "rw-label rw-late" }, same ? "Already clear on its own" : "Rewritten to stand on its own"),
      h("p", { class: "rw-to" }, words),
      h("p", { class: "rw-note" }, same ? "Nothing needed adding, so ReCCon checks the sentence just as the model wrote it." : "The words in yellow were added so the sentence can be checked by itself."));
  }

  // A button with an arrow: forward ones are tinted by their stage and carry a slow sheen; back ones are quiet.
  function arrow(label, onclick, { phase = null, back = false, disabled = false } = {}) {
    return h("button", { class: `arrow ${back ? "back" : ""}`, "data-phase": phase, disabled, onclick },
      back ? h("span", { class: "glyph" }, "←") : null, h("span", {}, label), back ? null : h("span", { class: "glyph" }, "→"));
  }

  // The head of a step: numbered title, About ReCCon, controls, and the button to the next step.
  function stepHead(ctx, step, controls) {
    const k = AT[step.id];
    const nextStep = STEPS[k + 1];
    return h("div", { class: "stephead" },
      h("h1", {}, step.title),
      step.phase === "label" ? h("button", { class: "about-link", onclick: about }, h("span", { class: "about-icon" }, "!"), "About ReCCon") : null,
      step.id === "decontext" ? h("button", { class: "about-link", onclick: aboutDecontext }, h("span", { class: "about-icon" }, "!"), "What is decontextualization?") : null,
      step.lead ? h("p", { class: `lead ${step.strong ? "strong" : ""}` }, step.lead) : null,
      controls,
      h("div", { class: "navrow" },
        STEPS[k - 1] ? arrow("Back", () => go({ step: STEPS[k - 1].id }), { back: true }) : null,
        step.run && !hasRun(ctx.r, step.id) ? arrow(step.run[0], () => runStep(ctx.r, step), { phase: "label" })
          // Step 1 starts a fresh pass, so nothing is marked as run and no sentence picked yet.
          : step.next && nextStep ? arrow(step.next, () => go({ step: nextStep.id, ...(step.id === "judge" ? { rw: false, ran: [] } : {}) }), { phase: step.phase }) : null));
  }

  const hasRun = (r, id) => (r.ran || []).includes(id);

  // Runs a step's task: a short working moment where its results will appear, then the results.
  function runStep(r, step) {
    const slot = document.querySelector(".kit-body");
    if (slot) slot.replaceChildren(h("div", { class: "loading" }, h("span", { class: "spinner" }), step.run[1]));
    setTimeout(() => go({ ran: [...(r.ran || []), step.id] }), RUN_MS);
  }

  // What decontextualization is, shown on a small made-up example.
  function aboutDecontext() {
    const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === overlay) close(); } },
      h("div", { class: "about decon" },
        h("div", { class: "about-head" }, h("h2", {}, "What is decontextualization?"), h("button", { onclick: close }, "Close")),
        h("p", {}, "A sentence taken out of an answer often leans on the sentences around it, through words like “he”, “the agency” or “the deal”. Decontextualization rewrites it so it can be checked on its own, putting back what those words refer to without changing what the sentence claims."),
        h("div", { class: "decon-ex" },
          h("div", { class: "rw-label" }, "In the answer"),
          h("p", {}, h("span", { class: "muted" }, "Donald Trump won the 2016 election. "), h("mark", {}, "He"), " was inaugurated as President on January 20, 2017."),
          h("div", { class: "rw-arrow" }, h("span", {}, "↓"), "decontextualized"),
          h("div", { class: "rw-label" }, "Checked on its own"),
          h("p", {}, h("mark", {}, "Donald Trump"), " was inaugurated as President on January 20, 2017.")),
        h("p", { class: "muted small" }, "On its own, “He was inaugurated…” cannot be checked: nothing says who “he” is.")));
    document.addEventListener("keydown", onKey);
    document.body.append(overlay);
  }

  async function render() {
    for (const o of document.querySelectorAll(".overlay")) o.remove();
    const r = route();
    const [article, answers] = await Promise.all([api(`/articles/${r.a}`), api(`/articles/${r.a}/answers`)]);
    const summary = answers.find((a) => a.question_id === r.q && a.n_words === r.n);
    const answer = summary ? await api(`/answers/${summary.answer_id}`) : null;
    if (answer && !r.s) {
      const pooled = state.pool.find((e) => e.answer_id === answer.answer_id);
      const first = answer.sentences.find((s) => s.statement_id);
      r.s = pooled ? pooled.statement_id : first ? first.statement_id : null;
    }
    const check = answer && r.s ? await api(`/checks/reccon/${r.s}`) : null;
    const available = new Set(["article", "question"]);
    if (answer) for (const s of STEPS.slice(AT.answer)) available.add(s.id);
    if (!available.has(r.step)) r.step = "question";
    const step = STEPS[AT[r.step]];
    document.body.dataset.phase = r.doc ? "generate" : step.phase;

    const ctx = {
      r, article, answers, answer, check, questions: state.questions, pool: state.pool, step,
      sentences: answer ? answer.sentences.filter((s) => s.statement_id) : [],
      // Every checked sentence's check, in order (for steps that show the whole answer at once).
      checks: () => Promise.all((answer ? answer.sentences.filter((s) => s.statement_id) : []).map((s) => api(`/checks/reccon/${s.statement_id}`))),
      go, next: () => STEPS[AT[r.step] + 1] && go({ step: STEPS[AT[r.step] + 1].id }),
    };

    const main = h("main", {});
    if (r.doc || r.step === "article") {
      main.classList.add("desk");
      main.append(h("div", { class: "kit-doc" }, paperView(article)));
      if (!r.doc) main.append(h("button", { class: "primary floating", onclick: () => go({ step: "question" }) }, "Review article with AI"));
    } else {
      let left;
      if (step.id === "question") left = questionView(ctx);
      else if (step.id === "answer") left = answerView(ctx);
      else if (step.phase === "label") {
        let out = null;
        if (step.id !== "judge" && !check) out = placeholder("No ReCCon results for this answer yet.", "ReCCon has only been run on the summaries so far. The QA run is waiting on the cluster.");
        // Step 1 is kept bare in every option: the model choice, then the prompt, model and output.
        // Steps 1 and 2 are shared by every option: step 1 bare, step 2 the rewrite the viewer sets off.
        else if (step.run && !hasRun(r, step.id)) out = { controls: step.id === "decontext" ? null : undefined, body: null };
        else if (step.id === "decontext") out = { controls: null, body: rewriteStep(ctx) };
        else out = step.render && step.id !== "judge" ? await step.render(ctx) : null;
        const controls = out && out.body !== undefined ? out.controls : (step.id === "judge" ? judgeButtons(ctx) : sentencePicker(ctx));
        const body = out && out.body !== undefined ? out.body : out;
        left = [stepHead(ctx, step, controls), step.showOutput === false ? null : outputBlock(ctx, true), h("div", { class: "kit-body" }, body)];
      } else {
        left = [stepHead(ctx, step, null), step.id === "unlearn" ? await unlearnView(ctx) : compareView(ctx)];
      }
      const before = state.here || {};
      const fromGenerate = before.a !== r.a || ["article", "question", "answer"].includes(before.step);
      const easeFrom = step === STEPS[AT.answer + 1] && fromGenerate ? parseFloat(storage("reccon_options_split_generate")) || 50 : null;
      main.append(splitView(step.phase === "generate" ? "generate" : "verify", h("div", { class: "left" }, left), articlePane(article), { easeFrom }));
    }

    const chooser = h("select", { class: "kit-chooser", "aria-label": "Article", onchange: (e) => go({ a: e.target.value, step: "article", q: null, n: null, s: null }) },
      state.articles.map((a) => { const o = h("option", { value: a.article_id }, a.title); if (a.article_id === r.a) o.selected = true; return o; }));
    const bar = h("header", { class: "bar" },
      h("a", { class: "kit-back", href: "../" }, "← All options"),
      h("span", { class: "title" }, OPT.name),
      chooser,
      h("div", { class: "controls" },
        r.step !== "article" ? h("button", { onclick: () => go({ doc: !r.doc }) }, r.doc ? "Back to the step" : "Article") : null,
        h("button", { onclick: () => go({ step: "article", q: null, n: null, s: null }) }, "Start over")));

    // The article pane keeps its scroll position across steps of the same article; the left side keeps
    // its own while the step stays the same.
    const prev = state.here || {};
    const same = prev.a === r.a && !prev.doc;
    const kept = [];
    if (same && prev.step !== "article") kept.push([".ask-article", document.querySelector(".ask-article")?.scrollTop]);
    if (same && prev.step === r.step) kept.push([".left", document.querySelector(".left")?.scrollTop]);
    if (same && prev.step !== "article") main.classList.add("still");
    document.getElementById("app").replaceChildren(bar, timeline(r, available), main);
    for (const [sel, top] of kept) if (top && document.querySelector(sel)) document.querySelector(sel).scrollTop = top;
    // A fresh pick in step 2 brings the rewrite into view as it starts to play.
    if (r.step === "decontext" && r.rw && !(prev.step === "decontext" && prev.rw && prev.s === r.s)) {
      document.querySelector(".rw")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    state.here = { a: r.a, step: r.step, doc: r.doc || r.step === "article", s: r.s, rw: r.rw };
    if (OPT.afterRender) OPT.afterRender(ctx);
  }

  async function start(opt) {
    OPT = opt;
    if (!opt.verify || opt.verify.length !== 5) throw new Error("an option needs exactly five verify steps");
    const verify = VERIFY_DEFAULTS.map((d, i) => ({ ...d, ...opt.verify[i], id: d.id, phase: "label" }));
    // An option may open the Verify phase on a home page before step 1: { home: { name, title, lead, render } }.
    const home = opt.home ? [{ id: "home", name: "Overview", next: "Step through the pipeline", phase: "label", ...opt.home }] : [];
    STEPS = [...GENERATE.map((s) => ({ ...s, phase: "generate" })), ...home, ...verify, ...AFTER];
    AT = Object.fromEntries(STEPS.map((s, k) => [s.id, k]));
    document.title = `${opt.name} · ReCCon`;
    if (!document.getElementById("app")) document.body.append(h("div", { id: "app" }));
    const datasets = await get("/api/datasets");
    state.dataset = Object.keys(datasets)[0];
    state.baseModel = modelName(datasets[state.dataset].answer_arms.base);
    const [questions, articles, pool] = await Promise.all([api("/questions"), api("/articles"), api("/pool")]);
    state.questions = questions;
    state.pool = pool;
    // The chooser offers the articles behind the contested samples first, then the rest.
    const contested = new Set(pool.map((e) => e.article_id));
    state.articles = [...articles.filter((a) => contested.has(a.article_id)), ...articles.filter((a) => !contested.has(a.article_id))];
    document.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches("input, textarea, select")) return;
      const r = route();
      const k = AT[r.step];
      if (e.key === "ArrowRight" && STEPS[k + 1]) go({ step: STEPS[k + 1].id, doc: false });
      else if (e.key === "ArrowLeft" && STEPS[k - 1]) go({ step: STEPS[k - 1].id, doc: false });
      else return;
      e.preventDefault();
    });
    window.addEventListener("hashchange", render);
    render();
  }

  window.Kit = {
    start, h, get, api, fmt, side, modelName, fmtDate, label, chainOrder, chainExplanation, wordDiff, paragraphs,
    placeholder, VERDICT, SIDE, about, markArticle, outputBlock, judgeButtons, sentencePicker, go,
  };
})();
