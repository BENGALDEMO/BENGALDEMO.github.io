// The overview's stacks: one folded card per ReCCon stage, opening into that stage as an evidence board.
//   0 Rewrite                     the sentence as written beside it rewritten to stand alone, edits linked
//   1 Initial reasoning chains    the chains, their scores and their claims, threaded
//   2 Compare scores              the gate: how far apart the scores are, and whether the claims contradict
//   3 Identify claims to verify   the claims grouped, each group threaded to its question
//   4 Verification                the questions answered against the documents, the claims recoloured
//   5 Judge and Reweigh           the verdict card at the foot of each chain, then the weighted average
// Stacks.build(check, { nav, find, onOpen }) returns { el, open(id) }; onOpen(id) hears each open and close. nav picks how the reader moves between open
// stacks (see NAVS); find(text, card) marks a claim in the article pane, where the page has one.
window.Stacks = (() => {
  const { h, fmt, side, modelName, chainOrder, chainExplanation } = Kit;
  const NS = "http://www.w3.org/2000/svg";
  const REL = { support: "true", contradict: "false" };
  const VCLS = { supported: "true", refuted: "false" };
  const VWORD = { supported: "Supported", refuted: "Refuted", unsettled: "Unsettled" };
  const SPREAD = 0.25; // the run's gate: scores further apart than this send a sentence to the second pass
  const svg = (tag, attrs = {}, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v);
    for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : String(k));
    return e;
  };

  // ---------- the record ----------
  function model(check) {
    const label = (c) => check.chain_labels[c] || c;
    const judge = check.judge && check.judge.chains;
    const rows = chainOrder(check).map((c) => {
      const ch = check.chains.chains[c];
      return { c, name: label(c), model: modelName(ch.model), p: ch.p_true, raw: ch.raw,
        claims: (((check.claims || {})[c] || {}).claims || []).map((f) => ({ id: `${c}:${f.id}`, text: f.text, rel: REL[f.relation] || "none" })),
        w: judge ? judge[c].t : null, why: judge ? judge[c].why || "" : "", decisive: judge ? judge[c].decisive || [] : [] };
    });
    const v = check.verify;
    const groups = (v && v.groups) || [];
    const gated = !v || v.gated_out || !(v.findings || []).length;
    const qs = gated ? [] : v.findings.map((f, k) => ({ k: `Q${k + 1}`, q: f.q, finding: f.finding, rfact: !!f.r_fact,
      kind: f.r_fact ? "fact" : (groups[f.group] || {}).type || "",
      answers: (f.candidate_verdicts || []).map((a) => ({ text: a.candidate, verdict: a.verdict, cls: VCLS[a.verdict] || "none", truth: a.truthfulness,
        chains: (a.chains || []).map(label), claimIds: a.claim_ids || [], fromR: !!a.from_R })) }));
    const byClaim = {};
    for (const q of qs) for (const a of q.answers) for (const id of a.claimIds) (byClaim[id] = byClaim[id] || []).push({ q, a });
    const ps = rows.map((r) => r.p);
    const spread = Math.max(...ps) - Math.min(...ps);
    const contradiction = groups.some((g) => g.type === "contradiction");
    const w = (r) => (r.w === null ? 1 : r.w);
    const top = rows.reduce((a, r) => a + r.p * w(r), 0), bottom = rows.reduce((a, r) => a + w(r), 0);
    const max = Math.max(...rows.map(w));
    for (const r of rows) r.share = w(r) / max;
    return { original: check.scores.original, statement: check.scores.statement, dmodel: (check.decontext && check.decontext.model) || "the decontextualization model",
      rows, qs, gated, judged: !!judge, byClaim, spread, contradiction, top, bottom, reweighed: top / bottom,
      mean: ps.reduce((a, p) => a + p, 0) / ps.length, final: check.scores.reccon };
  }
  const short = (t, n = 140) => (t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t);
  // The sentence's own facts are asked as "Is this part of R true: <fact>"; show the fact itself.
  const factOf = (q) => q.q.replace(/^Is this part of R true:\s*/, "");
  const qText = (q) => (q.rfact ? ["Is this part of the sentence true? ", h("span", { class: "kq-fact" }, `“${factOf(q)}”`)] : q.q);
  const ansText = (q, a) => a.text;
  const KIND = { contradiction: "the chains disagree", asymmetry: "only some chains said this", fact: "the sentence's own fact" };
  const word = (r) => (r.w === null ? "Same weight" : r.share >= 0.75 ? "Kept" : r.share >= 0.4 ? "Reduced" : "Discounted");

  // ---------- pieces ----------
  const disc = (r) => h("span", { class: "disc" }, r.name);
  const token = (r, withMaths = false) => h("div", { class: "token stk-token" }, disc(r),
    h("div", {}, h("div", { class: "tname" }, `Chain ${r.name}'s claims`), h("div", { class: "muted" }, r.model)),
    withMaths && r.w !== null ? h("div", { class: "stk-math" }, `${fmt(r.p)} × ${fmt(r.w)} = `, h("b", { class: side(r.p) }, (r.p * r.w).toFixed(3)))
      : h("div", { class: `stk-p ${side(r.p)}` }, fmt(r.p)));
  const bar = (v) => h("span", { class: "stk-bar" }, h("span", { style: `width:${(Math.min(1, v || 0) * 100).toFixed(0)}%` }));
  const chip = (a) => h("span", { class: `stk-chip ${a.cls}` }, VWORD[a.verdict] || a.verdict);
  const source = (a) => h("span", { class: "stk-src" }, a.fromR && !a.chains.length ? "the sentence" : [a.chains.length ? `from ${a.chains.join(", ")}` : "", a.fromR ? " and the sentence" : ""]);
  const claimCard = (f, find, extra = null) => {
    const linked = find && window.Home && Home.canFind && Home.canFind(f.text); // the article pane can show it
    const card = h("div", { class: `bcard claim rel-${f.rel} ${linked ? "linked" : ""}`, "data-id": f.id, onclick: () => linked && find(f.text, card) }, h("span", { class: `pin ${f.rel}` }), h("p", {}, f.text), extra);
    return card;
  };

  // A board with threads, redrawn when its size changes; wire(el, at) returns [d, class] pairs.
  function board(cls, kids, wire) {
    const el = h("div", { class: `board stk-board ${cls}` });
    const layer = svg("svg", { class: "threads" });
    el.append(layer, ...kids.flat());
    const at = (x) => { const b = el.getBoundingClientRect(), r = x.getBoundingClientRect(); return { l: r.left - b.left, t: r.top - b.top, b: r.bottom - b.top, cx: r.left - b.left + r.width / 2 }; };
    const draw = () => {
      if (!el.isConnected) return;
      layer.setAttribute("width", el.scrollWidth); layer.setAttribute("height", el.scrollHeight);
      layer.replaceChildren(...wire(el, at).map(([d, c]) => svg("path", { d, class: `thread ${c || ""}` })));
    };
    new ResizeObserver(() => requestAnimationFrame(draw)).observe(el);
    el.redraw = draw;
    return el;
  }
  // From each chain's disc down to every card in its column.
  const down = (el, at) => {
    const out = [];
    for (const col of el.querySelectorAll(".col")) {
      const d = at(col.querySelector(".disc"));
      for (const card of col.querySelectorAll(":scope > .hang > .bcard")) {
        const r = at(card), y = r.t + 26;
        out.push([`M${d.cx},${d.b} L${d.cx},${y - 14} Q${d.cx},${y} ${d.cx + 14},${y} L${r.l + 1},${y}`]);
      }
    }
    return out;
  };
  // Also from the claims behind each answer down to that answer's question card, coloured by verdict.
  const toQuestions = (m, coloured) => (el, at) => {
    const out = down(el, at);
    for (const q of m.qs) {
      const qe = el.querySelector(`.stk-q[data-q="${q.k}"]`);
      if (!qe) continue;
      const b = at(qe);
      for (const a of q.answers) for (const id of a.claimIds) {
        const c = el.querySelector(`.bcard[data-id="${id}"]`);
        if (c) { const r = at(c); out.push([`M${r.cx},${r.b} C${r.cx},${r.b + 50} ${b.cx},${b.t - 50} ${b.cx},${b.t}`, coloured ? `v-${a.cls}` : "q"]); }
      }
    }
    return out;
  };
  const columns = (m, claim, withMaths = false, foot = () => null) => m.rows.map((r, k) => h("div", { class: "col", "data-k": k }, token(r, withMaths),
    h("div", { class: "hang" }, r.claims.map((f) => claim(f)), foot(r))));
  const skippedNote = (text) => h("p", { class: "stk-skip" }, text);

  // A question card: before verification (answers and where they came from) or after (verdicts too).
  const qCard = (q, verified) => h("div", { class: `stk-q ${verified ? "done" : ""}`, "data-q": q.k },
    h("div", { class: "stk-qhead" }, h("b", {}, q.k), q.kind ? h("span", { class: `stk-kind ${q.kind}` }, KIND[q.kind] || q.kind) : null),
    h("p", { class: "stk-qtext" }, qText(q)),
    h("div", { class: "stk-ans" }, q.answers.map((a) => h("div", { class: "stk-arow" },
      verified ? chip(a) : h("span", { class: "stk-bullet" }), h("span", {}, short(ansText(q, a), 100)), source(a),
      verified && typeof a.truth === "number" ? h("span", { class: "stk-truth" }, bar(a.truth), fmt(a.truth)) : null))),
    verified ? h("p", { class: "stk-finding" }, q.finding) : null);

  // ---------- the rewrite ----------
  // A word-level diff of the sentence as written and as rewritten, grouped into edits: each edit is the run
  // of words taken out and the run put in at the same place (either can be empty).
  function edits(a, b) {
    const A = a.split(/\s+/).filter(Boolean), B = b.split(/\s+/).filter(Boolean);
    const L = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const ops = [];
    let i = 0, j = 0;
    while (i < A.length || j < B.length) {
      if (i < A.length && j < B.length && A[i] === B[j]) { ops.push(["=", A[i]]); i++; j++; }
      else if (j < B.length && (i === A.length || L[i][j + 1] >= L[i + 1][j])) { ops.push(["+", B[j]]); j++; }
      else { ops.push(["-", A[i]]); i++; }
    }
    // Runs of changes become numbered edits.
    const out = [];
    let k = -1, open = false;
    for (const [op, w] of ops) {
      if (op === "=") { out.push({ op, w }); open = false; continue; }
      if (!open) { k++; open = true; }
      out.push({ op, w, k });
    }
    return { ops: out, n: k + 1 };
  }
  // The two sentences, each edit highlighted in both (a caret where nothing was taken out or put in);
  // pointing at an edit draws an arrow from where it was to what it became.
  function rewriteView(original, statement, model) {
    const { ops, n } = edits(original, statement);
    const side = (keep, mark, cls) => {
      const out = [];
      let last = null;
      for (const o of ops) {
        if (o.op === "=") { out.push(`${o.w} `); last = null; continue; }
        if (o.op === mark) {
          if (last && last.k === o.k) last.el.append(` ${o.w}`);
          else { last = { k: o.k, el: h("span", { class: `rw-edit ${cls}`, "data-k": o.k }, o.w) }; out.push(last.el, " "); }
        } else if (!(last && last.k === o.k) && !ops.some((x) => x.k === o.k && x.op === mark)) {
          // this edit has nothing on this side: a caret marks its place, once
          last = { k: o.k, el: h("span", { class: "rw-edit rw-caret", "data-k": o.k }, "‸") }; out.push(last.el, " ");
        }
      }
      return out;
    };
    const wrap = h("div", { class: "rw-pair" },
      h("div", { class: "rw-k" }, "Original Sentence"), h("p", { class: "rw-text old" }, side(true, "-", "rw-old")),
      // With no rewrite there is only the original: ReCCon checks it as it is.
      n ? [h("div", { class: "rw-k" }, "Rewritten Sentence, what ReCCon receives"), h("div", { class: "rw-by" }, `Decontextualized by ${model}`), h("p", { class: "rw-text new" }, side(true, "+", "rw-new"))] : null);
    const layer = svg("svg", { class: "rw-link" }, svg("defs", {}, svg("marker", { id: "rw-head", viewBox: "0 0 10 10", refX: "8", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" }, svg("path", { d: "M0,0 L10,5 L0,10 z" }))));
    wrap.append(layer);
    const show = (k) => {
      for (const e of wrap.querySelectorAll(".rw-edit")) e.classList.toggle("hot", k !== null && e.dataset.k === String(k));
      for (const p of layer.querySelectorAll("path.ln")) p.remove();
      if (k === null) return;
      const a = wrap.querySelector(`.rw-text.old [data-k="${k}"]`), b = wrap.querySelector(`.rw-text.new [data-k="${k}"]`);
      if (!a || !b) return;
      const W = wrap.getBoundingClientRect(), ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      layer.setAttribute("width", W.width); layer.setAttribute("height", W.height);
      const x1 = ra.left - W.left + ra.width / 2, y1 = ra.bottom - W.top + 2, x2 = rb.left - W.left + rb.width / 2, y2 = rb.top - W.top - 3;
      layer.append(svg("path", { class: "ln", d: `M${x1},${y1} C${x1},${(y1 + y2) / 2} ${x2},${(y1 + y2) / 2} ${x2},${y2}`, "marker-end": "url(#rw-head)" }));
    };
    for (const e of wrap.querySelectorAll(".rw-edit")) { e.addEventListener("mouseenter", () => show(e.dataset.k)); e.addEventListener("mouseleave", () => show(null)); }
    return { el: wrap, n };
  }

  // ---------- the stacks ----------
  // Each card's title is [its bold stage name, the rest]; its line is a row of small boxed chips.
  // lead(): the card's main blurb with a short rule under it, before what the card shows.
  const lead = (...kids) => [h("p", { class: "stk-lead" }, ...kids), h("div", { class: "stk-rule" })];
  const quoteHint = () => h("p", { class: "stk-qhint" }, h("span", { class: "stk-qmark" }, "❝"), "View where the claim was derived from the article");
  const tag = (...kids) => h("span", { class: "stk-tag" }, ...kids);
  const letterOf = (m, c) => (m.rows.find((r) => r.c === c) || {}).name || c;

  // The key questions, one per row: the chains' claims behind its answers side by side (each with its
  // chain's letter), then the question itself in a long box with its possible answers and where they
  // came from. Verified: each answer also shows its verdict, and the finding closes the box.
  function keyQuestions(m, verified, ctx) {
    const claimOf = {};
    for (const r of m.rows) for (const f of r.claims) claimOf[f.id] = { f, r };
    return h("div", { class: "kq-list" }, m.qs.map((q, i) => {
      const seen = new Set(), claims = [];
      for (const a of q.answers) for (const id of a.claimIds) if (claimOf[id] && !seen.has(id)) { seen.add(id); claims.push({ ...claimOf[id], a }); }
      return h("div", { class: "kq" },
        h("div", { class: "kq-group" }, q.rfact ? ["Key Question ", i + 1, h("span", { class: "kq-always" }, " · This question is always asked")] : `Claim Group ${i + 1}`),
        claims.length ? h("div", { class: "kq-claims" }, claims.map(({ f, r, a }) => {
          const linked = ctx.find && window.Home && Home.canFind && Home.canFind(f.text);
          const card = h("div", { class: `kq-claim rel-${f.rel} ${verified ? `out-${a.cls}` : ""} ${linked ? "linked" : ""}`, onclick: () => linked && ctx.find(f.text, card) },
            h("span", { class: "kq-badge" }, r.name), h("p", {}, f.text),
            verified ? h("span", { class: `kq-out ${a.cls}` }, `Backed “${short(ansText(q, a), 40)}”: ${VWORD[a.verdict] || a.verdict}`) : null);
          return card;
        })) : null,
        h("div", { class: "kq-q" },
          q.rfact ? null : h("div", { class: "kq-k" }, `Key Question ${i + 1}`),
          h("p", { class: "kq-text" }, qText(q)),
          h("div", { class: "kq-alab" }, q.rfact ? "Answer to check" : "Possible answers extracted from claims/original sentence"),
          h("ul", { class: "kq-ans" }, q.answers.map((a) => h("li", {},
            verified ? chip(a) : null,
            q.rfact ? h("span", { class: "kq-a" }, "the fact, as the sentence states it") : h("span", { class: "kq-a" }, short(ansText(q, a), 110)),
            h("span", { class: "kq-src" }, "Extracted from: ", a.chains.length ? a.chains.join(", ") : "", a.chains.length && a.fromR ? " and " : "", a.fromR ? "the sentence" : ""),
            verified && typeof a.truth === "number" ? h("span", { class: "stk-truth" }, bar(a.truth), fmt(a.truth)) : null))),
          verified && q.finding ? h("p", { class: "kq-finding" }, h("b", {}, "Finding: "), q.finding) : null));
    }));
  }

  const STACKS = [
    { id: "rewrite", name: "Rewrite", title: ["Rewrite", "sentences to stand alone"],
      line: (m) => { const n = rewriteView(m.original, m.statement, m.dmodel).n; return tag(n ? `${n} Rewrite${n === 1 ? "" : "s"}` : "No Rewrites"); },
      body: (m) => {
        const v = rewriteView(m.original, m.statement, m.dmodel);
        return [...lead("ReCCon reviews each sentence independently. Sometimes surrounding context must be added with an LLM rewrite."),
          h("div", { class: `stk-verdict ${v.n ? "on" : ""}` }, h("span", { class: "stk-vicon" }, v.n ? "✎" : "✓"), v.n ? [h("b", {}, "Rewrite required: "), "the sentence needed additional context, so ReCCon views the rewritten sentence."]
            : [h("b", {}, "No rewrite required: "), "the sentence needed no additional context, so ReCCon views the original sample."]),
          v.n ? v.el : null]; // with no rewrite, the original sentence is not repeated here
      } },

    { id: "chains", name: "Reasoning Chains", title: ["Reasoning Chains", "each score the sentence"],
      line: (m) => m.rows.map((r) => tag(`Chain ${r.name} `, h("b", { class: side(r.p) }, fmt(r.p)))),
      body: (m, ctx) => [...lead("Three independent chains use the documents to assess each sentence with a ", h("b", {}, "truthfulness score"), "."),
        h("p", { class: "stk-def" }, "Each chain's reasoning is broken into atomic claims.", h("br"), h("span", { class: "true" }, "Green"), " claims support the sentence, ", h("span", { class: "false" }, "Red"), " ones contradict the sentence."),
        quoteHint(), board("chains", columns(m, (f) => claimCard(f, ctx.find)), down), reading(m)] },

    { id: "compare", name: "Compare", title: ["Compare", "scores for disagreements"],
      line: (m) => {
        if (m.gated) return tag("No disagreements");
        const hi = m.rows.reduce((a, r) => (r.p > a.p ? r : a)), lo = m.rows.reduce((a, r) => (r.p < a.p ? r : a));
        return m.spread > SPREAD ? tag(`Chains ${hi.name} and ${lo.name} disagree`) : tag("The chains' claims contradict");
      },
      body: (m) => {
        const ps = m.rows.map((r) => r.p), hi = Math.max(...ps), lo = Math.min(...ps);
        return [...lead("If either condition is met, the reasoning chains undergo verification."), compareGraphic(m), h("div", { class: "stk-gates" },
          gate(m.spread > SPREAD, ["First condition: ", `The scores are more than ${SPREAD} apart.`],
            [h("b", { class: side(hi) }, fmt(hi)), " − ", h("b", { class: side(lo) }, fmt(lo)), " = ", h("b", {}, fmt(m.spread))]),
          gate(m.contradiction, ["Second condition: ", "The chains' claims contradict each other."], m.contradiction ? "At least two facts contradict each other." : "No two facts contradict each other."),
          h("div", { class: `stk-gate final ${m.gated ? "no" : "ok"}` }, h("span", { class: "stk-mark" }, m.gated ? "–" : "→"),
            h("div", {}, m.gated ? [h("b", {}, "No condition is met: "), "the chains agreed, so there was nothing to verify."]
              : [h("b", {}, "A condition is met: "), "the chains undergo verification."])))];
      } },

    { id: "questions", name: "Key Claims", title: ["Key Claims", "are identified"],
      line: (m) => tag(m.gated ? "None: no disagreement" : `${m.qs.length} key claim${m.qs.length === 1 ? "" : "s"} identified`),
      body: (m, ctx) => (m.gated ? [skippedNote([h("b", {}, "No condition is met: "), "the chains agreed, so there was nothing to verify."])] : [
        ...lead("ReCCon groups claims about the same fact, and writes one question per group.", h("br"), "Each question is answered with a record of which claims support that answer."),
        quoteHint(), keyQuestions(m, false, ctx)]) },

    { id: "verify", name: "Verify", title: ["Verify", "each key claim"],
      line: (m) => {
        if (m.gated) return tag("Skipped");
        const n = (c) => m.qs.flatMap((q) => q.answers).filter((a) => a.cls === c).length;
        return [tag("Supported ", h("b", { class: "true" }, n("true"))), tag("Refuted ", h("b", { class: "false" }, n("false"))), tag("Unsettled ", h("b", {}, n("none")))];
      },
      body: (m, ctx) => (m.gated ? [skippedNote([h("b", {}, "No condition is met: "), "the chains agreed, so there was nothing to verify."])] : [
        ...lead("Each key claim is verified with the source documents and a truthfulness score is provided."),
        quoteHint(), keyQuestions(m, true, ctx)]) },

    { id: "judge", name: "Judge and Reweigh", title: ["Judge and Reweigh", "original claims"],
      line: (m) => [m.judged ? m.rows.map((r) => tag(`Chain ${r.name} `, h("b", { class: side(r.p) }, `×${fmt(r.w)}`))) : tag("Same weights"), tag("Final ", h("b", { class: side(m.final) }, fmt(m.final)))],
      body: (m) => [
        ...(m.judged ? lead("A judge assesses the verification step's findings and gives each chain a weight to produce the final score.")
          : [skippedNote([h("b", {}, "No condition is met: "), "the chains agreed, so scores are not reweighed."])]),
        m.qs.length ? h("div", { class: "kq-compact" }, m.qs.map((q, i) => h("div", { class: "kq-crow" }, h("b", {}, `Key Question ${i + 1}`), h("span", {}, short(q.rfact ? `Is this part of the sentence true? “${factOf(q)}”` : q.q, 140)),
          h("span", { class: "kq-cv" }, q.answers.map((a) => [chip(a), " "]))))) : null,
        m.judged ? h("div", { class: "jd-cards" }, m.rows.map((r) => h("div", { class: "jd-card" },
          h("div", { class: "jd-head" }, disc(r), h("b", {}, `Chain ${r.name}`), h("span", { class: `jd-word ${r.share >= 0.75 ? "kept" : "cut"}` }, word(r))),
          h("div", { class: "stk-vhead" }, bar(r.w), h("span", {}, `weight ${fmt(r.w)}`)),
          h("div", { class: "stk-math jd-math" }, `${fmt(r.p)} × ${fmt(r.w)} = `, h("b", { class: side(r.p) }, (r.p * r.w).toFixed(3))),
          h("p", {}, r.why),
          verdictCites(r, m)))) : null,
        reweigh(m)] },
  ];

  // Each chain's "Show reasoning" button shows its first-pass reasoning under the board.
  function reading(m) {
    const slot = h("div", { class: "reading" });
    requestAnimationFrame(() => {
      const b = slot.parentElement && slot.parentElement.querySelector(".stk-board");
      if (!b) return;
      for (const col of b.querySelectorAll(".col")) {
        const r = m.rows[Number(col.dataset.k)];
        const btn = h("button", { class: "stk-why" }, "Show reasoning");
        btn.addEventListener("click", () => {
          const on = !btn.classList.contains("on");
          for (const x of b.querySelectorAll(".stk-why")) { x.classList.remove("on"); x.textContent = "Show reasoning"; }
          slot.replaceChildren(...(on ? [h("h3", {}, `Chain ${r.name}'s reasoning`), h("div", { class: "stk-rdesc" }, "The chain's final written answer, before its score"), h("p", { class: "explain" }, chainExplanation(r.raw))] : []));
          if (on) { btn.classList.add("on"); btn.textContent = "Hide reasoning"; slot.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
        });
        col.querySelector(".stk-token").append(h("div", { class: "stk-whyrow" }, btn));
      }
    });
    return slot;
  }

  // label: [its prefix ("First condition: "), the condition itself]; detail: text or the subtraction.
  const gate = (ok, [pre, label], detail) => h("div", { class: `stk-gate ${ok ? "ok" : "no"}` }, h("span", { class: "stk-mark" }, ok ? "✓" : "✗"),
    h("div", {}, h("span", { class: "stk-pre" }, pre), h("b", {}, label), h("div", { class: "stk-detail" }, detail)));

  // The three scores on a 0 to 1 line, the spread bracketed under them against the 0.25 the gate needs.
  function compareGraphic(m) {
    const W = 640, x = (p) => 70 + p * (W - 140), y = 62;
    const ps = m.rows.map((r) => r.p), lo = Math.min(...ps), hi = Math.max(...ps);
    const off = m.gated;
    return svg("svg", { viewBox: `0 -20 ${W} 170`, class: `stk-cmp ${off ? "off" : ""}` },
      svg("line", { x1: x(0), y1: y, x2: x(1), y2: y, class: "axis" }),
      svg("line", { x1: x(0.5), y1: y - 8, x2: x(0.5), y2: y + 8, class: "tick" }),
      ["0", "0.5", "1"].map((t, k) => svg("text", { x: x(k / 2), y: y + 26, class: "lab" }, t)),
      svg("text", { x: x(0) - 12, y: y + 5, class: "side false", "text-anchor": "end" }, "False"),
      svg("text", { x: x(1) + 12, y: y + 5, class: "side true", "text-anchor": "start" }, "True"),
      // the spread, and the width the gate asks for
      svg("path", { d: `M${x(lo)},${y + 44} L${x(lo)},${y + 52} L${x(hi)},${y + 52} L${x(hi)},${y + 44}`, class: `brk ${off ? "" : "on"}` }),
      svg("text", { x: (x(lo) + x(hi)) / 2, y: y + 70, class: "brl" }, `spread ${fmt(m.spread)}`),
      // the width the gate asks for, kept on the axis (it starts earlier when the scores sit near 1)
      svg("rect", { x: x(Math.min(lo, 1 - SPREAD)), y: y + 36, width: x(SPREAD) - x(0), height: 5, rx: 2.5, class: "need" }),
      // the label sits after the bar, or before it when the bar reaches the right end
      Math.min(lo, 1 - SPREAD) + SPREAD > 0.8
        ? svg("text", { x: x(Math.min(lo, 1 - SPREAD)) - 6, y: y + 41, class: "needl", "text-anchor": "end" }, `${SPREAD} needed`)
        : svg("text", { x: x(Math.min(lo, 1 - SPREAD) + SPREAD) + 6, y: y + 41, class: "needl" }, `${SPREAD} needed`),
      // Labels closer than a label's width are lifted onto rows above, so close scores stay readable.
      (() => {
        const order = [...m.rows].sort((p, q) => p.p - q.p), rowEnd = [];
        return order.map((r) => {
          let row = 0;
          while (rowEnd[row] !== undefined && x(r.p) - rowEnd[row] < 64) row++;
          rowEnd[row] = x(r.p);
          return [svg("circle", { cx: x(r.p), cy: y, r: 9, class: `dot ${side(r.p)}` }), svg("text", { x: x(r.p), y: y - 16 - row * 17, class: "dl" }, `${r.name} ${fmt(r.p)}`)];
        });
      })());
  }

  // The questions the judge said decided a chain; clicking one opens it underneath.
  function verdictCites(r, m) {
    if (!r.decisive.length) return null;
    const slot = h("div", {});
    return h("div", {}, h("div", { class: "stk-cites" }, h("span", { class: "muted" }, "Decided by "), r.decisive.map((k) => {
      const i = m.qs.findIndex((x) => x.k === k), q = m.qs[i];
      return q ? h("button", { class: "stk-cite", onclick: (e) => { const on = e.currentTarget.classList.toggle("on"); slot.replaceChildren(on ? h("div", { class: "jd-q" }, h("b", {}, `Key Question ${i + 1}: `), qText(q), h("div", {}, q.answers.map((a) => [chip(a), " ", short(ansText(q, a), 60), " "])), q.finding ? h("p", { class: "kq-finding" }, q.finding) : null) : ""); } }, `Key Question ${i + 1}`) : null;
    })), slot);
  }

  function reweigh(m) {
    const moved = Math.abs(m.reweighed - m.final) > 0.005;
    return h("div", { class: "stk-reweigh" },
      h("table", {}, h("tbody", {}, m.rows.map((r) => h("tr", {}, h("th", {}, `Chain ${r.name}`), h("td", {}, h("span", { class: side(r.p) }, fmt(r.p)), ` × ${fmt(r.w === null ? 1 : r.w)}`), h("td", {}, "="), h("td", { class: "num" }, (r.p * (r.w === null ? 1 : r.w)).toFixed(3)))),
        h("tr", { class: "sum" }, h("th", {}, "Added up"), h("td", {}, `÷ ${fmt(m.bottom)} total weight`), h("td", {}, "="), h("td", { class: "num" }, h("b", { class: side(m.reweighed) }, fmt(m.reweighed)))))),
      moved ? h("p", { class: "muted" }, `The chains' scores were close, so the sentence was checked for its contradictions only; that average is blended half and half with the score from the sentence's own facts, giving ${fmt(m.final)}.`) : null,
      h("div", { class: `stk-final ${side(m.final)}` }, h("b", {}, fmt(m.final)), m.final >= 0.5 ? "True" : "False"));
  }

  // ---------- moving between stacks ----------
  // plain: click a header to open it (the others close) · tabs: a row of numbered tabs pinned at the top ·
  // sticky: the open stack's header stays pinned while you scroll inside it, with ‹ › to step ·
  // next: buttons at the foot of an open stack to the next and previous · index: a list of the stacks pinned
  // beside them · contained: an open stack scrolls inside its own box · all: tabs, sticky and next together.
  const NAVS = ["plain", "tabs", "sticky", "next", "index", "contained", "all"];
  const scroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if (o === "auto" || o === "scroll") return p; } return document.scrollingElement; };

  function build(check, opts = {}) {
    const nav = NAVS.includes(opts.nav) ? opts.nav : "plain";
    const has = (k) => nav === k || (nav === "all" && ["tabs", "sticky", "next"].includes(k));
    // opts.cards: other cards in the same style (each { id, name, title, line, body }); the default is ReCCon's.
    const DEF = opts.cards || STACKS;
    const m = check ? model(check) : null;
    const ctx = { find: opts.find };
    const el = h("div", { class: `stk nav-${nav}` });
    const list = h("div", { class: "stk-list" });
    const tabs = has("tabs") ? h("div", { class: "stk-tabs" }) : null;
    const index = nav === "index" ? h("div", { class: "stk-index" }) : null;
    let current = null; // the one open card, if any
    const cards = DEF.map((s, k) => {
      const bodySlot = h("div", { class: "stk-body" });
      const head = h("div", { class: "stk-head", onclick: () => api.open(current === s.id ? null : s.id) },
        h("span", { class: "stk-n" }, k + 1), h("span", { class: "stk-name" }, h("b", {}, s.title[0]), ` ${s.title[1]}`), h("span", { class: "stk-line" }, s.line(m)),
        has("sticky") ? h("span", { class: "stk-step" },
          h("button", { title: "Previous stage", disabled: !k, onclick: (e) => { e.stopPropagation(); api.open(DEF[k - 1].id); } }, "‹"),
          h("button", { title: "Next stage", disabled: k === DEF.length - 1, onclick: (e) => { e.stopPropagation(); api.open(DEF[k + 1].id); } }, "›")) : null,
        svg("svg", { viewBox: "0 0 20 20", class: "stk-chev2 small", "aria-hidden": "true" }, svg("path", { d: "M4,4 L10,10 L16,4 M4,10 L10,16 L16,10" })));
      const card = h("div", { class: `stk-card ${m && m.gated && (s.id === "questions" || s.id === "verify") ? "skipped" : ""}`, "data-id": s.id }, head, bodySlot);
      card.fill = () => {
        const foot = has("next") ? h("div", { class: "stk-foot" },
          k ? h("button", { class: "stk-prev", onclick: () => api.open(DEF[k - 1].id) }, `↑ ${DEF[k - 1].name}`) : h("span"),
          k < DEF.length - 1 ? h("button", { class: "stk-next", onclick: () => api.open(DEF[k + 1].id) }, `Next: ${DEF[k + 1].name} ↓`) : h("button", { class: "stk-next", onclick: () => api.open(null) }, "Close")) : null;
        bodySlot.replaceChildren(...s.body(m, ctx).flat().filter(Boolean), foot || "");
      };
      return card;
    });
    list.append(...cards);
    const marks = (box) => box && box.replaceChildren(...DEF.map((s, k) => h("button", { class: current === s.id ? "on" : "", onclick: () => api.open(current === s.id ? null : s.id) },
      h("span", { class: "stk-n" }, k + 1), nav === "index" ? h("span", {}, s.name) : null)));
    const api = {
      el,
      // toTop: bring the card's header to the top of the view (used when the map opens a card); still: do not scroll.
      open(id, { toTop = false, still = false } = {}) {
        const before = current ? cards.find((c) => c.dataset.id === current) : null;
        const keepTop = before && !toTop ? before.getBoundingClientRect().top : null;
        current = id;
        if (id && hidden) api.show(true); // opening a card from the map brings the list back
        for (const c of cards) {
          const on = c.dataset.id === id;
          c.classList.toggle("open", on);
          if (on) c.fill(); else c.querySelector(".stk-body").replaceChildren();
        }
        marks(tabs); marks(index);
        if (opts.onOpen) opts.onOpen(id);
        const card = cards.find((c) => c.dataset.id === id);
        if (!card || still) return;
        // Bring the opened stack's header to where the reader is looking: the old one's place, or under the tabs.
        requestAnimationFrame(() => {
          const sc = scroller(el), top = sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top;
          const pad = tabs ? tabs.offsetHeight + 8 : 8;
          const target = keepTop !== null && keepTop > top ? keepTop : top + pad;
          sc.scrollBy({ top: card.getBoundingClientRect().top - target, behavior: "smooth" });
        });
      },
      // From the map: the clicked card opens (the open one closes); if it is already open, just scroll to it.
      goTo(id) {
        if (hidden) api.show(true);
        if (current === id) {
          const card = cards.find((c) => c.dataset.id === id), sc = scroller(el);
          const top = sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top;
          sc.scrollBy({ top: card.getBoundingClientRect().top - top - 8, behavior: "smooth" });
        } else api.open(id, { toTop: true });
      },
    };
    // With a title, the title is a toggle that hides the whole list, headers and all, or shows it again
    // with every card closed. The list starts open unless opts.collapsed.
    let hidden = !!opts.collapsed;
    const chevrons = svg("svg", { viewBox: "0 0 20 20", class: "stk-chev2", "aria-hidden": "true" }, svg("path", { d: "M4,4 L10,10 L16,4 M4,10 L10,16 L16,10" }));
    const titleBtn = h("button", { class: "stk-title", "aria-expanded": "false", onclick: () => api.show(hidden) }, h("h2", {}, opts.title || ""), chevrons);
    api.show = (on) => {
      hidden = !on;
      if (hidden && current) api.open(null);
      el.classList.toggle("collapsed", hidden);
      titleBtn.setAttribute("aria-expanded", String(!hidden));
    };
    el.classList.toggle("collapsed", hidden);
    if (opts.title) el.append(titleBtn);
    marks(tabs); marks(index);
    if (index) el.append(h("div", { class: "stk-grid" }, index, list)); else el.append(...(tabs ? [tabs] : []), list);
    return api;
  }

  return { build, NAVS, model, STACKS };
})();
