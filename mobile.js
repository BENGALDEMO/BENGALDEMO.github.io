// Phones only: a button in the bar opens the article (on the Long Context page, the document) over the page.
(() => {
  const thing = () => (document.body.classList.contains("lc") ? "document" : "article");
  const label = () => (document.body.classList.contains("m-article") ? `Close ${thing()}` : thing()[0].toUpperCase() + thing().slice(1));
  const sync = () => {
    const controls = document.querySelector(".bar .controls"), pane = document.querySelector(".v-article");
    if (!pane) document.body.classList.remove("m-article");
    if (!controls || !pane || controls.querySelector(".m-artbtn")) return;
    const b = document.createElement("button");
    b.className = "m-artbtn";
    b.textContent = label();
    b.onclick = () => { document.body.classList.toggle("m-article"); b.textContent = label(); };
    controls.prepend(b);
  };
  new MutationObserver(sync).observe(document.getElementById("app") || document.body, { childList: true, subtree: true });
  sync();
})();
