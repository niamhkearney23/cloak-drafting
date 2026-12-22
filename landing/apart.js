/* She comes apart. The hero photo turns into small characters taken from the made-up letter below it.
   On scroll they drift, then each one flies to its own place in the letter, measured from the real
   text, so the hand-off to the readable letter is exact. The bar over her eyes straightens and lands
   as the bar you drag down the letter.
   One canvas, drawn only while something is moving. No network use. If anything here fails, or motion
   is reduced, the page is the plain hero followed by the plain letter. */
(function () {
  "use strict";
  var root = document.documentElement;
  var $ = function (id) { return document.getElementById(id); };
  var track = $("heroTrack"), hero = $("top"), photo = $("photo"), img = $("photoImg");
  var anchor = $("stripAnchor"), strip = $("strip"), tag = $("stripTag"), canvas = $("apart");
  var doc = $("doc"), docText = $("docText"), line = $("turn");
  var giveUp = function () { root.classList.add("no-apart"); if (doc) doc.classList.remove("is-veiled"); };
  if (root.classList.contains("rm")) return;
  if (!track || !hero || !photo || !img || !strip || !canvas || !doc || !docText || !canvas.getContext) return giveUp();

  var ctx = canvas.getContext("2d");
  var LIGHT = "#F2F2EE", INK = "#0A0A0A";
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var smooth = function (a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  var ease = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var mix = function (a, b, t) { return a + (b - a) * t; };

  var map = null, P = null, G = null, light = null, ink = null;
  var dpr = 1, cw = 0, ch = 0, lastW = 0, lastH = 0;
  var b = 0, bT = 0, f = 0, fT = 0;      /* b: she breaks up (hero pinned). f: the characters fly to the letter */
  var ready = false, running = false, dirty = false, blank = true;
  var tilt = 0, band = 0;

  /* ---------- her face as a small brightness map ---------- */
  var readFace = function () {
    var c = document.createElement("canvas");
    c.width = 410; c.height = 360;
    var x = c.getContext("2d");
    x.drawImage(img, 0, 0, c.width, c.height);
    var d = x.getImageData(0, 0, c.width, c.height).data, g = new Uint8Array(c.width * c.height);
    for (var i = 0; i < g.length; i++) g[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
    return { w: c.width, h: c.height, g: g };
  };
  var lum = function (u, v) {
    return map.g[Math.min(map.h - 1, (v * map.h) | 0) * map.w + Math.min(map.w - 1, (u * map.w) | 0)] / 255;
  };

  /* ---------- the letter: every visible character and where it sits ---------- */
  var measure = function () {
    var dr = doc.getBoundingClientRect(), walker = document.createTreeWalker(docText, NodeFilter.SHOW_TEXT);
    var range = document.createRange(), chars = [], fonts = {}, n;
    while ((n = walker.nextNode())) {
      if (!n.data.trim()) continue;
      var cs = getComputedStyle(n.parentElement), size = parseFloat(cs.fontSize);
      var key = cs.fontWeight + "|" + size + "|" + cs.fontFamily, up = cs.textTransform === "uppercase";
      if (!fonts[key]) fonts[key] = { weight: cs.fontWeight, size: size, family: cs.fontFamily };
      for (var i = 0; i < n.data.length; i++) {
        var c = n.data.charAt(i);
        if (/\s/.test(c)) continue;
        range.setStart(n, i); range.setEnd(n, i + 1);
        var r = range.getClientRects()[0];
        if (r && r.width) chars.push({ c: up ? c.toUpperCase() : c, key: key, x: r.left - dr.left, top: r.top - dr.top, h: r.height });
      }
    }
    return { chars: chars, fonts: fonts };
  };

  /* ---------- each character drawn once, light and dark ---------- */
  var buildGlyphs = function (m) {
    var probe = document.createElement("canvas").getContext("2d");
    var font = function (k, s) { var q = m.fonts[k]; return q.weight + " " + q.size * s + "px " + q.family; };
    Object.keys(m.fonts).forEach(function (k) {
      probe.font = font(k, 1);
      var t = probe.measureText("Hg");
      m.fonts[k].asc = t.fontBoundingBoxAscent || m.fonts[k].size * 0.95;
      m.fonts[k].desc = t.fontBoundingBoxDescent || m.fonts[k].size * 0.3;
    });
    var list = [], index = {}, W = 1024, pad = 2, x = 0, y = 0, row = 0;
    m.chars.forEach(function (c) {
      var id = c.key + "\u0001" + c.c, q = m.fonts[c.key];
      if (index[id] === undefined) {
        probe.font = font(c.key, dpr);
        var w = Math.ceil(probe.measureText(c.c).width) + pad * 2, h = Math.ceil((q.asc + q.desc) * dpr) + pad * 2;
        if (x + w > W) { x = 0; y += row; row = 0; }
        index[id] = list.length;
        list.push({ c: c.c, key: c.key, x: x, y: y, w: w, h: h, asc: q.asc });
        x += w; row = Math.max(row, h);
      }
      c.g = index[id];
      c.base = c.top + (c.h - (q.asc + q.desc)) / 2 + q.asc;
    });
    var sheet = function (color) {
      var c = document.createElement("canvas");
      c.width = W; c.height = y + row + 1;
      var k = c.getContext("2d");
      k.fillStyle = color;
      list.forEach(function (g) { k.font = font(g.key, dpr); k.fillText(g.c, g.x + pad, g.y + pad + g.asc * dpr); });
      return c;
    };
    light = sheet(LIGHT); ink = sheet(INK);
    G = { list: list, pad: pad };
  };

  /* ---------- her face as rows of characters, in photo coordinates ---------- */
  var cells = function (rh, pr, cut) {
    var out = [], cwid = rh * 0.6, cos = Math.cos(tilt), sin = Math.sin(tilt);
    var ax = anchor.offsetLeft, ay = anchor.offsetTop;
    var maxX = Math.min(pr.width, cw - pr.left), minX = Math.max(0, -pr.left);
    for (var y = rh / 2; y < pr.height * (1 - cut); y += rh) for (var x = minX + cwid / 2; x < maxX; x += cwid) {
      var across = -(x - ax) * sin + (y - ay) * cos;
      if (Math.abs(across) < band / 2 + rh * 0.3) continue;      /* the bar covers these */
      var l = lum(x / pr.width, y / pr.height);
      if (l > 0.16) out.push(x, y, l);
    }
    return out;
  };

  var build = function () {
    var r = canvas.getBoundingClientRect(), pr = photo.getBoundingClientRect();
    cw = r.width; ch = r.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6e6 / (cw * ch)));
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    var cs = getComputedStyle(strip);
    tilt = parseFloat(cs.getPropertyValue("--eye-tilt")) * Math.PI / 180;
    band = strip.offsetHeight;
    var cut = parseFloat(getComputedStyle(photo).getPropertyValue("--cut")) || 0;
    var m = measure();
    buildGlyphs(m);
    var want = cw < 760 ? 2800 : cw < 1100 ? 4600 : 7600;
    if ((navigator.hardwareConcurrency || 8) <= 4) want *= 0.75;
    var rh = clamp(12 * Math.sqrt(cells(12, pr, cut).length / 3 / want), 5, 18);
    var C = cells(rh, pr, cut), nC = C.length / 3, nD = m.chars.length;
    if (!nC || !nD) return false;
    var dh = doc.offsetHeight, used = new Uint8Array(nC);
    P = [];
    var add = function (ci, chr) {
      var l = clamp((C[ci * 3 + 2] - 0.16) / 0.6, 0, 1), g = chr ? chr.g : m.chars[(Math.random() * nD) | 0].g;
      var a = Math.random(), z = Math.random(), again = used[ci];
      used[ci] = 1;
      P.push({
        g: G.list[g], land: !!chr, a: a, z: z,
        x: C[ci * 3] + (again ? (a - 0.5) * rh : 0), y: C[ci * 3 + 1] + (again ? (z - 0.5) * rh : 0),
        sc: rh * 1.3 / ((G.list[g].h - 4) / dpr) * (0.75 + 0.45 * l), al: 0.24 + 0.76 * Math.sqrt(l),
        tx: chr ? chr.x : 0, ty: chr ? chr.base : 0,
        wait: chr ? 0.42 * clamp(chr.top / dh, 0, 1) + 0.16 * z : 0.5 * z
      });
    };
    for (var j = 0; j < nD; j++) add(Math.floor(j * nC / nD), m.chars[j]);
    for (j = 0; j < nC; j++) if (!used[j]) add(j, null);
    dirty = false; lastW = window.innerWidth; lastH = window.innerHeight;
    return true;
  };

  /* ---------- where the scroll is ---------- */
  var pin = function () {
    /* a hero taller than the screen scrolls to its end first, then holds */
    track.style.setProperty("--pin", Math.min(0, window.innerHeight - hero.offsetHeight) + "px");
  };
  var aim = function () {
    var vh = window.innerHeight, slack = track.offsetHeight - hero.offsetHeight;
    var held = hero.getBoundingClientRect().top - track.getBoundingClientRect().top;
    bT = slack > 0 ? clamp(held / slack, 0, 1) : 0;
    /* finished by the time "Try the interactive demo" has scrolled the letter into place, on any screen */
    var top = doc.getBoundingClientRect().top, rest = top - doc.closest("section").getBoundingClientRect().top;
    var end = Math.max(vh * 0.32, rest + 12), start = Math.max(vh * 0.98, end + 160);
    fT = clamp((start - top) / (start - end), 0, 1);
  };

  var paintPage = function () {
    hero.classList.toggle("is-off", b > 0.1);
    photo.style.setProperty("--gone", smooth(0.1, 0.3, b).toFixed(3));
    var landed = f > 0.998;
    doc.classList.toggle("is-veiled", !landed);
    strip.classList.toggle("is-taken", b > 0.3);
    if (line) {
      line.classList.toggle("is-in", b > 0.24);
      line.classList.toggle("is-turned", b > 0.66);
    }
  };

  var draw = function () {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!blank) { ctx.clearRect(0, 0, canvas.width, canvas.height); blank = true; }
    if (b < 0.005 || f > 0.998) return;
    blank = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var c = canvas.getBoundingClientRect(), pr = photo.getBoundingClientRect(), dr = doc.getBoundingClientRect();
    var px = pr.left - c.left, py = pr.top - c.top, dx = dr.left - c.left, dy = dr.top - c.top;
    var dR = dx + dr.width, dB = dy + dr.height, pad = G.pad / dpr;
    var show = smooth(0.02, 0.2, b), apart = smooth(0.34, 1, b);
    var spread = Math.min(cw, 1500) * 0.34, fall = ch * 0.3;
    for (var i = 0; i < P.length; i++) {
      var p = P[i], g = p.g;
      /* the edges let go first */
      var go = clamp(apart * 1.5 - p.z * 0.5, 0, 1); go *= go;
      var e = ease(clamp((f - p.wait) / 0.42, 0, 1));
      var X = px + p.x + (p.a - 0.62) * spread * go;
      var Y = py + p.y + (p.z - 0.6) * fall * go;
      var sc = p.sc, al = p.al * show;
      if (p.land) {
        var arc = Math.sin(e * Math.PI);
        X = mix(X, dx + p.tx, e) + arc * (p.a - 0.5) * 160;
        Y = mix(Y, dy + p.ty, e) - arc * p.z * 90;
        sc = mix(sc, 1, e); al = mix(al, 1, e);
      } else {
        al *= (1 - go * 0.55) * (1 - e);
        Y += e * 120;
      }
      if (al < 0.02 || X < -30 || X > cw + 30 || Y < -30 || Y > ch + 30) continue;
      ctx.globalAlpha = al;
      var over = X > dx && X < dR && Y > dy && Y < dB;
      ctx.drawImage(over ? ink : light, g.x, g.y, g.w, g.h, X - pad * sc, Y - (g.asc + pad) * sc, g.w / dpr * sc, g.h / dpr * sc);
    }
    /* the bar: off her eyes, straight, and onto the letter */
    if (b > 0.3) {
      var a0 = anchor.getBoundingClientRect(), t = ease(clamp((f - 0.08) / 0.72, 0, 1));
      var sy = parseFloat(getComputedStyle($("sweep")).getPropertyValue("--sy")) || 0;
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.translate(mix(a0.left - c.left, dx + dr.width / 2, t), mix(a0.top - c.top, dy + sy, t));
      ctx.rotate(tilt * (1 - t));
      var half = mix(cw * 1.3, dr.width / 2 + 14, t), th = mix(band, 10, t);
      ctx.fillStyle = INK;
      ctx.fillRect(-half, -th / 2, half * 2, th);
      if (t < 0.5) {
        var ts = getComputedStyle(tag);
        ctx.globalAlpha = 1 - t * 2;
        ctx.fillStyle = LIGHT;
        ctx.font = "500 " + ts.fontSize + " " + ts.fontFamily;
        if ("letterSpacing" in ctx) ctx.letterSpacing = ts.letterSpacing;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("{{PERSON_1}}", 0, 0);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  };

  var frame = function () {
    aim();
    b = Math.abs(bT - b) < 0.001 ? bT : b + (bT - b) * 0.16;
    f = Math.abs(fT - f) < 0.001 ? fT : f + (fT - f) * 0.16;
    if (dirty && f < 0.998 && b > 0) build();
    paintPage();
    draw();
    if (b !== bT || f !== fT) requestAnimationFrame(frame);
    else running = false;
  };
  /* while she is on screen the characters are tied to the page, so every scroll redraws */
  var kick = function () { if (ready && !running) { running = true; requestAnimationFrame(frame); } };

  pin();
  var fonts = document.fonts && document.fonts.load
    ? Promise.all(['400 16px "Familjen Grotesk"', '700 16px "Familjen Grotesk"', '400 12px "IBM Plex Mono"', '500 12px "IBM Plex Mono"'].map(function (s) { return document.fonts.load(s); }))
    : Promise.resolve();
  var face = img.complete && img.currentSrc ? (img.naturalWidth ? Promise.resolve() : Promise.reject()) : new Promise(function (ok, no) {
    img.addEventListener("load", ok, { once: true });
    img.addEventListener("error", no, { once: true });
  });
  Promise.all([face, fonts.catch(function () {})]).then(function () {
    map = readFace();
    pin();
    if (!build()) return giveUp();
    ready = true;
    aim(); b = bT; f = fT;
    paintPage(); draw();
    window.addEventListener("scroll", kick, { passive: true });
    document.addEventListener("cloak:letter", function () { dirty = true; });
    var wait = null;
    window.addEventListener("resize", function () {
      clearTimeout(wait);
      wait = setTimeout(function () {
        /* phones resize when the address bar hides: nothing has really moved */
        if (window.innerWidth === lastW && Math.abs(window.innerHeight - lastH) < 120) return;
        pin(); build(); kick();
      }, 160);
    });
  }).catch(giveUp);
})();
