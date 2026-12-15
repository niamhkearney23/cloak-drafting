/* Cloak landing page. Small and offline: the contact links, the header, the redaction sweep on
   the letter, the three-position switch of the turning sheet, and the review rows.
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

  /* ---------- header: clear on the hero, dark glass once scrolled, white past the hero ---------- */
  var hdr = $("#hdr");
  var hero = $(".hero");
  if (hdr && hero) {
    var paintHdr = function () {
      var y = window.scrollY || window.pageYOffset;
      var past = hero.getBoundingClientRect().bottom <= hdr.offsetHeight;
      hdr.classList.toggle("is-solid", past);
      hdr.classList.toggle("is-dim", !past && y > 8);
    };
    var hTick = false;
    window.addEventListener("scroll", function () {
      if (hTick) return;
      hTick = true;
      requestAnimationFrame(function () { hTick = false; paintHdr(); });
    }, { passive: true });
    window.addEventListener("resize", paintHdr);
    paintHdr();
  }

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
        timers.push(setTimeout(function () { b.classList.add("on"); }, delay + i * 170));
      });
      timers.push(setTimeout(function () { swept = true; timers = []; }, delay + bars.length * 170 + 500));
    };
    var reset = function () {
      clear();
      letter.classList.add("instant");
      bars.forEach(function (b) { b.classList.remove("on"); });
      void letter.offsetWidth;
      letter.classList.remove("instant");
      swept = false;
    };
    sweep(1100);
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

  /* ---------- the turn: a three-position switch over one sheet ---------- */
  var sheet = $("#tsheet");
  var sw = $("#switch");
  if (sheet && sw) {
    var btns = $$("button", sw);
    var legend = $$("#legend li");
    var live = $("#turn-live");
    var words = [
      "As written: the letter as it is on your computer, with Tan Ah Kow, Gudang Lima Sdn Bhd and RM 48,500.00 in it.",
      "What the AI sees: every detail is a tag. Tan Ah Kow is PERSON_1, the company is COMPANY_1, the sum is AMOUNT_1.",
      "Restored: the real details are back, and the AI's new paragraph about Tan Ah Kow and Gudang Lima Sdn Bhd has them too. No tag left over, none invented."
    ];
    var auto = [];
    var stopAuto = function () { auto.forEach(clearTimeout); auto = []; };
    var setState = function (n, announce) {
      sheet.setAttribute("data-state", String(n));
      sw.setAttribute("data-state", String(n));
      btns.forEach(function (b, i) { b.setAttribute("aria-pressed", i === n ? "true" : "false"); });
      legend.forEach(function (li, i) { li.classList.toggle("is-on", i === n); });
      if (announce && live) live.textContent = words[n];
    };
    btns.forEach(function (b, i) {
      b.addEventListener("click", function () {
        stopAuto();
        if (live && !live.hasAttribute("aria-live")) live.setAttribute("aria-live", "polite");
        setState(i, true);
      });
    });
    /* "See it restore" in the hero: go to the sheet and show it restored */
    $$("[data-show]").forEach(function (a) {
      a.addEventListener("click", function () {
        stopAuto();
        played = true;
        setState(parseInt(a.getAttribute("data-show"), 10), true);
      });
    });
    setState(0, false);
    /* Once, when it first comes into view: As written, then the AI's copy, then restored. */
    var played = false;
    if (hasIO && !reduced) {
      var tio = new IntersectionObserver(function (en) {
        if (!en[0].isIntersecting || played) return;
        played = true;
        tio.disconnect();
        auto.push(setTimeout(function () { setState(1, false); }, 900));
        auto.push(setTimeout(function () { setState(2, false); }, 3400));
      }, { threshold: 0.55 });
      tio.observe(sheet);
    }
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
      ? left + " still to decide. Export waits until none are left."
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
