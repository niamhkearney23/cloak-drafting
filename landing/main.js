/* Cloak landing page. Small and offline: the contact links, the redaction sweep on the letter,
   the three states of the turning sheet, and the review rows.
   No network use. Never writes inline styles (CSP: style-src 'self'). */
(function () {
  "use strict";

  /* THE ONE PLACE TO SET THE CONTACT EMAIL. Replace YOUR-DOMAIN; nothing else needs editing. */
  var CONTACT_EMAIL = "hello@YOUR-DOMAIN";
  var CONTACT_SUBJECT = "Cloak pilot request";

  var root = document.documentElement;
  root.classList.add("js");
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hasIO = "IntersectionObserver" in window;

  /* ---------- contact links ---------- */
  $$("[data-contact]").forEach(function (a) {
    a.setAttribute("href", "mailto:" + CONTACT_EMAIL + "?subject=" + encodeURIComponent(a.dataset.subject || CONTACT_SUBJECT));
    if (a.hasAttribute("data-contact-text")) a.textContent = CONTACT_EMAIL;
  });

  /* ---------- the letter: bars sweep over each detail, one after another ---------- */
  var letter = $("#letter");
  if (letter) {
    var bars = $$(".rd", letter);
    var timers = [];
    var sweeps = 0;
    var swept = false;
    var clear = function () { timers.forEach(clearTimeout); timers = []; };
    var sweep = function (delay) {
      clear();
      sweeps++;
      if (reduced) { bars.forEach(function (b) { b.classList.add("on"); }); swept = true; return; }
      bars.forEach(function (b, i) {
        timers.push(setTimeout(function () { b.classList.add("on"); }, delay + i * 190));
      });
      timers.push(setTimeout(function () { swept = true; }, delay + bars.length * 190 + 500));
    };
    var reset = function () {
      clear();
      letter.classList.add("instant");
      bars.forEach(function (b) { b.classList.remove("on"); });
      void letter.offsetWidth;
      letter.classList.remove("instant");
      swept = false;
    };
    sweep(650);
    /* Once more: when the letter has been scrolled out of view and comes back, it is cloaked again. */
    if (hasIO && !reduced) {
      var io = new IntersectionObserver(function (en) {
        var e = en[0];
        if (!e.isIntersecting && swept && sweeps === 1) reset();
        else if (e.isIntersecting && !swept && sweeps === 1 && !timers.length) { sweep(250); io.disconnect(); }
      }, { threshold: 0 });
      io.observe(letter);
    }
  }

  /* ---------- the turn: the sheet takes the state of the note being read ---------- */
  var sheet = $("#tsheet");
  var steps = $$(".tstep");
  if (sheet && steps.length) {
    var current = -1;
    var setState = function (n) {
      if (n === current) return;
      current = n;
      sheet.setAttribute("data-state", String(n));
      steps.forEach(function (s, i) { s.classList.toggle("is-active", i === n); });
    };
    var pick = function () {
      var vh = window.innerHeight;
      var wrap = sheet.parentNode;
      var stacked = getComputedStyle(wrap).position === "sticky";
      /* the reading line: mid-screen beside the sheet, or just below it when the sheet sits on top */
      var bottom = wrap.getBoundingClientRect().bottom;
      var line = stacked ? bottom + (vh - bottom) * 0.5 : vh * 0.6;
      var n = 0;
      steps.forEach(function (s, i) { if (s.getBoundingClientRect().top < line) n = i; });
      setState(n);
    };
    var ticking = false;
    var onScroll = function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { ticking = false; pick(); });
    };
    setState(0);
    if (hasIO) {
      /* only listen to scrolling while the section is on screen */
      new IntersectionObserver(function (en) {
        if (en[0].isIntersecting) { window.addEventListener("scroll", onScroll, { passive: true }); pick(); }
        else window.removeEventListener("scroll", onScroll);
      }).observe($("#turn"));
    } else {
      window.addEventListener("scroll", onScroll, { passive: true });
    }
    window.addEventListener("resize", onScroll);
  }

  /* ---------- clause 3: the review rows ---------- */
  var rows = $$("#review tbody tr");
  var tally = $("#tally");
  var paint = function (tr) {
    var st = tr.getAttribute("data-state");
    var w = $(".w", tr);
    if (!w.dataset.real) w.dataset.real = w.textContent;
    w.textContent = "";
    if (st === "hide") {
      var t = document.createElement("span");
      t.className = "tag";
      t.textContent = "{{" + tr.getAttribute("data-tag") + "}}";
      w.appendChild(t);
    } else {
      w.textContent = w.dataset.real;
    }
    $$("button", tr).forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.v === st ? "true" : "false"); });
  };
  var count = function () {
    var left = 0, hidden = 0, fine = 0;
    rows.forEach(function (r) {
      var s = r.getAttribute("data-state");
      if (s === "hide") hidden++; else if (s === "fine") fine++; else left++;
    });
    var parts = [];
    if (hidden) parts.push(hidden + " hidden");
    if (fine) parts.push(fine + " kept as it is");
    var msg = left
      ? left + (left === 1 ? " still to decide" : " still to decide") + ". Export waits until none are left."
      : "All decided. The double check runs next.";
    tally.textContent = (parts.length ? parts.join(", ") + ". " : "") + msg;
  };
  rows.forEach(function (tr) {
    $$("button", tr).forEach(function (b) {
      b.addEventListener("click", function () {
        tr.setAttribute("data-state", b.dataset.v);
        paint(tr);
        if (tally) count();
      });
    });
  });
})();
