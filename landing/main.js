/* Cloak landing page. Small: contact link, announcement bar, menu, tabbed carousel demo, small toys.
   No network use. No inline styles are written (CSP: style-src 'self'). */
(function () {
  "use strict";

  /* THE ONE PLACE TO SET THE CONTACT EMAIL. Replace YOUR-DOMAIN, nothing else needs editing. */
  var CONTACT_EMAIL = "hello@YOUR-DOMAIN";
  var CONTACT_SUBJECT = "Cloak pilot request";

  var root = document.documentElement;
  root.classList.add("js");
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* contact links */
  $$("[data-contact]").forEach(function (a) {
    a.setAttribute("href", "mailto:" + CONTACT_EMAIL + "?subject=" + encodeURIComponent(a.dataset.subject || CONTACT_SUBJECT));
    if (a.hasAttribute("data-contact-text")) a.textContent = CONTACT_EMAIL;
  });

  /* announcement bar */
  var bar = $("[data-announce]"), close = $("[data-announce-close]");
  if (bar && close) close.addEventListener("click", function () { bar.hidden = true; });

  /* tags, drawn as redaction bars with dimmed braces */
  function tagNode(name) {
    var t = document.createElement("span");
    t.className = "tag";
    var a = document.createElement("span"); a.className = "br"; a.textContent = "{{";
    var b = document.createElement("span"); b.className = "br"; b.textContent = "}}";
    t.appendChild(a); t.appendChild(document.createTextNode(name)); t.appendChild(b);
    return t;
  }
  function setEnt(el, mode, animate) {
    if (!el.dataset.cls) el.dataset.cls = el.classList.contains("unsure") ? "unsure" : "real";
    el.classList.remove("real", "unsure", "flip");
    el.textContent = "";
    if (mode === "tag") el.appendChild(tagNode(el.dataset.tag));
    else { el.textContent = el.dataset.real; el.classList.add(el.dataset.cls); }
    if (animate) { void el.offsetWidth; el.classList.add("flip"); }
  }

  /* ---------- tabbed demo with carousels ---------- */
  var tabs = $$('[role="tab"]'), steps = $$(".step");
  var pauseBtn = $("#pause"), pauseLabel = $("#pause-label"), strip = $("#strip");
  var cur = { step: 0, slide: 0 };
  var info = steps.map(function (st) {
    return { el: st, track: $(".track", st), slides: $$(".slide", st), subs: $$(".sub", st), count: $(".count", st) };
  });

  function setPaused(p) {
    if (p) root.setAttribute("data-paused", ""); else root.removeAttribute("data-paused");
    if (pauseBtn) {
      pauseBtn.setAttribute("aria-pressed", p ? "true" : "false");
      pauseLabel.textContent = p ? "Play demo" : "Pause demo";
    }
  }
  function restartStrip() {
    if (!strip) return;
    strip.classList.remove("run"); void strip.offsetWidth; strip.classList.add("run");
  }
  /* update the controls and the little reveal animation for a slide */
  function mark(si, n) {
    var d = info[si];
    d.subs.forEach(function (b, j) { b.setAttribute("aria-current", j === n ? "true" : "false"); });
    d.count.textContent = (n + 1) + " / " + d.slides.length;
    d.slides.forEach(function (s, j) {
      if (j !== n) s.classList.remove("go");
      else if (!s.classList.contains("go")) { void s.offsetWidth; s.classList.add("go"); }
    });
    cur.slide = n;
  }
  function go(si, n, user) {
    var d = info[si], changed = si !== cur.step;
    if (changed) {
      cur.step = si;
      tabs.forEach(function (t, k) { t.setAttribute("aria-selected", k === si ? "true" : "false"); t.tabIndex = k === si ? 0 : -1; });
      info.forEach(function (x, k) { x.el.classList.toggle("on", k === si); });
    }
    mark(si, n);
    var w = d.track.clientWidth;
    d.track.scrollTo({ left: n * w, behavior: (changed || reduced) ? "auto" : "smooth" });
    if (user) setPaused(true);
    restartStrip();
  }
  function advance() {
    var d = info[cur.step];
    if (cur.slide + 1 < d.slides.length) go(cur.step, cur.slide + 1, false);
    else go((cur.step + 1) % info.length, 0, false);
  }

  if (tabs.length && info.length) {
    tabs.forEach(function (t, n) {
      t.addEventListener("click", function () { go(n, 0, true); });
      t.addEventListener("keydown", function (e) {
        var k = e.key, to = -1;
        if (k === "ArrowRight" || k === "ArrowDown") to = (n + 1) % tabs.length;
        else if (k === "ArrowLeft" || k === "ArrowUp") to = (n + tabs.length - 1) % tabs.length;
        else if (k === "Home") to = 0;
        else if (k === "End") to = tabs.length - 1;
        if (to > -1) { e.preventDefault(); go(to, 0, true); tabs[to].focus(); }
      });
    });
    info.forEach(function (d, si) {
      d.subs.forEach(function (b, j) { b.addEventListener("click", function () { go(si, j, true); }); });
      $$(".arr", d.el).forEach(function (b) {
        b.addEventListener("click", function () {
          var n = d.slides.length, to = (cur.slide + Number(b.dataset.dir) + n) % n;
          go(si, to, true);
        });
      });
      var t;
      d.track.addEventListener("scroll", function () {
        clearTimeout(t);
        t = setTimeout(function () {
          var w = d.track.clientWidth; if (!w || si !== cur.step) return;
          var n = Math.round(d.track.scrollLeft / w);
          if (n !== cur.slide && n >= 0 && n < d.slides.length) mark(si, n);
        }, 70);
      }, { passive: true });
      ["pointerdown", "touchstart", "wheel"].forEach(function (ev) {
        d.track.addEventListener(ev, function () { setPaused(true); }, { passive: true });
      });
      d.track.addEventListener("keydown", function (e) {
        var n = d.slides.length;
        if (e.key === "ArrowRight") { e.preventDefault(); go(si, (cur.slide + 1) % n, true); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); go(si, (cur.slide + n - 1) % n, true); }
      });
    });
    if (pauseBtn) pauseBtn.addEventListener("click", function () {
      setPaused(pauseBtn.getAttribute("aria-pressed") !== "true");
    });
    document.addEventListener("animationend", function (e) {
      if (e.animationName === "prog" && strip && strip.contains(e.target) && !reduced) advance();
    });
    window.addEventListener("resize", function () {
      var d = info[cur.step]; d.track.scrollTo({ left: cur.slide * d.track.clientWidth, behavior: "auto" });
    });
    mark(0, 0);
    restartStrip();
  }

  /* ---------- feature: languages ---------- */
  $$("#langs .lang").forEach(function (b) {
    var n = $(".nm", b);
    b.addEventListener("click", function () {
      var on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", on ? "true" : "false");
      n.textContent = "";
      if (on) n.appendChild(tagNode(n.dataset.tag)); else n.textContent = n.dataset.real;
    });
  });

  /* ---------- feature: a person decides ---------- */
  var decs = $$("#decide .dec"), tally = $("#tally");
  function paint(d) {
    var v = $(".val", d), st = d.dataset.state;
    v.textContent = "";
    if (st === "hide") v.appendChild(tagNode(d.dataset.tag));
    else {
      var s = document.createElement("span");
      s.className = st === "fine" ? "real" : "unsure";
      s.textContent = d.dataset.real; v.appendChild(s);
    }
    $$("button", d).forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.v === st ? "true" : "false"); });
  }
  function count() {
    var h = 0, f = 0, w = 0;
    decs.forEach(function (d) { var s = d.dataset.state; if (s === "hide") h++; else if (s === "fine") f++; else w++; });
    tally.innerHTML = "";
    var bar = $("#rev-bar"); if (bar) bar.value = h + f;
    var rv = document.createElement("b"); rv.textContent = (h + f) + " of " + decs.length;
    tally.appendChild(rv); tally.appendChild(document.createTextNode(" reviewed  \u00b7  "));
    [[h, " hidden"], [f, " kept visible"], [w, " waiting"]].forEach(function (p, n) {
      if (n) tally.appendChild(document.createTextNode("  ·  "));
      var b = document.createElement("b"); b.textContent = p[0];
      tally.appendChild(b); tally.appendChild(document.createTextNode(p[1]));
    });
  }
  decs.forEach(function (d) {
    paint(d);
    $$("button", d).forEach(function (b) {
      b.addEventListener("click", function () { d.dataset.state = b.dataset.v; paint(d); count(); });
    });
  });
  if (tally) count();

  /* ---------- feature: Normal or Strict ---------- */
  var stl = $("#st-line");
  if (stl) $$("[data-mode]").forEach(function (b) {
    b.addEventListener("click", function () {
      var strict = b.dataset.mode === "strict";
      $$("[data-mode]").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      $$(".st", stl).forEach(function (s) {
        if (!s.dataset.real) s.dataset.real = s.textContent;
        s.textContent = "";
        if (strict) s.appendChild(tagNode(s.dataset.tag)); else s.textContent = s.dataset.real;
      });
    });
  });

  /* ---------- header: menu, hide on scroll down ---------- */
  var hdr = $("#hdr"), mbtn = $("#menu-btn"), menu = $("#menu");
  function menuOpen(o) { menu.hidden = !o; mbtn.setAttribute("aria-expanded", o ? "true" : "false"); }
  if (mbtn && menu) {
    mbtn.addEventListener("click", function () { menuOpen(menu.hidden); });
    $$("a", menu).forEach(function (a) { a.addEventListener("click", function () { menuOpen(false); }); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !menu.hidden) { menuOpen(false); mbtn.focus(); } });
  }
  var lastY = window.scrollY, tick = false;
  window.addEventListener("scroll", function () {
    if (tick) return; tick = true;
    requestAnimationFrame(function () {
      var y = window.scrollY, menuIsOpen = menu && !menu.hidden;
      if (hdr) hdr.classList.toggle("away", y > 120 && y > lastY + 4 && !menuIsOpen && !hdr.contains(document.activeElement));
      if (hdr && y < lastY - 4) hdr.classList.remove("away");
      lastY = y; tick = false; floatCheck(y);
    });
  }, { passive: true });
  if (hdr) hdr.addEventListener("focusin", function () { hdr.classList.remove("away"); });

  /* ---------- floating pill (phones; CSS hides it on wide screens) ---------- */
  var fl = $("#float"), flx = $("#float-x"), flDone = false, pilotSeen = false;
  function floatCheck(y) {
    if (!fl) return;
    fl.classList.toggle("show", !flDone && !pilotSeen && (y || window.scrollY) > 560);
  }
  if (fl) {
    flx.addEventListener("click", function () { flDone = true; floatCheck(); });
    var pil = $("#pilot");
    if (pil && "IntersectionObserver" in window) new IntersectionObserver(function (en) {
      pilotSeen = en[0].isIntersecting; floatCheck();
    }, { threshold: 0.15 }).observe(pil);
  }
})();
