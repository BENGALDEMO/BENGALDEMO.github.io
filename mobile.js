// Phones only: an "Article" button in the bar opens the article over the page, where it cannot sit beside it.
(() => {
  const sync = () => {
    const controls = document.querySelector(".bar .controls"), pane = document.querySelector(".v-article");
    if (!pane) document.body.classList.remove("m-article");
    if (!controls || !pane || controls.querySelector(".m-artbtn")) return;
    const b = document.createElement("button");
    b.className = "m-artbtn";
    b.textContent = document.body.classList.contains("m-article") ? "Close article" : "Article";
    b.onclick = () => { b.textContent = document.body.classList.toggle("m-article") ? "Close article" : "Article"; };
    controls.prepend(b);
  };
  new MutationObserver(sync).observe(document.getElementById("app") || document.body, { childList: true, subtree: true });
  sync();
})();
