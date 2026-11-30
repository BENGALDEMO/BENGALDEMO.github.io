// Option 0's ReCCon home page, the first thing shown after "Verify model output with ReCCon": the whole
// pipeline as a map (from option 1), filling in stage by stage, every sentence with its own small map,
// the answer, then the reasoning chains as on the evidence board (option 2). Every value comes from the record.
window.Home = (() => {
  const { h, fmt, side, modelName, label, chainOrder, chainExplanation } = Kit;
  const NS = "http://www.w3.org/2000/svg";
  const REL = { support: "true", contradict: "false" };
  const letter = (check, c) => check.chain_labels[c] || c;
  const gated = (check) => !check.verify || check.verify.gated_out || !(check.verify.findings || []).length;
  const svg = (tag, attrs = {}, ...kids) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "style") el.style.cssText = v;
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  };

  // ---------- the map ----------
  // Model output, then "Initial Score" bracketing the chains and their scores, then "Verify and Reweigh"
  // bracketing the verification weights and the reweighing products, then the final score. The first time
  // the overview is drawn after the page loads, it plays in order (T): the pipes fill to the chains, which
  // fade in; the scores count up from 0, red until they pass 0.5; the weight bars fill slowly; each product
  // builds from its score, its weight and the result; then the final score counts up. Later draws (another
  // sentence, coming back) show it finished. Under the map, one plain-words summary per section.
  const COL = { start: [70, 124], chain: [212, 128], score: [342, 84], compare: [452, 64], weight: [572, 120], reweigh: [740, 160], final: [920, 140] };
  const YS = [104, 182, 260];
  const WIDTH = 1000;
  // When each part starts, in seconds; [start, duration] for the parts that count or fill.
  const T = {
    // s1, s2, s3: each section's summary under the map, shown about half a second before that section plays.
    start: 0.1, s1: 0.3, toChain: 0.85, chain: 1.15, toScore: 1.4, score: 1.65, count: [1.7, 0.8],
    s2: 2.7, toCompare: 3.25, compare: 3.5, toWeight: 3.85, weight: 4.1, bar: [4.2, 1.5], toReweigh: 5.75, reweigh: 6.0, rScore: 6.1, rWeight: 6.5, rMath: 6.9,
    s3: 7.3, toFinal: 7.85, final: 8.1, fMath: 8.3, fCount: [8.7, 0.8], line: [8.7, 1.8], verdict: 10.6, after: 11.0,
  };
  const at = (t) => `--d:${t.toFixed(2)}s`;
  const text = (x, y, cls, ...kids) => svg("text", { x, y, class: cls }, ...kids);
  // A number that counts up from 0 to its value; with color, red below 0.5 and green from 0.5.
  const counter = (x, y, cls, to, [start, dur], { dec = 2, prefix = "", color = false } = {}) =>
    svg("text", { x, y, class: `${cls} count`, style: at(start), "data-to": to, "data-dec": dec, "data-prefix": prefix, "data-start": start, "data-dur": dur, "data-color": color ? "1" : "" },
      `${prefix}${Number(to).toFixed(dec)}`);

  // Runs the counters in `root`, and slides the number line's markers (each from data-from to data-to,
  // its label and colour following), with the verdict under the line following the weighted average.
  // still: put everything at its value at once.
  function count(root, still) {
    const els = [...root.querySelectorAll(".count, .nl-mark")];
    const verdict = root.querySelector(".nl-verdict");
    const put = (el, v) => {
      if (el.classList.contains("nl-mark")) {
        el.style.left = `${(v * 100).toFixed(2)}%`;
        el.querySelector(".nl-num").textContent = v.toFixed(2);
        if (verdict && el.dataset.verdict) {
          verdict.querySelector(".nl-vscore").textContent = v.toFixed(2);
          verdict.querySelector(".nl-vword").textContent = v >= 0.5 ? "True" : "False";
          verdict.classList.toggle("true", v >= 0.5); verdict.classList.toggle("false", v < 0.5);
        }
      } else el.textContent = `${el.dataset.prefix}${v.toFixed(Number(el.dataset.dec))}`;
      if (el.dataset.color) { el.classList.toggle("true", v >= 0.5); el.classList.toggle("false", v < 0.5); }
    };
    const from = (el) => Number(el.dataset.from || 0);
    if (still) { for (const el of els) put(el, Number(el.dataset.to)); return; }
    for (const el of els) put(el, from(el));
    const t0 = performance.now();
    const tick = (now) => {
      const t = (now - t0) / 1000;
      let busy = false;
      for (const el of els) {
        const k = Math.max(0, Math.min(1, (t - Number(el.dataset.start)) / Number(el.dataset.dur)));
        // ease out: quick at first, slowing into the value (harder for the weighted average, data-ease 5)
        put(el, from(el) + (Number(el.dataset.to) - from(el)) * (1 - (1 - k) ** Number(el.dataset.ease || 3)));
        if (k < 1) busy = true;
      }
      if (busy && root.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // The numbers the map needs, in the chains' display order. With no second pass every chain weighs 1.
  function maths(check) {
    const judge = check.judge && check.judge.chains;
    const rows = chainOrder(check).map((c) => {
      const ch = check.chains.chains[c];
      const w = judge ? judge[c].t : 1;
      return { c, name: letter(check, c), model: modelName(ch.model), p: ch.p_true, w, pw: ch.p_true * w };
    });
    return { rows, judged: !!judge, top: rows.reduce((a, r) => a + r.pw, 0), bottom: rows.reduce((a, r) => a + r.w, 0), final: check.scores.reccon };
  }

  function map(check) {
    const m = maths(check);
    const born = performance.now(); // when the map started playing
    const nodes = {}, els = [], pipes = [];
    const box = (id, col, y, hgt, t, step, cls, ...kids) => {
      const [x, w] = COL[col];
      nodes[id] = { x, y, w };
      // A page can take the click itself (the vertical page opens that box's stack); otherwise, the kit's step.
      const stack = id === "start" ? "rewrite" : id === "compare" ? "compare" : /^w/.test(id) ? "questions" : /^(r|final)/.test(id) ? "judge" : "chains";
      // Clicks wait until the map has finished playing.
      els.push(svg("g", { class: `n ${cls || ""}`, style: at(t), onclick: (e) => {
        if (!e.currentTarget.closest(".home.still") && performance.now() - born < T.after * 1000) return;
        return window.Home.onBox ? window.Home.onBox(stack) : Kit.go({ step });
      } },
        svg("rect", { x: x - w / 2, y: y - hgt / 2, width: w, height: hgt, rx: 12 }),
        // A tinted copy of the box fades in over it when its stage is reached.
        svg("rect", { x: x - w / 2, y: y - hgt / 2, width: w, height: hgt, rx: 12, class: "hl" }),
        kids));
    };
    const skip = m.judged ? "" : "skip";
    box("start", "start", YS[1], 58, T.start, "judge", "gen", text(COL.start[0], YS[1] + 6, "t", "Unverified Text"));
    m.rows.forEach((r, i) => {
      const y = YS[i];
      let x = COL.chain[0];
      box(`c${i}`, "chain", y, 58, T.chain, "first", "appear", text(x, y - 3, "t", `Chain ${r.name}`), text(x, y + 17, "s", r.model));
      x = COL.score[0];
      box(`p${i}`, "score", y, 58, T.score, "first", "", counter(x, y + 8, "v", r.p, T.count, { color: true }));
      if (i === 2) {
        // Compare Scores: one box holding a small box per chain, green or red by its verdict; grey and dashed
        // when the scores were close enough that the second pass was skipped.
        const [cx] = COL.compare;
        box("compare", "compare", YS[1], 80, T.compare, "second", `compare ${skip}`,
          m.rows.map((q, k) => svg("rect", { x: cx - 14, y: YS[1] - 30 + k * 21, width: 28, height: 16, rx: 4, class: `cmp ${side(q.p)}`, style: at(T.compare + 0.12 * k) })));
      }
      const [wx, ww] = COL.weight;
      box(`w${i}`, "weight", y, 58, T.weight, "second", skip,
        counter(wx, y - 4, "v", r.w, T.bar),
        svg("rect", { x: wx - ww / 2 + 16, y: y + 10, width: ww - 32, height: 8, rx: 4, class: "bar-bg" }),
        svg("rect", { x: wx - ww / 2 + 16, y: y + 10, width: Math.max(2, (ww - 32) * Math.min(1, r.w)), height: 8, rx: 4, class: "bar", style: `${at(T.bar[0])};--dur:${T.bar[1]}s` }));
      x = COL.reweigh[0];
      box(`r${i}`, "reweigh", y, 58, T.reweigh, "final", "",
        svg("text", { x: x - 4, y: y - 6, class: `s fade num ${side(r.p)}`, style: `${at(T.rScore)};text-anchor:end` }, fmt(r.p)),
        svg("text", { x: x + 2, y: y - 6, class: "s fade", style: `${at(T.rWeight)};text-anchor:start` }, `× ${fmt(r.w)}`),
        svg("text", { x, y: y + 18, class: `v ${side(r.p)}`, style: at(T.rMath) }, `= ${r.pw.toFixed(3)}`));
    });
    box("final", "final", YS[1], 86, T.final, "final", "answer",
      svg("text", { x: COL.final[0], y: YS[1] - 16, class: "s fade", style: at(T.fMath) }, `${m.top.toFixed(3)} ÷ ${fmt(m.bottom)}`),
      counter(COL.final[0], YS[1] + 18, "v big", m.final, T.fCount, { color: true }));
    // Each pipe is drawn twice: a grey pipe, and over it the colour that runs along it into the next column.
    const pipe = (a, b, t, dashed) => {
      const A = nodes[a], B = nodes[b];
      const x1 = A.x + A.w / 2, x2 = B.x - B.w / 2, mx = (x1 + x2) / 2;
      const d = `M${x1},${A.y} C${mx},${A.y} ${mx},${B.y} ${x2},${B.y}`;
      pipes.push(svg("path", { d, class: `e ${dashed ? "skip" : ""}` }),
        dashed ? null : svg("path", { d, pathLength: "1", class: "flow", style: at(t) }));
    };
    [0, 1, 2].forEach((i) => {
      pipe("start", `c${i}`, T.toChain); pipe(`c${i}`, `p${i}`, T.toScore); pipe(`p${i}`, "compare", T.toCompare); pipe("compare", `w${i}`, T.toWeight, !m.judged);
      pipe(`w${i}`, `r${i}`, T.toReweigh, !m.judged); pipe(`r${i}`, "final", T.toFinal);
    });
    // A bracket over a group of columns: a line with its ends turned down and a point in the middle.
    const bracket = (from, to, label) => {
      const x1 = COL[from][0] - COL[from][1] / 2, x2 = COL[to][0] + COL[to][1] / 2, xm = (x1 + x2) / 2, y = 44;
      return [svg("path", { d: `M${x1},${y + 8} L${x1},${y} L${xm - 7},${y} L${xm},${y - 7} L${xm + 7},${y} L${x2},${y} L${x2},${y + 8}`, class: "brace" }),
        text(xm, 26, "head", label)];
    };
    const heads = [text(COL.start[0], 26, "head", "Provide a statement"), bracket("chain", "score", "Initial Score"),
      bracket("compare", "reweigh", "Verify and Reweigh"), text(COL.final[0], 26, "head", "Final Score"),
      text(COL.compare[0], YS[1] - 64, "head small", "Compare"), text(COL.compare[0], YS[1] - 50, "head small", "Scores")];
    return [svg("svg", { viewBox: `0 0 ${WIDTH} 300`, class: "home-map", role: "img", "aria-label": "The ReCCon pipeline" }, heads, pipes, els),
      summaries(), numberline(m)];
  }

  // A 0 to 1 line, as in the stacked cards option, under the map. The initial average slides out from 0 as
  // the scores count up; the weighted average slides from the initial average to the final score as it
  // counts up, and the verdict under the line follows it.
  function numberline(m) {
    const mean = m.rows.reduce((a, r) => a + r.p, 0) / m.rows.length;
    const mark = (cls, text, to, fromV, [start, dur], extra = {}) => h("span", {
      class: `nl-mark ${cls}`, style: at(start), "data-from": fromV, "data-to": to, "data-start": start, "data-dur": dur, ...extra,
    }, h("span", { class: "nl-dot" }), h("span", { class: "nl-text" }, text, " ", h("span", { class: "nl-num" }, to.toFixed(2))));
    return h("div", { class: "home-nl" },
      h("div", { class: "nl-scale" },
        h("div", { class: "nl-track" }, h("span", { class: "nl-half false" }), h("span", { class: "nl-half true" })),
        ["0", "0.5", "1"].map((t, k) => h("span", { class: "nl-end", style: `left:${k * 50}%` }, t)),
        h("span", { class: "nl-side false" }, "False"), h("span", { class: "nl-side true" }, "True"),
        mark("mean", "Initial Average", mean, 0, T.count),
        mark(`weighted ${side(m.final)}`, "Weighted Average", m.final, mean, T.line, { "data-color": "1", "data-verdict": "1", "data-ease": "5" })),
      // ReCCon's final verdict as one box: the final score in a filled square, the verdict beside it.
      h("div", { class: `nl-verdict ${side(m.final)}`, style: at(T.verdict) },
        h("span", { class: "nl-vscore" }, fmt(m.final)),
        h("span", { class: "nl-vtext" }, h("span", { class: "nl-vk" }, "ReCCon's Final Verdict"), h("span", { class: "nl-vword" }, m.final >= 0.5 ? "True" : "False"))));
  }

  // The three summaries, each under its section of the map and appearing with it; the grid's columns
  // follow the map's columns.
  function summaries() {
    const edge = (col, end) => ((COL[col][0] + (end ? 1 : -1) * COL[col][1] / 2) / WIDTH) * 100;
    const widths = [edge("chain"), edge("score", true) - edge("chain"), edge("compare") - edge("score", true),
      edge("reweigh", true) - edge("compare"), edge("final") - edge("reweigh", true), edge("final", true) - edge("final")];
    return h("div", { class: "home-sums", style: `grid-template-columns:${widths.map((w) => `${w.toFixed(2)}%`).join(" ")}` },
      h("div", { class: "sum s1", style: at(T.s1) }, "Three independent chains reason; each gives a truthfulness score."),
      h("div", { class: "sum s2", style: at(T.s2) }, "The chains reason about discrepancies and reweigh initial scores."),
      h("div", { class: "sum s3", style: at(T.s3) }, "A weighted mean is produced."));
  }

  // ---------- every sentence, each with its own small map ----------
  // A small map has the same shapes as the big one, coloured by that sentence's record: the input
  // blue as in Generate, the scores
  // green or red, the weights as bars filled to their weight, the products green or red and as strong as
  // the chain's weight, and the final score green or red. Skipped stages are empty outlines.
  function miniMap(check) {
    const m = maths(check);
    const max = Math.max(...m.rows.map((r) => r.w)) || 1;
    const shape = (x, y, w, hgt, cls, style) => svg("rect", { x: x - w / 2, y: y - hgt / 2, width: w, height: hgt, rx: 2.5, class: cls, style });
    const ys = [7, 20, 33];
    const lines = [
      ys.map((y) => svg("path", { d: `M14,20 L30,${y}`, class: "ln" })),        // the input to the chains
      ys.map((y) => svg("path", { d: `M46,${y} L66,${y} L72,20`, class: "ln" })),  // chains to scores to Compare Scores
      ys.map((y) => svg("path", { d: `M84,20 L91,${y} L136,${y}`, class: "ln" })), // Compare Scores to weights to products
      ys.map((y) => svg("path", { d: `M146,${y} L152,20`, class: "ln" })),        // the products to the final score
    ];
    return svg("svg", { viewBox: "0 0 168 40", class: "mini", "aria-hidden": "true" },
      lines,
      shape(8, 20, 12, 12, "gen"),
      shape(78, 20, 12, 36, m.judged ? "cmpbox" : "off"),
      m.rows.map((r, i) => [
        shape(38, ys[i], 16, 9, "ran"),
        shape(58, ys[i], 14, 9, side(r.p)),
        shape(78, ys[i] + (i - 1) * -1.5, 7, 7, side(r.p)),
        m.judged ? [shape(102, ys[i], 18, 9, "bar-bg"), shape(93 + 9 * Math.min(1, r.w), ys[i], 18 * Math.min(1, r.w), 9, "on")] : shape(102, ys[i], 18, 9, "off"),
        shape(128, ys[i], 18, 9, side(r.p), `opacity:${(0.25 + 0.75 * (r.w / max)).toFixed(2)}`),
      ]),
      shape(158, 20, 16, 14, side(m.final)));
  }

  // The model output, one numbered sentence per line with its small map on the right; the sentence being
  // checked is highlighted, and clicking another sentence checks that one. Options, for the vertical page:
  //   says: the line above the sentences (null for none); minis: false leaves the small maps' place empty;
  //   current: the sentence to highlight; onPick(id): what a click does instead of switching the check;
  //   flagged: a set of statement ids to mark at the far right of their rows; tint: colour each row by its
  //   final verdict; badge(id): true where the row shows a score badge instead of its small map.
  // A small version of the final verdict box: the score in a filled square, True or False beside it.
  const scoreBadge = (p) => h("span", { class: `home-badge ${side(p)}` }, h("b", {}, fmt(p)), h("span", {}, p >= 0.5 ? "True" : "False"));

  function sentences(ctx, checks, opts = {}) {
    const { answer, r } = ctx;
    const ids = answer.sentences.filter((s) => s.statement_id);
    const current = "current" in opts ? opts.current : r.s;
    const k = ids.findIndex((s) => s.statement_id === current);
    const byId = Object.fromEntries(ids.map((s, i) => [s.statement_id, { check: checks[i], n: i + 1 }]));
    const says = "says" in opts ? opts.says
      : ["ReCCon checks the model output one sentence at a time, and each sentence gets its own map. The map above is for ",
        h("b", {}, `sentence ${k + 1} of ${ids.length}`), ". Click another sentence to check it instead."];
    return h("div", { class: "home-passage" },
      says ? h("p", { class: "home-says" }, says) : null,
      h("div", { class: "home-lines" }, answer.sentences.map((s) => {
        const it = s.statement_id && byId[s.statement_id];
        const pick = () => (opts.onPick ? opts.onPick(s.statement_id) : Kit.go({ s: s.statement_id }));
        // tint: each checked row takes its final verdict's colour (green or red) instead of the purple pick.
        const tint = opts.tint && it ? side(it.check.scores.reccon) : "";
        return h("div", { class: `home-line ${s.statement_id === current ? "on" : ""} ${it ? "" : "unchecked"} ${tint ? `tint tint-${tint}` : ""}`, "data-id": s.statement_id || "",
          onclick: it ? pick : null },
          h("span", { class: "home-n" }, it ? it.n : ""),
          h("span", { class: "home-line-text" }, s.text),
          // badge(id): show the sentence's final score as a small verdict badge instead of its small map.
          it && opts.badge && opts.badge(s.statement_id) ? scoreBadge(it.check.scores.reccon)
            : it && opts.minis !== false ? miniMap(it.check) : h("span", { class: "mini" }),
          // The demo's pool statements get a mark at the far right, to remember which ones show ReCCon best.
          opts.flagged ? h("span", { class: "home-flag" }, it && opts.flagged.has(s.statement_id)
            ? [h("span", { class: "home-flag-mark", "aria-label": "Flagged" }, "!"), h("span", { class: "home-flag-tip" }, "This sentence was flagged for being interesting")] : null) : null);
      })));
  }

  // ---------- the reasoning chains, as on the evidence board ----------

  function board(kids, wire) {
    const el = h("div", { class: "board first-board" });
    const layer = document.createElementNS(NS, "svg");
    layer.setAttribute("class", "threads");
    el.append(layer, ...kids);
    const at = (x) => {
      const b = el.getBoundingClientRect(), r = x.getBoundingClientRect();
      return { l: r.left - b.left, t: r.top - b.top, b: r.bottom - b.top, cx: r.left - b.left + r.width / 2 };
    };
    const draw = () => {
      if (!el.isConnected) return;
      layer.setAttribute("width", el.scrollWidth);
      layer.setAttribute("height", el.scrollHeight);
      layer.replaceChildren(...wire(el, at).map((d) => svg("path", { d, class: "thread" })));
    };
    new ResizeObserver(() => requestAnimationFrame(draw)).observe(el);
    return el;
  }

  // Clicking a claim marks the article sentence that shares the most of its words, and scrolls the
  // article pane to it; clicking it again clears the mark. Claims are paraphrased, so the match is by
  // overlapping words, and a claim with too little overlap marks nothing.
  const STOP = new Set("the a an of to in and or for on at by with from that this is are was were be been as it its their his her they them which who has have had not no but into than over also more most such these those".split(" "));
  const words = (t) => (t.toLowerCase().match(/[a-z0-9][a-z0-9%]*/g) || []).filter((w) => w.length > 2 && !STOP.has(w));
  let marked = null; // [paragraph, its text before the mark]
  // The article sentence sharing the most of a claim's words, or null when too few are shared.
  function bestMatch(text) {
    const pane = document.querySelector(".ask-article");
    if (!pane) return null;
    const want = new Set(words(text));
    let best = null;
    for (const p of pane.querySelectorAll(".paper > p")) {
      const t = p.textContent;
      let from = 0;
      for (const sent of t.split(/(?<=[.!?]["”’)]?)\s+(?=["“‘(]?[A-Z0-9])/)) {
        const i = t.indexOf(sent, from);
        from = i + sent.length;
        const got = new Set(words(sent));
        let hit = 0;
        for (const w of want) if (got.has(w)) hit++;
        const score = want.size ? hit / want.size : 0;
        if (!best || score > best.score) best = { p, t, i, len: sent.length, score };
      }
    }
    return best && best.score >= 0.3 ? best : null;
  }
  const canFind = (text) => !!bestMatch(text);
  function findInArticle(text, card) {
    const pane = document.querySelector(".ask-article");
    const again = card.classList.contains("found");
    if (marked) { marked[0].textContent = marked[1]; marked = null; }
    for (const c of document.querySelectorAll(".bcard.found")) c.classList.remove("found");
    if (!pane || again) return;
    const want = new Set(words(text));
    let best = null;
    for (const p of pane.querySelectorAll(".paper > p")) {
      const t = p.textContent;
      // Sentences end at . ! or ? followed by a space and a capital, so "53.2" stays whole.
      let from = 0;
      for (const sent of t.split(/(?<=[.!?]["”’)]?)\s+(?=["“‘(]?[A-Z0-9])/)) {
        const i = t.indexOf(sent, from);
        from = i + sent.length;
        const got = new Set(words(sent));
        let hit = 0;
        for (const w of want) if (got.has(w)) hit++;
        const score = want.size ? hit / want.size : 0;
        if (!best || score > best.score) best = { p, t, i, len: sent.length, score };
      }
    }
    if (!best || best.score < 0.3) return;
    marked = [best.p, best.t];
    const mark = h("mark", { class: "kit-quote" }, best.t.slice(best.i, best.i + best.len));
    best.p.replaceChildren(best.t.slice(0, best.i), mark, best.t.slice(best.i + best.len));
    card.classList.add("found");
    mark.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function chainsBoard(ctx) {
    const { check } = ctx;
    const chains = check.chains.chains, claims = check.claims || {};
    const judge = check.judge && check.judge.chains;
    const reading = h("div", { class: "reading" });
    let open = null;
    const show = (c) => {
      open = open === c ? null : c;
      for (const t of reading.parentElement.querySelectorAll(".token")) t.classList.toggle("on", t.dataset.c === open);
      reading.replaceChildren();
      if (!open) return;
      reading.append(h("h3", {}, label(check, open), h("span", { class: "muted" }, ` · ${modelName(chains[open].model)}`)),
        h("p", { class: "explain" }, chainExplanation(chains[open].raw)));
    };
    const cols = chainOrder(check).map((c) => {
      const ch = chains[c] || {};
      const facts = (claims[c] && claims[c].claims) || [];
      return h("div", { class: "col" },
        h("div", { class: "token", "data-c": c, title: "Show this chain's explanation", onclick: () => show(c) },
          h("span", { class: "disc" }, letter(check, c)),
          h("div", {}, h("div", { class: "tname" }, label(check, c)), h("div", { class: "muted" }, modelName(ch.model))),
          // With a second pass, the chain's reweighing on one line, the product in the chain's colour;
          // without one, just its score.
          judge && judge[c] ? h("div", { class: "tmath" }, `${fmt(ch.p_true)} × ${fmt(judge[c].t)} = `, h("b", { class: side(ch.p_true) }, (ch.p_true * judge[c].t).toFixed(3)))
            : h("div", { class: `bigp ${side(ch.p_true)}` }, fmt(ch.p_true))),
        h("div", { class: "hang" }, facts.map((f) => {
          const card = h("div", { class: "bcard claim", onclick: () => findInArticle(f.text, card) },
            h("span", { class: `pin ${REL[f.relation] || "none"}` }), h("p", {}, f.text));
          return card;
        })));
    });
    const b = board(cols, (el, at) => {
      const out = [];
      for (const col of el.querySelectorAll(".col")) {
        const d = at(col.querySelector(".disc"));
        for (const card of col.querySelectorAll(".bcard")) {
          const r = at(card), y = r.t + 26;
          out.push(`M${d.cx},${d.b} L${d.cx},${y - 14} Q${d.cx},${y} ${d.cx + 14},${y} L${r.l + 1},${y}`);
        }
      }
      return out;
    });
    const key = h("div", { class: "key" }, h("span", {}, h("i", { class: "dot true" }), "supports the statement"),
      h("span", {}, h("i", { class: "dot false" }), "contradicts it"), h("span", {}, h("i", { class: "dot none" }), "neither"));
    return [key, b, reading];
  }

  // ---------- the page ----------

  // The second pass's tally and the final score, then the three reasoning chains.
  function rest(ctx) {
    const { check } = ctx;
    const { reccon } = check.scores;
    const verdict = (p) => (p >= 0.5 ? "Supported" : "Not supported");
    const findings = (check.verify && check.verify.findings) || [];
    const own = findings.map((f) => (f.candidate_verdicts || []).find((c) => c.from_R)).filter(Boolean);
    const refuted = own.filter((c) => c.verdict === "refuted").length, supported = own.filter((c) => c.verdict === "supported").length;
    return [
      h("h2", { class: "home-h" }, "Each chain's reasoning, broken into atomic claims"),
      h("p", { class: "home-sub" }, "Green claims support the sentence, red ones contradict it."),
      chainsBoard(ctx)];
  }

  let played = false;
  async function render(ctx) {
    const checks = await ctx.checks();
    // It plays the first time it is drawn after the page loads; after that it is shown finished.
    const still = played;
    played = true;
    const body = h("div", { class: `home ${still ? "still" : ""}` }, map(ctx.check), sentences(ctx, checks), rest(ctx));
    requestAnimationFrame(() => count(body, still || reduced()));
    return { controls: null, body }; // the sentence lines replace the sentence picker
  }
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  return {
    name: "Overview",
    next: "Investigate each ReCCon stage more closely",
    title: "ReCCon verification",
    showOutput: false, // the map comes first; the steps still show the model output
    render,
    // The pieces, for a page that lays them out itself (the vertical page), and the map's timeline.
    map, sentences, rest, count, reduced, T, find: findInArticle, canFind,
  };
})();
