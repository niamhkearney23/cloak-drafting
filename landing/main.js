/* Cloak: the art of disappearing. Everything on the page except the canvas dissolve (dissolve.js).
   No network use. Never writes style attributes from markup: dynamic values go through
   element.style.setProperty (CSSOM), which the CSP (style-src 'self') allows. */
(function () {
  "use strict";

  /* THE ONE PLACE TO SET THE CONTACT EMAIL. Replace YOUR-DOMAIN; nothing else needs editing. */
  var CONTACT_EMAIL = "hello@YOUR-DOMAIN";
  var CONTACT_SUBJECT = "Cloak pilot access";

  var root = document.documentElement;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  var reduced = root.classList.contains("rm") ||
    (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var finePointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  var hasIO = "IntersectionObserver" in window;
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var smooth = function (a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  /* ---------- contact links ---------- */
  $$("[data-contact]").forEach(function (a) {
    a.setAttribute("href", "mailto:" + CONTACT_EMAIL + "?subject=" + encodeURIComponent(CONTACT_SUBJECT));
    if (a.hasAttribute("data-contact-text")) a.textContent = CONTACT_EMAIL;
  });

  /* ---------- header: solid once past the top, hides on the way down ---------- */
  var hdr = $("#hdr");
  if (hdr) {
    var lastY = window.scrollY;
    var hdrTick = false;
    var paintHdr = function () {
      hdrTick = false;
      var y = window.scrollY;
      hdr.classList.toggle("is-solid", y > 40);
      if (Math.abs(y - lastY) > 6) {
        hdr.classList.toggle("is-hidden", y > lastY && y > window.innerHeight * 0.6 && !hdr.contains(document.activeElement));
        lastY = y;
      }
    };
    window.addEventListener("scroll", function () {
      if (!hdrTick) { hdrTick = true; requestAnimationFrame(paintHdr); }
    }, { passive: true });
    paintHdr();
  }

  /* ---------- 01 the opening ---------- */
  var hero = $(".hero");
  var bust = $("#bust");
  var bustImg = $("#bustImg");
  var blindTag = $("#blindTag");
  var TAG = "{{PERSON_1}}";

  var typeTag = function () {
    if (!blindTag) return;
    hero.classList.add("is-typing");
    var i = 0;
    var step = function () {
      i++;
      blindTag.textContent = TAG.slice(0, i);
      if (i < TAG.length) setTimeout(step, i < 2 ? 140 : 85 + Math.random() * 50);
      else { hero.classList.remove("is-typing"); hero.classList.add("is-typed"); }
    };
    setTimeout(step, 200);
  };

  var startHero = function () {
    if (!hero || hero.classList.contains("is-on")) return;
    if (reduced) { hero.classList.add("is-on", "is-typed"); return; }
    if (blindTag) blindTag.textContent = "";
    void hero.offsetWidth;
    hero.classList.add("is-on");
    setTimeout(typeTag, 1450);
  };

  /* the loading screen: only until the statue is ready, never more than about 1.5s */
  var loader = $("#loader");
  var imgReady = new Promise(function (res) {
    if (!bustImg) return res();
    if (bustImg.complete && bustImg.naturalWidth) return res();
    bustImg.addEventListener("load", res, { once: true });
    bustImg.addEventListener("error", res, { once: true });
  }).then(function () {
    return bustImg && bustImg.decode ? bustImg.decode().catch(function () {}) : null;
  });
  var timeout = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  if (root.classList.contains("is-loading") && loader) {
    var t0 = performance.now();
    Promise.race([Promise.all([imgReady, timeout(650)]), timeout(1400)]).then(function () {
      loader.classList.add("is-out");
      setTimeout(function () { root.classList.remove("is-loading"); }, 650);
      setTimeout(startHero, 120);
    });
    void t0;
  } else {
    Promise.race([imgReady, timeout(900)]).then(startHero);
  }

  /* the statue follows the cursor; the bar lives inside the same box, so it stays on her eyes */
  if (bust && !reduced) {
    var tgt = { rx: 0, ry: 0, tx: 0, ty: 0 };
    var cur = { rx: 0, ry: 0, tx: 0, ty: 0 };
    var heroVisible = true;
    var running = false;
    var t = 0;
    var frame = function (now) {
      if (!heroVisible) { running = false; return; }
      t = now / 1000;
      var y = window.scrollY;
      var vh = window.innerHeight;
      var drift = Math.sin(t * 0.32) * 0.5;
      cur.rx += (tgt.rx - cur.rx) * 0.06;
      cur.ry += (tgt.ry - cur.ry) * 0.06;
      cur.tx += (tgt.tx - cur.tx) * 0.06;
      cur.ty += (tgt.ty - cur.ty) * 0.06;
      var sy = clamp(y / vh, 0, 1.2);
      bust.style.setProperty("--rx", (cur.rx + sy * 2).toFixed(3) + "deg");
      bust.style.setProperty("--ry", (cur.ry + drift).toFixed(3) + "deg");
      bust.style.setProperty("--tx", cur.tx.toFixed(2) + "px");
      bust.style.setProperty("--ty", (cur.ty + y * 0.22).toFixed(2) + "px");
      bust.style.setProperty("--s", (1 + sy * 0.05).toFixed(4));
      requestAnimationFrame(frame);
    };
    var kick = function () { if (!running && heroVisible) { running = true; requestAnimationFrame(frame); } };
    if (finePointer) {
      window.addEventListener("pointermove", function (e) {
        var x = e.clientX / window.innerWidth - 0.5;
        var yy = e.clientY / window.innerHeight - 0.5;
        tgt.ry = x * 7;
        tgt.rx = -yy * 4.5;
        tgt.tx = -x * 22;
        tgt.ty = -yy * 14;
      }, { passive: true });
    }
    if (hasIO) {
      new IntersectionObserver(function (en) {
        heroVisible = en[0].isIntersecting;
        kick();
      }).observe(hero);
    }
    kick();
  }

  /* ---------- the cursor becomes a small redaction bar over sensitive text ---------- */
  var cbar = $("#cursorBar");
  if (cbar && finePointer && !reduced) {
    var cOn = false;
    window.addEventListener("pointermove", function (e) {
      var over = e.target && e.target.closest && e.target.closest(".pii:not(.x)");
      if (over) {
        cbar.style.setProperty("--cx", e.clientX + "px");
        cbar.style.setProperty("--cy", e.clientY + "px");
      }
      if (!!over !== cOn) { cOn = !!over; cbar.classList.toggle("is-on", cOn); }
    }, { passive: true });
  }

  /* ---------- 02 the letter: drag the bar, or tap a detail ---------- */
  var doc = $("#doc");
  var sweep = $("#sweep");
  var piis = $$("#docText .pii");
  var tallyN = $("#tallyN");
  var tallyWords = $("#tallyWords");
  var total = piis.length;
  var sweepY = 0;
  var announceTimer = null;

  var hiddenCount = function () { return piis.filter(function (p) { return p.classList.contains("x"); }).length; };
  var docChanged = function () { document.dispatchEvent(new CustomEvent("cloak:docchange")); };
  var paintTally = function () {
    var n = hiddenCount();
    if (tallyN) tallyN.textContent = String(n);
    clearTimeout(announceTimer);
    announceTimer = setTimeout(function () {
      if (tallyWords) tallyWords.textContent = n + " of " + total + " details hidden." + (n === total ? " The demand is still all there." : "");
    }, 250);
    if (sweep) {
      sweep.setAttribute("aria-valuetext", (sweepY <= 0 ? "At the top of the letter. " : "") + n + " of " + total + " details hidden.");
      sweep.classList.toggle("is-done", n === total);
    }
  };
  var redact = function (p, animate) {
    if (p.classList.contains("x") || p.classList.contains("going")) return;
    if (!p.dataset.real) p.dataset.real = p.textContent;
    var finish = function () {
      p.classList.remove("going");
      p.classList.add("x");
      p.textContent = "{{" + p.getAttribute("data-tag") + "}}";
      paintTally();
      docChanged();
    };
    if (animate && !reduced) { p.classList.add("going"); setTimeout(finish, 250); }
    else finish();
  };
  var unredact = function (p) {
    p.classList.remove("x", "going");
    if (p.dataset.real) p.textContent = p.dataset.real;
  };
  var setSweep = function (y) {
    if (!doc || !sweep) return;
    var h = doc.offsetHeight;
    sweepY = clamp(y, 0, h);
    sweep.style.setProperty("--sy", sweepY.toFixed(1) + "px");
    sweep.setAttribute("aria-valuenow", String(Math.round(sweepY / h * 100)));
    var top = doc.getBoundingClientRect().top;
    piis.forEach(function (p) {
      if (p.classList.contains("x") || p.classList.contains("going")) return;
      var r = p.getClientRects()[0];
      if (r && r.top + r.height * 0.5 - top <= sweepY) redact(p, true);
    });
    paintTally();
  };

  if (doc && sweep) {
    var dragging = false;
    var grabOffset = 0;
    sweep.addEventListener("pointerdown", function (e) {
      dragging = true;
      sweep.setPointerCapture(e.pointerId);
      grabOffset = e.clientY - (doc.getBoundingClientRect().top + sweepY);
      e.preventDefault();
    });
    sweep.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      setSweep(e.clientY - doc.getBoundingClientRect().top - grabOffset);
    });
    var stop = function () { dragging = false; };
    sweep.addEventListener("pointerup", stop);
    sweep.addEventListener("pointercancel", stop);
    sweep.addEventListener("keydown", function (e) {
      var line = parseFloat(getComputedStyle(doc).fontSize) * 1.5;
      var k = e.key;
      if (k === "ArrowDown" || k === "ArrowRight") setSweep(sweepY + line);
      else if (k === "ArrowUp" || k === "ArrowLeft") setSweep(sweepY - line);
      else if (k === "PageDown") setSweep(sweepY + line * 8);
      else if (k === "PageUp") setSweep(sweepY - line * 8);
      else if (k === "End") setSweep(doc.offsetHeight);
      else if (k === "Home") setSweep(0);
      else return;
      e.preventDefault();
    });
    piis.forEach(function (p) {
      p.addEventListener("click", function () { redact(p, true); });
    });
    var all = $("#redactAll");
    if (all) all.addEventListener("click", function () {
      var left = piis.filter(function (p) { return !p.classList.contains("x"); });
      left.forEach(function (p, i) {
        if (reduced) redact(p, false);
        else setTimeout(function () { redact(p, true); }, i * 55);
      });
      setTimeout(function () {
        sweepY = doc.offsetHeight;
        sweep.style.setProperty("--sy", sweepY + "px");
        sweep.setAttribute("aria-valuenow", "100");
        paintTally();
      }, reduced ? 0 : left.length * 55 + 320);
    });
    var reset = $("#resetDoc");
    if (reset) reset.addEventListener("click", function () {
      piis.forEach(unredact);
      sweepY = 0;
      sweep.style.setProperty("--sy", "0px");
      sweep.setAttribute("aria-valuenow", "0");
      paintTally();
      docChanged();
    });
    paintTally();
  }

  /* ---------- 03 the planned connector: the exchange plays once, then restore ---------- */
  var convo = $("#convo");
  var msgs = $$("#msgs .msg");
  var draft = $("#draft");
  var restoreRow = $(".restore-row");
  var restoreBtn = $("#restore");
  var restoreLabel = $("#restoreLabel");
  var local = $("#local");
  var localCheck = $("#localCheck");
  var played = false;
  var playTimers = [];
  var words = [];

  if (draft && !reduced) {
    /* split the draft into words, keeping the tag chips whole */
    var frag = document.createDocumentFragment();
    Array.prototype.slice.call(draft.childNodes).forEach(function (n) {
      if (n.nodeType === 3) {
        n.textContent.split(/(\s+)/).forEach(function (w) {
          if (!w) return;
          if (/^\s+$/.test(w)) { frag.appendChild(document.createTextNode(w)); return; }
          var s = document.createElement("span");
          s.className = "w";
          s.textContent = w;
          frag.appendChild(s);
        });
      } else {
        n.classList.add("w");
        frag.appendChild(n);
      }
    });
    draft.textContent = "";
    draft.appendChild(frag);
    words = $$(".w", draft);
  }
  var finishPlay = function () {
    playTimers.forEach(clearTimeout);
    playTimers = [];
    msgs.forEach(function (m) { m.classList.add("in"); });
    words.forEach(function (w) { w.classList.add("in"); });
    if (restoreRow) restoreRow.classList.add("in");
    played = true;
  };
  var play = function () {
    if (played) return;
    played = true;
    var at = 0;
    var later = function (ms, fn) { playTimers.push(setTimeout(fn, ms)); };
    later(at += 200, function () { msgs[0].classList.add("in"); });
    later(at += 900, function () { msgs[1].classList.add("in"); });
    later(at += 1300, function () { msgs[2].classList.add("in"); });
    at += 400;
    words.forEach(function (w, i) {
      later(at + i * 55, function () { w.classList.add("in"); });
    });
    later(at + words.length * 55 + 300, function () { if (restoreRow) restoreRow.classList.add("in"); });
  };
  if (convo) {
    if (reduced || !hasIO) finishPlay();
    else {
      var cio = new IntersectionObserver(function (en) {
        if (en[0].isIntersecting) { play(); cio.disconnect(); }
      }, { threshold: 0.3 });
      cio.observe(convo);
    }
  }
  if (restoreBtn && local) {
    $$(".r", local).forEach(function (r, i) { r.style.setProperty("--d", (i * 170) + "ms"); });
    var tagCount = $$(".r", local).length;
    restoreBtn.addEventListener("click", function () {
      finishPlay();
      var on = !local.classList.contains("is-restored");
      local.classList.toggle("is-restored", on);
      restoreBtn.setAttribute("aria-pressed", on ? "true" : "false");
      if (restoreLabel) restoreLabel.textContent = on ? "Hide them again" : "Restore identities";
      if (localCheck) localCheck.textContent = on
        ? "Restored on this computer. Checked: " + tagCount + " tags put back, none left over, none invented."
        : "Not restored. The real details wait in the encrypted key on this computer.";
    });
  }

  /* ---------- 04 the head turns; the slips drift at different depths ---------- */
  var unseen = $("#unseen");
  var headTurn = $("#headTurn");
  var slips = $$("#slips .slip");
  if (unseen && headTurn) {
    var uVisible = false;
    var uRun = false;
    var lastP = -1;
    var uFrame = function (now) {
      if (!uVisible) { uRun = false; return; }
      var r = unseen.getBoundingClientRect();
      var vh = window.innerHeight;
      var p = clamp((vh - r.top) / (r.height + vh * 0.4), 0, 1);
      var tt = now / 1000;
      var hy = -15 + p * 34 + (reduced ? 0 : Math.sin(tt * 0.42) * 3.2);
      var hx = reduced ? 0 : Math.sin(tt * 0.31) * 1.3;
      headTurn.style.setProperty("--hy", hy.toFixed(3) + "deg");
      headTurn.style.setProperty("--hx", hx.toFixed(3) + "deg");
      headTurn.style.setProperty("--veil", smooth(0.38, 0.62, p).toFixed(3));
      headTurn.style.setProperty("--lx", (50 - hy * 2.2).toFixed(2) + "%");
      if (Math.abs(p - lastP) > 0.0005) {
        lastP = p;
        slips.forEach(function (s) {
          var d = parseFloat(s.getAttribute("data-depth")) || 0.5;
          s.style.setProperty("--py", ((0.5 - p) * d * 320).toFixed(1) + "px");
        });
      }
      if (reduced) { uRun = false; return; }
      requestAnimationFrame(uFrame);
    };
    var uKick = function () { if (!uRun && uVisible) { uRun = true; requestAnimationFrame(uFrame); } };
    if (hasIO) {
      new IntersectionObserver(function (en) { uVisible = en[0].isIntersecting; uKick(); }, { rootMargin: "10% 0px" }).observe(unseen);
    } else { uVisible = true; uKick(); }
    if (reduced) window.addEventListener("scroll", function () { uKick(); }, { passive: true });
  }

  /* ---------- 05 the final lines rise once ---------- */
  var fin = $(".final");
  if (fin) {
    if (reduced || !hasIO) fin.classList.add("in");
    else {
      var fio = new IntersectionObserver(function (en) {
        if (en[0].isIntersecting) { fin.classList.add("in"); fio.disconnect(); }
      }, { threshold: 0.35 });
      fio.observe(fin);
    }
  }
})();
