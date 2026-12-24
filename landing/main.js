/* Cloak. Everything on the page that moves. No network use.
   Never writes style attributes from markup: runtime values go through element.style.setProperty (CSSOM),
   which the CSP (style-src 'self') allows. */
(function () {
  "use strict";

  /* THE ONE PLACE TO SET THE CONTACT EMAIL. Links in the HTML carry the same address for visitors without JavaScript. */
  var CONTACT_EMAIL = "support@lawgistics.my";
  var CONTACT_SUBJECT = "Cloak pilot access";

  var root = document.documentElement;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  var reduced = root.classList.contains("rm") ||
    (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var finePointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  var hasIO = "IntersectionObserver" in window;
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var timeout = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  /* ---------- contact links ---------- */
  var CONTACT_BODY = "Hi, we would like to try Cloak.\n\nFirm:\nName:\nNumber of lawyers:\nWindows or Mac:\n";
  var enc = encodeURIComponent;
  var MAILTO = "mailto:" + CONTACT_EMAIL + "?subject=" + enc(CONTACT_SUBJECT) + "&body=" + enc(CONTACT_BODY);
  /* A mailto link does nothing on a computer with no mail app, so the buttons open a panel that always works.
     Nothing is collected here: every choice ends in the visitor's own email. */
  var ask = null;
  var buildAsk = function () {
    var make = function (tag, cls, text) {
      var el = document.createElement(tag);
      if (cls) el.className = cls;
      if (text) el.textContent = text;
      return el;
    };
    var d = make("dialog", "ask");
    d.setAttribute("aria-labelledby", "askH");
    var x = make("button", "ask-x"); x.type = "button"; x.setAttribute("aria-label", "Close");
    var h = make("h2", "ask-h", "Request pilot access"); h.id = "askH";
    var p = make("p", "ask-p", "Choose how you send email. The message is started for you: add your firm and press send.");
    var ways = make("div", "ask-ways");
    [["Gmail", "https://mail.google.com/mail/?view=cm&fs=1&to=" + enc(CONTACT_EMAIL) + "&su=" + enc(CONTACT_SUBJECT) + "&body=" + enc(CONTACT_BODY), true],
     ["Outlook", "https://outlook.office.com/mail/deeplink/compose?to=" + enc(CONTACT_EMAIL) + "&subject=" + enc(CONTACT_SUBJECT) + "&body=" + enc(CONTACT_BODY), true],
     ["Mail app", MAILTO, false]].forEach(function (w) {
      var a = make("a", "btn btn-dark btn-sm", w[0]);
      a.href = w[1];
      if (w[2]) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
      ways.appendChild(a);
    });
    var row = make("div", "ask-copy");
    var addr = make("span", "ask-addr", CONTACT_EMAIL);
    var copy = make("button", "btn-text", "Copy address"); copy.type = "button";
    var said = make("p", "sr-only"); said.setAttribute("aria-live", "polite");
    copy.addEventListener("click", function () {
      var done = function (ok) {
        copy.textContent = ok ? "Copied" : "Press Ctrl or Cmd + C";
        said.textContent = ok ? "Address copied." : "Address selected.";
        setTimeout(function () { copy.textContent = "Copy address"; }, 2400);
      };
      var byHand = function () {
        var r = document.createRange(); r.selectNodeContents(addr);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        var ok = false;
        try { ok = document.execCommand("copy"); } catch (e) { /* left selected */ }
        done(ok);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(CONTACT_EMAIL).then(function () { done(true); }, byHand);
      else byHand();
    });
    row.appendChild(addr); row.appendChild(copy);
    x.addEventListener("click", function () { d.close(); });
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
    [x, h, p, ways, row, said].forEach(function (el) { d.appendChild(el); });
    document.body.appendChild(d);
    return d;
  };
  $$("[data-contact]").forEach(function (a) {
    a.setAttribute("href", MAILTO);
    if (a.hasAttribute("data-contact-text")) a.textContent = CONTACT_EMAIL;
    if (typeof HTMLDialogElement !== "function") return;
    a.setAttribute("aria-haspopup", "dialog");
    a.addEventListener("click", function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      ask = ask || buildAsk();
      if (!ask.open) ask.showModal();
    });
  });

  /* ---------- header hides on the way down, returns on the way up ---------- */
  var hdr = $("#hdr");
  if (hdr) {
    var lastY = window.scrollY, hdrTick = false;
    window.addEventListener("scroll", function () {
      if (hdrTick) return;
      hdrTick = true;
      requestAnimationFrame(function () {
        hdrTick = false;
        var y = window.scrollY;
        if (Math.abs(y - lastY) > 6) {
          hdr.classList.toggle("is-hidden", y > lastY && y > window.innerHeight * 0.7 && !hdr.contains(document.activeElement));
          lastY = y;
        }
      });
    }, { passive: true });
  }

  /* ---------- run once when an element comes into view ---------- */
  var onView = function (el, fn, threshold) {
    if (!el) return;
    if (reduced || !hasIO) { fn(); return; }
    var io = new IntersectionObserver(function (en) {
      if (en[0].isIntersecting) { fn(); io.disconnect(); }
    }, { threshold: threshold || 0.3 });
    io.observe(el);
  };

  /* ---------- 01 the opening ---------- */
  var hero = $(".hero");
  var img = $("#photoImg");
  var strips = $$(".hero .strip");
  var tag = $("#stripTag");
  var TAG = "{{PERSON_1}}";

  var typeTag = function () {
    if (!tag) return;
    hero.classList.add("is-typing");
    var i = 0;
    var step = function () {
      i++;
      tag.textContent = TAG.slice(0, i);
      if (i < TAG.length) setTimeout(step, 55 + Math.random() * 40);
      else setTimeout(function () { hero.classList.remove("is-typing"); }, 500);
    };
    step();
  };
  var startHero = function () {
    if (!hero || hero.classList.contains("is-on")) return;
    if (reduced) { hero.classList.add("is-on"); return; }
    if (tag) tag.textContent = "";
    void hero.offsetWidth;
    hero.classList.add("is-on");
    setTimeout(typeTag, 1350);
  };

  var imgReady = new Promise(function (res) {
    if (!img || (img.complete && img.naturalWidth)) return res();
    img.addEventListener("load", res, { once: true });
    img.addEventListener("error", res, { once: true });
  }).then(function () { return img && img.decode ? img.decode().catch(function () {}) : null; });

  var loader = $("#loader");
  if (root.classList.contains("is-loading") && loader) {
    Promise.race([Promise.all([imgReady, timeout(900)]), timeout(1400)]).then(function () {
      loader.classList.add("is-out");
      setTimeout(function () { root.classList.remove("is-loading"); }, 700);
      setTimeout(startHero, 150);
    });
  } else if (hero) {
    Promise.race([imgReady, timeout(900)]).then(startHero);
  }

  /* the cursor opens a sliver of the bar where it touches, then the bar closes again */
  var anchor = $("#stripAnchor");
  if (hero && anchor && strips.length && !reduced) {
    var cs = getComputedStyle(strips[0]);
    var tilt = parseFloat(cs.getPropertyValue("--eye-tilt")) * Math.PI / 180;
    var cos = Math.cos(tilt), sin = Math.sin(tilt);
    var s = { x: 0, w: 0, tx: 0, tw: 0, seen: false };
    var running = false, idleTimer = null;
    var paint = function () {
      s.x += (s.tx - s.x) * 0.2;
      s.w += (s.tw - s.w) * (s.tw > s.w ? 0.22 : 0.16);
      var reach = strips[0].offsetLeft * -1 + anchor.offsetLeft;
      strips.forEach(function (el) {
        el.style.setProperty("--sx", (reach + s.x).toFixed(1) + "px");
        el.style.setProperty("--sw", Math.max(0, s.w).toFixed(1) + "px");
        el.style.setProperty("--so", s.w > 3 ? "1" : "0");
      });
      if (Math.abs(s.tw - s.w) > 0.4 || Math.abs(s.tx - s.x) > 0.4) requestAnimationFrame(paint);
      else running = false;
    };
    var kick = function () { if (!running) { running = true; requestAnimationFrame(paint); } };
    var close = function () { s.tw = 0; kick(); };
    var track = function (e) {
      if (!hero.classList.contains("is-on")) return;
      var r = anchor.getBoundingClientRect();
      var dx = e.clientX - r.left, dy = e.clientY - r.top;
      var u = dx * cos + dy * sin;          /* along the bar */
      var v = -dx * sin + dy * cos;         /* across it */
      var band = strips[0].offsetHeight;
      if (Math.abs(v) < band * 0.5 + 6) {
        if (!s.seen || s.tw === 0) { s.x = u; }
        s.seen = true;
        s.tx = u;
        s.tw = clamp(band * 0.85, 56, 150);
        clearTimeout(idleTimer);
        idleTimer = setTimeout(close, e.pointerType === "mouse" ? 1100 : 1000);
      } else s.tw = 0;
      kick();
    };
    hero.addEventListener("pointermove", track, { passive: true });
    hero.addEventListener("pointerdown", track, { passive: true });
    hero.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") close(); });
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
  var paintTally = function () {
    document.dispatchEvent(new Event("cloak:letter"));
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
    };
    if (animate && !reduced) { p.classList.add("going"); setTimeout(finish, 220); }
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
    var dragging = false, grabOffset = 0;
    sweep.addEventListener("pointerdown", function (e) {
      dragging = true;
      sweep.setPointerCapture(e.pointerId);
      grabOffset = e.clientY - (doc.getBoundingClientRect().top + sweepY);
      e.preventDefault();
    });
    sweep.addEventListener("pointermove", function (e) {
      if (dragging) setSweep(e.clientY - doc.getBoundingClientRect().top - grabOffset);
    });
    var stop = function () { dragging = false; };
    sweep.addEventListener("pointerup", stop);
    sweep.addEventListener("pointercancel", stop);
    sweep.addEventListener("keydown", function (e) {
      var line = parseFloat(getComputedStyle(doc).fontSize) * 1.55;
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
    piis.forEach(function (p) { p.addEventListener("click", function () { redact(p, true); }); });
    var all = $("#redactAll");
    if (all) all.addEventListener("click", function () {
      var left = piis.filter(function (p) { return !p.classList.contains("x"); });
      left.forEach(function (p, i) {
        if (reduced) redact(p, false);
        else setTimeout(function () { redact(p, true); }, i * 45);
      });
      setTimeout(function () {
        sweepY = doc.offsetHeight;
        sweep.style.setProperty("--sy", sweepY + "px");
        sweep.setAttribute("aria-valuenow", "100");
        paintTally();
      }, reduced ? 0 : left.length * 45 + 300);
    });
    var reset = $("#resetDoc");
    if (reset) reset.addEventListener("click", function () {
      piis.forEach(unredact);
      sweepY = 0;
      sweep.style.setProperty("--sy", "0px");
      sweep.setAttribute("aria-valuenow", "0");
      paintTally();
    });
    paintTally();
  }

  /* ---------- 03 the connector ---------- */
  var ex = $("#ex");
  onView(ex, function () { ex.classList.add("in"); }, 0.35);
  var restoreBtn = $("#restore");
  var restoreLabel = $("#restoreLabel");
  var local = $("#local");
  if (restoreBtn && local) {
    restoreBtn.addEventListener("click", function () {
      var on = local.hidden;
      if (on) {
        local.hidden = false;
        void local.offsetWidth;
        local.classList.add("is-on");
      } else {
        local.classList.remove("is-on");
        local.hidden = true;
      }
      restoreBtn.setAttribute("aria-expanded", on ? "true" : "false");
      if (restoreLabel) restoreLabel.textContent = on ? "Hide them again" : "Restore identities";
    });
  }

  /* ---------- 04 and 05: the bar slides over "unseen"; the closing line rises ---------- */
  var uh = $(".unseen-h");
  onView(uh, function () { uh.classList.add("in"); }, 0.6);
  var fin = $(".final");
  onView(fin, function () { fin.classList.add("in"); }, 0.3);
})();
