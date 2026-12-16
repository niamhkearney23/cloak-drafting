/* Runs before first paint (tiny, no network). Marks the page as scripted, notes reduced motion,
   and shows the loading screen only on the first visit in this browser session. */
(function () {
  var d = document.documentElement;
  d.classList.add("js");
  var rm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (rm) { d.classList.add("rm"); return; }
  try {
    if (!window.sessionStorage.getItem("cloak-seen") && document.getElementById !== undefined && /index\.html$|\/$/.test(location.pathname)) {
      d.classList.add("is-loading");
      window.sessionStorage.setItem("cloak-seen", "1");
    }
  } catch (e) { /* storage blocked: no loading screen */ }
})();
