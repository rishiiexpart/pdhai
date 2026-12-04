/* SmartLearn classroom for the PadhAI smartboard.
 * Self-contained: draws a chalkboard and Mimi (teacher) on a <canvas>.
 * padhai.html drives it through window.MimiClassroom:
 *   mount(host) -> boolean, render(title, lines), point(lineIndex, sentence), pause(), idle(), destroy()
 * No network calls, no external libraries. Student-visible text is English only.
 */
(function () {
  'use strict';
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var C = { host: null, cv: null, ctx: null, w: 0, h: 0, dpr: 1, title: '', lines: [], rows: [],
    t0: 0, reveal: 0, target: -1, talking: false, raf: 0, mx: 0, tx: 0, blinkAt: 0, ro: null };

  function now() { return (window.performance && performance.now()) || Date.now(); }

  function layout() {
    if (!C.cv) return;
    var w = Math.max(280, C.host.clientWidth || 320);
    var ctx = C.ctx, boardW = w - Math.min(150, w * 0.32) - 28;
    ctx.font = '600 17px "Segoe Print", "Comic Sans MS", cursive';
    C.rows = [];
    C.lines.forEach(function (ln, i) {
      var words = String(ln).split(/\s+/), cur = '';
      words.forEach(function (wd) {
        var test = cur ? cur + ' ' + wd : wd;
        if (ctx.measureText(test).width > boardW - 36 && cur) { C.rows.push({ text: cur, line: i }); cur = wd; } else cur = test;
      });
      if (cur) C.rows.push({ text: cur, line: i });
    });
    var h = Math.max(300, 92 + C.rows.length * 28 + 40);
    C.dpr = Math.min(2, window.devicePixelRatio || 1);
    C.w = w; C.h = h; C.boardW = boardW;
    C.cv.width = Math.round(w * C.dpr); C.cv.height = Math.round(h * C.dpr);
    C.cv.style.width = w + 'px'; C.cv.style.height = h + 'px';
    if (!C.mx) C.mx = w - 70;
  }

  function rowY(r) { return 92 + r * 28; }
  function lineBox(k) {
    var first = -1, last = -1;
    C.rows.forEach(function (r, i) { if (r.line === k) { if (first < 0) first = i; last = i; } });
    return first < 0 ? null : { y: (rowY(first) + rowY(last)) / 2 - 6, y0: rowY(first) - 20, y1: rowY(last) + 8 };
  }

  function drawBoard(t) {
    var x = C.ctx, bw = C.boardW;
    x.fillStyle = '#5b3a1e'; x.fillRect(8, 8, bw + 12, C.h - 26);
    x.fillStyle = '#1f3d2f'; x.fillRect(14, 14, bw, C.h - 38);
    x.fillStyle = 'rgba(255,255,255,0.03)'; for (var i = 0; i < 6; i++) x.fillRect(14, 14 + i * 50, bw, 18);
    x.fillStyle = '#facc15'; x.font = '700 20px "Segoe Print", "Comic Sans MS", cursive';
    x.fillText(C.title.slice(0, 60), 30, 50);
    x.strokeStyle = 'rgba(250,204,21,0.5)'; x.lineWidth = 2; x.beginPath(); x.moveTo(30, 60); x.lineTo(Math.min(bw - 10, 30 + x.measureText(C.title.slice(0, 60)).width), 60); x.stroke();
    var box = C.target >= 0 ? lineBox(C.target) : null;
    if (box) { x.fillStyle = 'rgba(250,204,21,0.13)'; x.fillRect(22, box.y0, bw - 16, box.y1 - box.y0); }
    x.font = '600 17px "Segoe Print", "Comic Sans MS", cursive';
    var chars = reduce ? 1e9 : Math.floor((t - C.t0) / 28), used = 0;
    C.rows.forEach(function (r, i) {
      var s = r.text; if (used >= chars) return;
      var vis = s.slice(0, Math.max(0, chars - used)); used += s.length + 4;
      x.fillStyle = r.line === C.target ? '#fff7cc' : '#eef2ea';
      x.fillText(vis, 32, rowY(i));
      if (r.line === C.target) { x.strokeStyle = '#facc15'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(32, rowY(i) + 5); x.lineTo(32 + x.measureText(vis).width, rowY(i) + 5); x.stroke(); }
    });
    C.writing = used < chars ? false : true;
    x.fillStyle = '#e5e7eb'; x.fillRect(bw - 40, C.h - 30, 22, 5);
  }

  function drawMimi(t) {
    var x = C.ctx, floor = C.h - 18, walking = Math.abs(C.tx - C.mx) > 1.5;
    C.mx += (C.tx - C.mx) * (reduce ? 1 : 0.08);
    var bob = walking ? Math.abs(Math.sin(t / 110)) * 4 : Math.sin(t / 600) * 1.5;
    var cx = C.mx, hy = floor - 150 - bob;
    var step = walking ? Math.sin(t / 110) * 9 : 0;
    // legs
    x.strokeStyle = '#3b2f4a'; x.lineWidth = 6; x.lineCap = 'round';
    x.beginPath(); x.moveTo(cx - 8, floor - 52 - bob); x.lineTo(cx - 9 + step, floor - 4); x.moveTo(cx + 8, floor - 52 - bob); x.lineTo(cx + 9 - step, floor - 4); x.stroke();
    // dress
    x.fillStyle = '#7c5cff'; x.beginPath(); x.moveTo(cx - 16, hy + 44); x.lineTo(cx + 16, hy + 44); x.lineTo(cx + 30, floor - 48 - bob); x.lineTo(cx - 30, floor - 48 - bob); x.closePath(); x.fill();
    x.fillStyle = '#ffffff'; x.beginPath(); x.moveTo(cx - 8, hy + 44); x.lineTo(cx, hy + 56); x.lineTo(cx + 8, hy + 44); x.fill();
    // pointing arm towards target line
    var box = C.target >= 0 ? lineBox(C.target) : null;
    var sx = cx - 14, sy = hy + 54, ang = box ? Math.atan2(box.y - sy, Math.min(C.boardW - 20, cx - 60) - sx) : 2.0;
    var len = box ? 62 : 34;
    x.strokeStyle = '#ffd9c2'; x.lineWidth = 6;
    x.beginPath(); x.moveTo(sx, sy); var ex = sx + Math.cos(ang) * 30, ey = sy + Math.sin(ang) * 30; x.lineTo(ex, ey); x.stroke();
    if (box) { x.strokeStyle = '#c08a4a'; x.lineWidth = 3; x.beginPath(); x.moveTo(ex, ey); x.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len); x.stroke(); }
    x.strokeStyle = '#ffd9c2'; x.lineWidth = 6; x.beginPath(); x.moveTo(cx + 14, sy); x.lineTo(cx + 22, sy + 30); x.stroke();
    // hair back + twin tails
    x.fillStyle = '#ff7eb6';
    x.beginPath(); x.ellipse(cx - 30, hy + 20, 10, 24, 0.3, 0, 7); x.ellipse(cx + 30, hy + 20, 10, 24, -0.3, 0, 7); x.fill();
    x.beginPath(); x.arc(cx, hy, 30, 0, 7); x.fill();
    // face
    x.fillStyle = '#ffe3d1'; x.beginPath(); x.ellipse(cx, hy + 6, 25, 24, 0, 0, 7); x.fill();
    // bangs
    x.fillStyle = '#ff7eb6'; x.beginPath(); x.moveTo(cx - 28, hy); x.quadraticCurveTo(cx - 10, hy - 34, cx + 28, hy);
    x.lineTo(cx + 18, hy - 6); x.lineTo(cx + 8, hy + 2); x.lineTo(cx, hy - 8); x.lineTo(cx - 10, hy + 2); x.lineTo(cx - 20, hy - 6); x.closePath(); x.fill();
    // eyes (blink)
    if (t > C.blinkAt + 3800) C.blinkAt = t;
    var blink = t - C.blinkAt < 140;
    [-10, 10].forEach(function (dx) {
      if (blink) { x.strokeStyle = '#2d1b3d'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx + dx - 5, hy + 8); x.lineTo(cx + dx + 5, hy + 8); x.stroke(); return; }
      x.fillStyle = '#2d1b3d'; x.beginPath(); x.ellipse(cx + dx, hy + 8, 5, 7, 0, 0, 7); x.fill();
      x.fillStyle = '#ffffff'; x.beginPath(); x.arc(cx + dx - 1.5, hy + 5, 2, 0, 7); x.fill();
    });
    x.fillStyle = 'rgba(255,120,150,0.45)'; x.beginPath(); x.ellipse(cx - 16, hy + 17, 4, 2.5, 0, 0, 7); x.ellipse(cx + 16, hy + 17, 4, 2.5, 0, 0, 7); x.fill();
    // mouth
    var open = C.talking && !reduce ? (Math.sin(t / 85) + 1) * 2.4 : 0;
    x.fillStyle = '#b4415a'; x.beginPath(); x.ellipse(cx, hy + 21, 4, 1.2 + open, 0, 0, 7); x.fill();
  }

  function frame() {
    C.raf = 0;
    if (!C.cv || !C.cv.isConnected) return;
    var t = now();
    C.ctx.setTransform(C.dpr, 0, 0, C.dpr, 0, 0);
    C.ctx.clearRect(0, 0, C.w, C.h);
    drawBoard(t); drawMimi(t);
    var moving = Math.abs(C.tx - C.mx) > 1.5;
    var visible = C.cv.offsetParent !== null && !document.hidden;
    if (visible && (C.talking || moving || !C.writing)) C.raf = requestAnimationFrame(frame);
  }
  function kick() { if (!C.raf && C.cv) C.raf = requestAnimationFrame(frame); }

  window.MimiClassroom = {
    mount: function (host) {
      try {
        if (C.cv && C.cv.isConnected) return true;
        var cv = document.createElement('canvas');
        var ctx = cv.getContext && cv.getContext('2d');
        if (!ctx || !host) return false;
        cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Mimi teaching at the board');
        cv.style.display = 'block'; cv.style.maxWidth = '100%'; cv.style.borderRadius = '12px';
        host.textContent = ''; host.appendChild(cv);
        C.host = host; C.cv = cv; C.ctx = ctx;
        if (window.ResizeObserver) { C.ro = new ResizeObserver(function () { layout(); kick(); }); C.ro.observe(host); }
        layout(); kick();
        return true;
      } catch (e) { return false; }
    },
    render: function (title, lines) {
      C.title = String(title || ''); C.lines = (lines || []).map(String);
      C.target = -1; C.t0 = now(); C.writing = false; layout();
      C.tx = C.w - 70; kick();
    },
    point: function (k, sentence) {
      C.target = typeof k === 'number' ? k : -1; C.talking = true;
      var box = C.target >= 0 ? lineBox(C.target) : null;
      C.tx = box ? Math.max(C.boardW - 10, C.w - 110) + Math.min(30, box.y / 20) : C.w - 70;
      kick();
    },
    pause: function () { C.talking = false; kick(); },
    idle: function () { C.talking = false; C.target = -1; C.tx = C.w - 70; kick(); },
    destroy: function () {
      if (C.raf) cancelAnimationFrame(C.raf); C.raf = 0;
      if (C.ro) C.ro.disconnect(); C.ro = null;
      if (C.cv && C.cv.parentNode) C.cv.parentNode.removeChild(C.cv);
      C.cv = null; C.ctx = null; C.mx = 0;
    }
  };
})();
