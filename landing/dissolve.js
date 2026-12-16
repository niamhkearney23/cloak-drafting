/* 02 "Now you see it. Now you don't."
   One canvas. The statue is drawn in small characters taken from the made-up letter of demand
   (its brightness sampled from a 320x180 map of the hero image). On scroll every character flies to
   its own place in the typeset letter, measured from the real DOM text, so the hand-off to the
   readable letter is exact. requestAnimationFrame only while the section is on screen and moving.
   devicePixelRatio aware; fewer particles on small screens. No network use. */
(function () {
  "use strict";
  var canvas = document.getElementById("dissolve");
  var see = document.getElementById("see");
  var doc = document.getElementById("doc");
  var docText = document.getElementById("docText");
  if (!canvas || !see || !doc || !docText || !canvas.getContext) return;

  var root = document.documentElement;
  var reduced = root.classList.contains("rm");
  var ctx = canvas.getContext("2d");
  var IVORY = "#EFE8D8", INK = "#16140F";
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var smooth = function (a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  var ease = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

  var map = null;          /* {w, h, g: Uint8Array} brightness of the statue */
  var P = null;            /* particle arrays */
  var atlasIv = null, atlasInk = null, G = null;
  var dpr = 1, cw = 0, ch = 0;
  var sCur = 0, sTgt = 0, fCur = 0, fTgt = 0;
  var visible = false, running = false, ready = false, dirty = false;
  var lastW = 0, lastH = 0;
  var LAY = null;          /* where the statue sits on the canvas */
  /* the eye band in the source image (same numbers as the hero bar in styles.css) */
  var EYE = { x: 0.318, y: 0.2694, w: 0.344, h: 0.0806 };

  /* ---------- the brightness map ---------- */
  var loadMap = function () {
    return new Promise(function (res) {
      var im = new Image();
      im.onload = function () {
        try {
          var c = document.createElement("canvas");
          c.width = im.naturalWidth; c.height = im.naturalHeight;
          var x = c.getContext("2d");
          x.drawImage(im, 0, 0);
          var d = x.getImageData(0, 0, c.width, c.height).data;
          var g = new Uint8Array(c.width * c.height);
          for (var i = 0; i < g.length; i++) g[i] = d[i * 4];
          res({ w: c.width, h: c.height, g: g });
        } catch (e) { res(null); }
      };
      im.onerror = function () { res(null); };
      im.src = "assets/img/hero-map.png";
    });
  };
  var lum = function (u, v) {
    if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
    var x = u * (map.w - 1), y = v * (map.h - 1);
    var x0 = x | 0, y0 = y | 0, x1 = Math.min(x0 + 1, map.w - 1), y1 = Math.min(y0 + 1, map.h - 1);
    var fx = x - x0, fy = y - y0, g = map.g, w = map.w;
    var a = g[y0 * w + x0] * (1 - fx) + g[y0 * w + x1] * fx;
    var b = g[y1 * w + x0] * (1 - fx) + g[y1 * w + x1] * fx;
    return (a * (1 - fy) + b * fy) / 255;
  };

  /* ---------- the letter: every visible character and where it sits ---------- */
  var measure = function () {
    var dr = doc.getBoundingClientRect();
    var walker = document.createTreeWalker(docText, NodeFilter.SHOW_TEXT);
    var range = document.createRange();
    var out = [], fonts = {}, n;
    while ((n = walker.nextNode())) {
      var el = n.parentElement;
      var cs = getComputedStyle(el);
      var size = parseFloat(cs.fontSize);
      var key = cs.fontStyle + "|" + cs.fontWeight + "|" + size + "|" + cs.fontFamily;
      if (!fonts[key]) fonts[key] = { style: cs.fontStyle, weight: cs.fontWeight, size: size, family: cs.fontFamily };
      var t = n.data;
      for (var i = 0; i < t.length; i++) {
        var c = t.charAt(i);
        if (/\s/.test(c)) continue;
        range.setStart(n, i); range.setEnd(n, i + 1);
        var r = range.getClientRects()[0];
        if (!r || !r.width) continue;
        out.push({ c: c, key: key, x: r.left - dr.left, top: r.top - dr.top, h: r.height });
      }
    }
    return { chars: out, fonts: fonts };
  };

  /* ---------- glyph atlas: each character once, in ivory and in ink ---------- */
  var fontStr = function (f, scale) { return f.style + " " + f.weight + " " + (f.size * scale) + "px " + f.family; };
  var buildAtlas = function (m) {
    var probe = document.createElement("canvas").getContext("2d");
    Object.keys(m.fonts).forEach(function (k) {
      var f = m.fonts[k];
      probe.font = fontStr(f, 1);
      var tm = probe.measureText("Hg");
      f.asc = tm.fontBoundingBoxAscent || f.size * 0.92;
      f.desc = tm.fontBoundingBoxDescent || f.size * 0.3;
    });
    var list = [], index = {};
    m.chars.forEach(function (c) {
      var id = c.key + "\u0001" + c.c;
      if (index[id] === undefined) { index[id] = list.length; list.push({ key: c.key, c: c.c }); }
      c.g = index[id];
    });
    var AW = 1024, pad = 3, x = 0, y = 0, rowH = 0;
    var gx = [], gy = [], gw = [], gh = [], gasc = [];
    list.forEach(function (it) {
      var f = m.fonts[it.key];
      probe.font = fontStr(f, dpr);
      var w = Math.ceil(probe.measureText(it.c).width) + pad * 2;
      var h = Math.ceil((f.asc + f.desc) * dpr) + pad * 2;
      if (x + w > AW) { x = 0; y += rowH; rowH = 0; }
      gx.push(x); gy.push(y); gw.push(w); gh.push(h); gasc.push(f.asc);
      x += w; rowH = Math.max(rowH, h);
    });
    var AH = y + rowH + 2;
    var mk = function (color) {
      var c = document.createElement("canvas");
      c.width = AW; c.height = Math.max(AH, 1);
      var x2 = c.getContext("2d");
      x2.fillStyle = color;
      x2.textBaseline = "alphabetic";
      list.forEach(function (it, i) {
        var f = m.fonts[it.key];
        x2.font = fontStr(f, dpr);
        x2.fillText(it.c, gx[i] + pad, gy[i] + pad + f.asc * dpr);
      });
      return c;
    };
    atlasIv = mk(IVORY);
    atlasInk = mk(INK);
    G = { x: gx, y: gy, w: gw, h: gh, asc: gasc, pad: pad, n: list.length };
    /* each character's baseline inside the letter */
    m.chars.forEach(function (c) {
      var f = m.fonts[c.key];
      c.base = c.top + (c.h - (f.asc + f.desc)) / 2 + f.asc;
    });
  };

  /* ---------- the statue, as cells of characters ---------- */
  var layout = function () {
    var vw = cw, vh = ch, target, Hs, cx, top;
    if (vw < 760) { target = 1700; Hs = vh * 0.6; cx = vw * 0.5; top = vh * 0.37; }
    else if (vw < 1100) { target = 3000; Hs = vh * 0.66; cx = vw * 0.5; top = vh * 0.33; }
    else { target = 5200; Hs = vh * 1.04; cx = vw * 0.665; top = -vh * 0.03; }
    if ((navigator.hardwareConcurrency || 8) <= 4) target = Math.round(target * 0.7);
    return { target: target, Hs: Hs, Ws: Hs * 16 / 9, left: cx - 0.4898 * Hs * 16 / 9, top: top };
  };
  var cells = function (L, rh) {
    var cwid = rh * 0.62, out = [];
    var ex0 = L.left + EYE.x * L.Ws, ex1 = ex0 + EYE.w * L.Ws, ey0 = L.top + EYE.y * L.Hs, ey1 = ey0 + EYE.h * L.Hs;
    for (var y = Math.max(L.top, 0) + rh * 0.5; y < Math.min(L.top + L.Hs, ch); y += rh) {
      for (var x = Math.max(L.left, 0) + cwid * 0.5; x < Math.min(L.left + L.Ws, cw); x += cwid) {
        if (x > ex0 && x < ex1 && y > ey0 && y < ey1 + rh * 0.4) continue;
        var l = lum((x - L.left) / L.Ws, (y - L.top) / L.Hs);
        if (l < 0.17) continue;
        out.push(x, y, l);
      }
    }
    return out;
  };

  var build = function () {
    var rect = canvas.getBoundingClientRect();
    cw = rect.width; ch = rect.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    var m = measure();
    if (!m.chars.length) return false;
    buildAtlas(m);
    var L = layout();
    LAY = L;
    /* pick the row height that gives about the target number of cells */
    var probe = cells(L, 12).length / 3;
    var rh = clamp(12 * Math.sqrt(Math.max(probe, 1) / L.target), 4.5, 16);
    var C = cells(L, rh);
    var nC = C.length / 3, nD = m.chars.length;
    var N = Math.max(nC, nD);
    var bodyH = 22;
    var anyF = m.fonts[m.chars[Math.floor(nD / 2)].key];
    if (anyF) bodyH = anyF.asc + anyF.desc;
    P = {
      n: N, sx: new Float32Array(N), sy: new Float32Array(N), tx: new Float32Array(N), ty: new Float32Array(N),
      sc: new Float32Array(N), a: new Float32Array(N), dl: new Float32Array(N), s1: new Float32Array(N), s2: new Float32Array(N),
      g: new Uint16Array(N), doc: new Uint8Array(N)
    };
    var used = new Uint8Array(Math.max(nC, 1));
    /* every glyph is scaled to the cell, whatever its size in the letter */
    var scale = function (g, b) { return (rh * 1.08 / ((G.h[g] - G.pad * 2) / dpr)) * (0.7 + 0.45 * b); };
    var put = function (i, ci, isDoc, chr, jitter) {
      var sx = C[ci * 3], sy = C[ci * 3 + 1], b = clamp((C[ci * 3 + 2] - 0.17) / 0.83, 0, 1);
      var s1 = Math.random(), s2 = Math.random();
      P.sx[i] = sx + (jitter ? (s1 - 0.5) * rh * 0.8 : 0);
      P.sy[i] = sy + (jitter ? (s2 - 0.5) * rh * 0.8 : 0);
      P.a[i] = 0.1 + 0.9 * Math.pow(b, 1.55);
      P.dl[i] = clamp(0.7 * ((sy - L.top) / L.Hs) + 0.3 * Math.random(), 0, 1);
      P.s1[i] = s1; P.s2[i] = s2;
      P.doc[i] = isDoc ? 1 : 0;
      if (isDoc) { P.tx[i] = chr.x; P.ty[i] = chr.base; P.g[i] = chr.g; P.sc[i] = scale(chr.g, b); }
      else {
        var any = m.chars[(Math.random() * nD) | 0];
        P.g[i] = any.g; P.sc[i] = scale(any.g, b);
        P.tx[i] = sx + (s1 - 0.5) * cw * 0.5;
        P.ty[i] = sy + ch * (0.25 + s2 * 0.5);
      }
    };
    var i = 0, j;
    if (nC === 0) return false;
    for (j = 0; j < nD; j++) {
      var ci = Math.min(nC - 1, Math.floor(j * nC / nD));
      put(i++, ci, true, m.chars[j], used[ci]);
      used[ci] = 1;
    }
    for (j = 0; j < nC && i < N; j++) if (!used[j]) put(i++, j, false, null, false);
    P.n = i;
    dirty = false;
    lastW = window.innerWidth; lastH = window.innerHeight;
    return true;
  };

  /* ---------- scroll progress ---------- */
  var targets = function () {
    var vh = window.innerHeight, y = window.scrollY;
    var sr = see.getBoundingClientRect();
    var seeTop = sr.top + y;
    var docTop = doc.getBoundingClientRect().top + y;
    var rest = vh * (window.innerWidth < 760 ? 0.3 : 0.36);
    sTgt = clamp((y - seeTop) / Math.max(docTop - rest - seeTop, 1), 0, 1);
    fTgt = clamp((vh - sr.top) / (vh * 0.8), 0, 1);
  };

  var draw = function () {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!P || sCur >= 0.999) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var cr = canvas.getBoundingClientRect(), dr = doc.getBoundingClientRect();
    var ox = dr.left - cr.left, oy = dr.top - cr.top;
    var s = sCur, f = fCur, pad = G.pad / dpr;
    var brk = smooth(0.06, 0.4, s);
    for (var i = 0; i < P.n; i++) {
      var ap = clamp((f - P.s2[i] * 0.55) * 2.6, 0, 1);
      if (ap <= 0) continue;
      var e = ease(clamp((s - 0.4 - P.dl[i] * 0.3) / 0.3, 0, 1));
      var isDoc = P.doc[i] === 1;
      var X, Y, sc, al;
      var tx = isDoc ? ox + P.tx[i] : P.tx[i], ty = isDoc ? oy + P.ty[i] : P.ty[i];
      /* first she comes apart where she stands, then each character flies to its place */
      var bx = P.sx[i] + (P.s1[i] - 0.5) * brk * 70, by = P.sy[i] + (P.s2[i] - 0.62) * brk * 70;
      X = bx + (tx - bx) * e;
      Y = by + (ty - by) * e;
      var arc = Math.sin(e * Math.PI);
      X += arc * (P.s1[i] - 0.5) * 180;
      Y -= arc * (30 + P.s2[i] * 110);
      if (Y < -40 || Y > ch + 40 || X < -40 || X > cw + 40) continue;
      if (isDoc) { sc = P.sc[i] + (1 - P.sc[i]) * e; al = (P.a[i] + (1 - P.a[i]) * e) * ap; }
      else { sc = P.sc[i] * (1 - e * 0.4); al = P.a[i] * (1 - e) * ap; }
      if (al < 0.012) continue;
      var g = P.g[i];
      var w = G.w[g] / dpr * sc, h = G.h[g] / dpr * sc;
      var dx = X - pad * sc, dy = Y - (G.asc[g] + pad) * sc;
      var k = isDoc ? smooth(0.7, 0.97, e) : 0;
      if (k < 1) { ctx.globalAlpha = al * (1 - k); ctx.drawImage(atlasIv, G.x[g], G.y[g], G.w[g], G.h[g], dx, dy, w, h); }
      if (k > 0) { ctx.globalAlpha = al * k; ctx.drawImage(atlasInk, G.x[g], G.y[g], G.w[g], G.h[g], dx, dy, w, h); }
    }
    /* the bar stays on her eyes until she comes apart */
    var ba = f * (1 - smooth(0.05, 0.3, s));
    if (ba > 0.01 && LAY) {
      var bx0 = LAY.left + EYE.x * LAY.Ws, by0 = LAY.top + EYE.y * LAY.Hs, bw = EYE.w * LAY.Ws, bh = EYE.h * LAY.Hs;
      ctx.globalAlpha = ba;
      ctx.fillStyle = "#0A0A09";
      ctx.fillRect(bx0, by0, bw * (0.35 + 0.65 * Math.min(1, f * 1.4)), bh);
      ctx.fillStyle = IVORY;
      ctx.font = "500 " + (LAY.Hs * 0.026).toFixed(1) + "px \"IBM Plex Mono\", monospace";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      if (f > 0.7) ctx.fillText("{{PERSON_1}}", bx0 + bw / 2, by0 + bh / 2);
      ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
    }
    ctx.globalAlpha = 1;
  };

  var setVeil = function () { doc.classList.toggle("is-veiled", sCur < 0.999); };

  var frame = function () {
    if (!visible || !ready) { running = false; return; }
    targets();
    var ds = sTgt - sCur, df = fTgt - fCur;
    sCur = Math.abs(ds) < 0.0005 ? sTgt : sCur + ds * 0.14;
    fCur = Math.abs(df) < 0.002 ? fTgt : fCur + df * 0.08;
    if (dirty && sCur < 0.999) build();
    setVeil();
    draw();
    if (sCur !== sTgt || fCur !== fTgt) requestAnimationFrame(frame);
    else running = false;
  };
  var kick = function () { if (!running && visible && ready) { running = true; requestAnimationFrame(frame); } };

  var init = function () {
    Promise.all([loadMap(), document.fonts ? document.fonts.ready : null]).then(function (r) {
      map = r[0];
      if (!map) return;
      var fontsLoad = document.fonts && document.fonts.load
        ? Promise.all([
            document.fonts.load('500 18px "Cormorant Garamond"'),
            document.fonts.load('600 18px "Cormorant Garamond"'),
            document.fonts.load('700 18px "Cormorant Garamond"'),
            document.fonts.load('italic 500 18px "Cormorant Garamond"'),
            document.fonts.load('500 12px "IBM Plex Mono"')
          ]).catch(function () {})
        : Promise.resolve();
      return fontsLoad.then(function () {
        if (!build()) return;
        ready = true;
        if (reduced) {
          /* still frame: the statue in characters, the letter readable below */
          sCur = 0; fCur = 1;
          draw();
          return;
        }
        targets();
        sCur = sTgt; fCur = fTgt;
        setVeil();
        draw();
        if ("IntersectionObserver" in window) {
          new IntersectionObserver(function (en) { visible = en[0].isIntersecting; kick(); }).observe(see);
        } else { visible = true; }
        window.addEventListener("scroll", kick, { passive: true });
        document.addEventListener("cloak:docchange", function () { dirty = true; });
        var rt = null;
        window.addEventListener("resize", function () {
          clearTimeout(rt);
          rt = setTimeout(function () {
            if (window.innerWidth === lastW && Math.abs(window.innerHeight - lastH) < 80) return;
            build();
            targets(); sCur = sTgt; fCur = fTgt;
            setVeil(); draw();
          }, 180);
        });
      });
    });
  };
  init();
})();
