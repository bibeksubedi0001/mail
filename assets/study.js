(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', LABS = {};
  function all(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function one(sel, el) { return (el || document).querySelector(sel); }
  function h(tag, cls, text) {
    var x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text != null) x.textContent = text;
    return x;
  }
  function s(tag, attrs, text) {
    var x = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { x.setAttribute(k, attrs[k]); });
    if (text != null) x.textContent = text;
    return x;
  }
  function put(parent) {
    for (var i = 1; i < arguments.length; i += 1) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function fill(t, o) { return String(t).replace(/\{(\w+)\}/g, function (m, k) { return o[k] == null ? '' : o[k]; }); }
  function f4(v) { return v.toFixed(4); }
  function lg(v) { return Math.log(v) / Math.LN10; }
  function sig(v, n) {  // n significant digits and no exponent: 0.0224 -> 0.022, 0.358 -> 0.36, 128 -> 128
    if (!isFinite(v) || v === 0) return '0';
    var d = (n || 2) - 1 - Math.floor(lg(Math.abs(v)));
    return v.toFixed(Math.max(0, Math.min(d, 8)));
  }
  function short(v) { return String(+sig(v, 2)); }  // two significant digits, without zeros at the end: 8, 0.5, 0.022
  function narrow() { return window.innerWidth < 700; }
  function trim(v, n) {  // up to n decimals, without zeros at the end
    var t = v.toFixed(n);
    return t.indexOf('.') < 0 ? t : t.replace(/0+$/, '').replace(/\.$/, '');
  }
  function press(b, on) { b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  function path(pts) {
    return pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
  }

  // ---------------------------------------------------------------- parts shared by the figures
  function seg(box, label, items, pick) {  // a row of buttons of which one is pressed; items: [{id, name, k}]
    var row = h('div', 'lab-row'), grp = h('div', 'seg'), btns = {};
    grp.setAttribute('role', 'group');
    grp.setAttribute('aria-label', label);
    items.forEach(function (it) {
      var b = h('button', '', it.name);
      b.type = 'button';
      if (it.k) b.appendChild(h('span', 'k', it.k));
      b.addEventListener('click', function () { pick(it.id); });
      btns[it.id] = b;
      grp.appendChild(b);
    });
    put(box, put(row, h('span', 'lbl', label), grp));
    return {
      set: function (id) { Object.keys(btns).forEach(function (k) { press(btns[k], k === String(id)); }); },
      able: function (ok) { Object.keys(btns).forEach(function (k) { btns[k].disabled = !ok(k); }); }
    };
  }
  function slide(box, label, max, start, marks, move) {  // a slider; marks: [[place from 0 to 1, text]]
    var wrap = h('label', 'lab-slide'), input = h('input'), mk = h('div', 'lab-marks');
    input.type = 'range'; input.min = 0; input.max = max; input.step = 1; input.value = start;
    (marks || []).forEach(function (m) {
      var sp = h('span', '', m[1]);
      sp.style.left = (100 * m[0]) + '%';
      mk.appendChild(sp);
    });
    input.addEventListener('input', function () { move(+input.value); });
    put(box, put(wrap, h('span', 'lbl', label), input, marks && marks.length ? mk : null));
    return input;
  }
  function chart(parent, w, hgt, label, minw) {
    var wrap = h('div', 'pscroll'), el = s('svg', {'class': 'chart pchart', viewBox: '0 0 ' + w + ' ' + hgt, role: 'img', 'aria-label': label});
    if (minw) el.style.minWidth = minw + 'px';
    put(parent, put(wrap, el));
    return el;
  }
  function legend(parent, items) {  // items: [[class, text]]
    var box = h('div', 'legend');
    items.forEach(function (it) { put(box, put(h('span'), h('i', it[0]), document.createTextNode(it[1]))); });
    return put(parent, box);
  }

  // ---------------------------------------------------------------- one case of the runs: its inlet signal and every model's error
  LABS.results = function (box, d, ctl, out) {
    var T = d.text, LO = -4.5;
    var st = {m: d.start[0], pe: d.start[1], g: d.start[2], guess: false, open: true, said: '', right: 0, asked: 0};
    function medium() { return d.media.filter(function (m) { return m.id === st.m; })[0]; }
    function signal() { return d.signals.filter(function (g) { return g.id === st.g; })[0]; }
    function values(g) { return (d.values[st.m + ':' + st.pe] || {})[g || st.g] || null; }
    function fix() {  // a Peclet number and a signal that were run on this medium; in the test the numbers are covered again
      if (medium().pes.indexOf(st.pe) < 0) st.pe = d.start[1];
      if (!values()) st.g = d.start[2];
      st.open = !st.guess;
      st.said = '';
    }
    var segM = seg(ctl, T.medium, d.media, function (id) { st.m = id; fix(); paint(); });
    var segP = seg(ctl, T.pe, d.pes.map(function (p) { return {id: p, name: String(p)}; }), function (id) { st.pe = +id; fix(); paint(); });
    var segG = seg(ctl, T.signal, d.signals.map(function (g) { return {id: g.id, name: g.short}; }), function (id) { st.g = id; fix(); paint(); });
    var row = h('div', 'lab-row'), gb = h('button', 'btn', T.guess), tally = h('span', 'count');
    var grid = h('div', 'lab-grid'), left = h('div'), right = h('div');
    gb.type = 'button';
    press(gb, false);
    gb.addEventListener('click', function () { st.guess = !st.guess; fix(); paint(); });
    put(ctl, put(row, h('span', 'lbl', T.test), gb, tally));
    put(out, put(grid, left, right));

    function F(g, t) {  // the inlet signals of the runs; t in units of the time scale of the limit
      var u;
      if (g.kind === 'sin') return 0.5 - 0.5 * Math.cos(2 * g.s * t);
      if (g.kind === 'pulse') return t < Math.PI ? 0.5 - 0.5 * Math.cos(2 * t) : 0;
      if (g.kind === 'rise') return 1 - Math.exp(-t);
      u = Math.E * t;
      return 1 - (1 + u) * Math.exp(-u);
    }
    function drawSignal() {
      var W = 420, H = 190, l = 30, r = 8, t = 8, b = 30, g = signal(), own = d.signals[d.own], pts = [], ref = [], i, tt, el;
      function X(v) { return l + (W - l - r) * v / d.tmax; }
      function Y(v) { return H - b - (H - b - t) * v; }
      clear(left);
      put(left, h('span', 'lbl', T.inlet));
      el = chart(left, W, H, g.name, 0);
      [0, 0.5, 1].forEach(function (v) {
        put(el, s('line', {'class': v ? 'grid' : 'axis', x1: l, x2: W - r, y1: Y(v), y2: Y(v)}),
          s('text', {'class': 'tick', x: l - 6, y: Y(v) + 4, 'text-anchor': 'end'}, String(v)));
      });
      for (i = 0; i <= Math.floor(d.tmax); i += 1) put(el, s('text', {'class': 'tick', x: X(i), y: H - b + 15, 'text-anchor': 'middle'}, String(i)));
      put(el, s('text', {'class': 'atitle', x: (l + W - r) / 2, y: H - 3, 'text-anchor': 'middle'}, T.time));
      for (i = 0; i <= 880; i += 1) {
        tt = d.tmax * i / 880;
        pts.push([X(tt), Y(F(g, tt))]);
        ref.push([X(tt), Y(F(own, tt))]);
      }
      if (g.id !== own.id) put(el, s('path', {'class': 'ln thin k6', d: path(ref)}));
      put(el, s('path', {'class': 'ln k0', d: path(pts)}));
      put(left, h('p', 'lab-cap', g.where));
    }
    function pct(v) { return Math.max(1.5, Math.min(100, 100 * (lg(v) - LO) / -LO)); }
    function name(m) { return fill(m.name, {half: medium().half || ''}); }
    function ranked(v) {
      return d.models.filter(function (m) { return v[m.id] != null; }).map(function (m) { return {m: m, v: v[m.id]}; })
        .sort(function (a, b) { return a.v - b.v; });
    }
    function drawBars(v) {
      var wrap = h('div', 'lab-bars'), sc = h('div', 'lb-row lb-scale'), tr = h('span', 'lb-track');
      d.models.forEach(function (m) {
        var rw, track, val, mark, bar;
        if (!(m.id in v)) return;
        rw = h('div', 'lb-row'); track = h('span', 'lb-track'); val = h('b', 'lb-val'); mark = h('em');
        mark.style.left = pct(d.promise) + '%';
        if (v[m.id] == null) {
          rw.className += ' is-none';
          val.textContent = T.not_run;
        } else {
          bar = h('i', m.cls);
          bar.style.width = pct(v[m.id]) + '%';
          track.appendChild(bar);
          val.textContent = f4(v[m.id]);
        }
        track.appendChild(mark);
        put(wrap, put(rw, h('span', 'lb-name', name(m)), track, val));
      });
      [0.0001, 0.001, 0.01, 0.1, 1].forEach(function (x) {
        var sp = h('span', '', String(x));
        sp.style.left = pct(x) + '%';
        tr.appendChild(sp);
      });
      return put(wrap, put(sc, h('span', 'lb-name'), tr, h('b', 'lb-val')));
    }
    function verdict(v) {
      var got = ranked(v), best = got[0], parts = [fill(T.closest, {name: name(best.m), v: f4(best.v)})];
      got.slice(1).forEach(function (x) {
        var r = x.v / best.v;
        parts.push(fill(r < 1.05 ? T.same : T.then, {name: name(x.m), v: f4(x.v), r: r >= 10 ? r.toFixed(0) : r.toFixed(1)}));
      });
      parts.push(fill(signal().s > 1 ? T.outside : v.m10 <= d.promise ? T.kept : T.broken, {v: f4(v.m10)}));
      return parts.join(' ');
    }
    function drawQuiz(v) {
      var wrap = h('div', 'lab-quiz'), btns = h('div', 'lab-row'), got = ranked(v);
      d.models.forEach(function (m) {
        var b;
        if (v[m.id] == null) return;
        b = h('button', 'btn', name(m));
        b.type = 'button';
        b.addEventListener('click', function () {
          var ok = v[m.id] / got[0].v < 1.05;
          st.asked += 1;
          if (ok) st.right += 1;
          st.said = ok ? T.right : T.wrong;
          st.open = true;
          paint();
        });
        btns.appendChild(b);
      });
      return put(wrap, h('p', 'lab-read', T.ask), btns);
    }
    function paint() {
      var v = values(), m = medium(), read;
      segM.set(st.m); segP.set(st.pe); segG.set(st.g);
      segP.able(function (k) { return m.pes.indexOf(+k) >= 0; });
      segG.able(function (k) { return !!values(k); });
      press(gb, st.guess);
      gb.textContent = st.guess ? T.guess_off : T.guess;
      tally.textContent = st.asked ? fill(T.tally, {a: st.right, b: st.asked}) : '';
      drawSignal();
      clear(right);
      put(right, h('span', 'lbl', fill(T.errors, {medium: m.name, pe: st.pe})));
      if (st.guess && !st.open) { put(right, drawQuiz(v)); return; }
      read = h('p', 'lab-read');
      if (st.said) put(read, h('b', '', st.said + ' '));
      read.appendChild(document.createTextNode(verdict(v)));
      put(right, drawBars(v), read, h('p', 'lab-note', m.note));
    }
    fix();
    paint();
  };

  // ---------------------------------------------------------------- an error that grows in proportion to a number: lines, the runs, a mark that moves
  LABS.rule = function (box, d, ctl, out) {
    var T = d.text, W = narrow() ? 380 : 560, H = narrow() ? 300 : 330, l = narrow() ? 44 : 54, r = 14, t = 26, b = 46;
    var X0 = lg(d.x[0]), X1 = lg(d.x[1]), Y0 = lg(d.y[0]), Y1 = lg(d.y[1]);
    function X(u) { return l + (W - l - r) * (lg(u) - X0) / (X1 - X0); }
    function Y(v) { return H - b - (H - b - t) * (lg(Math.max(d.y[0], Math.min(d.y[1], v))) - Y0) / (Y1 - Y0); }
    var input = slide(ctl, T.slider, d.steps, d.start, d.marks, paint);
    var el = chart(out, W, H, T.label, 0), read = h('p', 'lab-read'), mark = s('line', {'class': 'pick', y1: t, y2: H - b}), dots;
    d.yticks.forEach(function (v) {
      put(el, s('line', {'class': 'grid', x1: l, x2: W - r, y1: Y(v), y2: Y(v)}), s('text', {'class': 'tick', x: l - 7, y: Y(v) + 4, 'text-anchor': 'end'}, String(v)));
    });
    d.xticks.forEach(function (v) {
      put(el, s('line', {'class': 'tickm', x1: X(v), x2: X(v), y1: H - b, y2: H - b + 4}), s('text', {'class': 'tick', x: X(v), y: H - b + 17, 'text-anchor': 'middle'}, String(v)));
    });
    put(el, s('line', {'class': 'axis', x1: l, x2: W - r, y1: H - b, y2: H - b}),
      s('text', {'class': 'atitle', x: (l + W - r) / 2, y: H - 6, 'text-anchor': 'middle'}, T.xtitle), s('text', {'class': 'atitle', x: 0, y: 11}, T.ytitle),
      s('line', {'class': 'ref', x1: l, x2: W - r, y1: Y(d.promise), y2: Y(d.promise)}), s('text', {'class': 'lbl halo', x: l + 6, y: Y(d.promise) - 5}, T.promise));
    d.series.forEach(function (q) {
      var u1 = Math.min(d.x[1], d.y[1] / q.k), x = X(q.test[0]), y = Y(q.test[1]), dia;
      put(el, s('path', {'class': 'ln ' + q.cls, d: path([[X(d.x[0]), Y(q.k * d.x[0])], [X(u1), Y(q.k * u1)]])}));
      q.points.forEach(function (p) {
        put(el, s('circle', {'class': q.cls, cx: X(p[0]), cy: Y(p[1]), r: 4.6, tabindex: 0,
          'data-tip': fill(T.tip, {name: q.name, what: p[2], u: short(p[0]), v: f4(p[1]), rule: short(q.k * p[0])})}));
      });
      dia = s('path', {'class': 'ln k4', d: 'M' + x + ',' + (y - 6.5) + 'L' + (x + 6.5) + ',' + y + 'L' + x + ',' + (y + 6.5) + 'L' + (x - 6.5) + ',' + y + 'Z', tabindex: 0,
        'data-tip': fill(T.tip, {name: q.name, what: T.test, u: short(q.test[0]), v: f4(q.test[1]), rule: short(q.k * q.test[0])})});
      dia.style.fill = 'var(--white)';
      put(el, dia);
    });
    dots = d.series.map(function (q) { return s('circle', {'class': 'open ' + q.cls, r: 5.5}); });
    put(el, mark);
    dots.forEach(function (c) { el.appendChild(c); });
    legend(out, d.legend);
    put(out, read, h('p', 'lab-note', T.note));
    function paint(i) {
      var sv = d.s0 * Math.pow(2, i / d.per), u = 2 * sv * sv, idx = i % d.per === 0 ? i / d.per : -1, lines;
      mark.setAttribute('x1', X(u)); mark.setAttribute('x2', X(u));
      d.series.forEach(function (q, j) { dots[j].setAttribute('cx', X(u)); dots[j].setAttribute('cy', Y(q.k * u)); });
      lines = [fill(T.at, {s: trim(sv, 2), u: short(u)}), fill(T.gives, {a: short(d.series[0].k * u), b: short(d.series[1].k * u)})];
      if (idx >= 0) lines.push(fill(T.measured, {what: d.series[0].points[idx][2], a: f4(d.series[0].points[idx][1]), b: f4(d.series[1].points[idx][1])}));
      read.textContent = lines.join(' ');
      input.setAttribute('aria-valuetext', trim(sv, 2));
    }
    paint(d.start);
  };

  // ---------------------------------------------------------------- one store that follows a swinging signal, and a series in time derivatives of it
  LABS.lag = function (box, d, ctl, out) {
    var T = d.text, st = {i: d.start, n: 1}, W = narrow() ? 380 : 560, H = narrow() ? 250 : 270, l = 36, r = 10, t = 10, b = 36, ya = -0.5, yb = 1.5;
    function X(p) { return l + (W - l - r) * p / 2; }
    function Y(v) { return H - b - (H - b - t) * (v - ya) / (yb - ya); }
    function xv(i) { return d.x0 * Math.pow(10, i / d.per); }
    var marks = d.marks.map(function (m) { return [lg(m / d.x0) * d.per / d.steps, String(m)]; });
    var input = slide(ctl, T.slider, d.steps, d.start, marks, function (i) { st.i = i; paint(); });
    var segN = seg(ctl, T.terms, d.terms.map(function (nm, k) { return {id: k + 1, name: nm}; }), function (id) { st.n = +id; paint(); });
    var el = chart(out, W, H, T.label, 0), read = h('p', 'lab-read'), id = 'labclip' + Math.random().toString(36).slice(2);
    var clip = s('clipPath', {id: id}), pc = s('path', {'class': 'ln k0'}), pe = s('path', {'class': 'ln k1'});
    var pa = s('path', {'class': 'ln dash k2', 'clip-path': 'url(#' + id + ')'});
    clip.appendChild(s('rect', {x: l, y: t, width: W - l - r, height: H - b - t}));
    put(el, put(s('defs'), clip));
    [-0.5, 0, 0.5, 1, 1.5].forEach(function (v) {
      put(el, s('line', {'class': v === 0 ? 'axis' : 'grid', x1: l, x2: W - r, y1: Y(v), y2: Y(v)}),
        s('text', {'class': 'tick', x: l - 6, y: Y(v) + 4, 'text-anchor': 'end'}, String(v).replace('-', '\u2212')));
    });
    [0, 0.5, 1, 1.5, 2].forEach(function (v) { put(el, s('text', {'class': 'tick', x: X(v), y: H - b + 17, 'text-anchor': 'middle'}, String(v))); });
    put(el, s('text', {'class': 'atitle', x: (l + W - r) / 2, y: H - 4, 'text-anchor': 'middle'}, T.xtitle), pa, pe, pc);
    legend(out, d.legend);
    put(out, read, h('p', 'lab-note', T.note));
    function paint() {
      var x = xv(st.i), xr = +trim(x, 2), den = 1 + x * x, c = [], e = [], a = [], k, th, cm, ap, err;
      for (k = 0; k <= 400; k += 1) {
        th = 4 * Math.PI * k / 400;
        cm = 0.5 - 0.5 * Math.cos(th);
        ap = cm - 0.5 * x * Math.sin(th);
        if (st.n > 1) ap += 0.5 * x * x * Math.cos(th);
        if (st.n > 2) ap += 0.5 * x * x * x * Math.sin(th);
        c.push([X(k / 200), Y(cm)]);
        e.push([X(k / 200), Y(0.5 - 0.5 * (Math.cos(th) + x * Math.sin(th)) / den)]);
        a.push([X(k / 200), Y(Math.max(-6, Math.min(7, ap)))]);
      }
      pc.setAttribute('d', path(c)); pe.setAttribute('d', path(e)); pa.setAttribute('d', path(a));
      segN.set(st.n);
      err = 100 * Math.pow(x, st.n + 1) / Math.sqrt(den);
      read.textContent = [fill(T.follows, {x: trim(x, 2), amp: Math.round(100 / Math.sqrt(den)), lag: trim(Math.atan(x) / (2 * Math.PI), 2)}),
        fill(err >= 1000 ? T.far : T.off, {n: d.kept[st.n - 1], err: short(err)}), xr < 1 ? T.below : xr > 1 ? T.above : T.at1,
        xr < d.zone[0] ? T.z0 : xr > d.zone[1] ? T.z2 : T.z1].join(' ');
      input.setAttribute('aria-valuetext', trim(x, 2));
    }
    paint();
  };

  // ---------------------------------------------------------------- two states of one thing: a drawing of a time step, and bars that move
  LABS.slip = function (box, d, ctl, out) {
    var T = d.text, st = d.states[0].id, W = narrow() ? 380 : 560, H = 214, xs = [0.27 * W, 0.52 * W, 0.77 * W], base = 150, pts = [], x;
    function fy(v) { return base - 22 - 96 * (1 - Math.exp(-(v - 30) / (0.45 * W))); }
    var segS = seg(ctl, T.pick, d.states, function (id) { st = id; paint(); });
    var el = chart(out, W, H, T.label, 0), read = h('p', 'lab-read'), wrap = h('div', 'lab-bars'), sc = h('div', 'lb-row lb-scale'), tr = h('span', 'lb-track');
    var used = [0, 1].map(function () { return {dot: s('circle', {r: 6.5}), lead: s('line', {'class': 'sep'}), text: s('text', {'class': 'lbl halo', 'text-anchor': 'middle'})}; });
    var rows = d.rows.map(function (rw) {
      var row = h('div', 'lb-row'), track = h('span', 'lb-track'), bar = h('i'), val = h('b', 'lb-val');
      track.appendChild(bar);
      put(wrap, put(row, h('span', 'lb-name', rw.name), track, val));
      return {bar: bar, val: val, v: rw.v};
    });
    d.scale.forEach(function (v) {
      var sp = h('span', '', String(v));
      sp.style.left = (100 * v / d.max) + '%';
      tr.appendChild(sp);
    });
    put(wrap, put(sc, h('span', 'lb-name'), tr, h('b', 'lb-val')));
    for (x = 30; x <= W - 20; x += 5) pts.push([x, fy(x)]);
    put(el, s('line', {'class': 'axis', x1: 30, x2: W - 20, y1: base, y2: base}), s('path', {'class': 'ln k0', d: path(pts)}));
    xs.forEach(function (v, i) {
      put(el, s('line', {'class': 'tickm', x1: v, x2: v, y1: base, y2: base + 5}), s('text', {'class': 'tick', x: v, y: base + 19, 'text-anchor': 'middle'}, d.times[i]));
    });
    put(el, s('line', {'class': 'arrowln', x1: xs[0], x2: xs[1], y1: base + 34, y2: base + 34}),
      s('text', {'class': 'lbl', x: (xs[0] + xs[1]) / 2, y: base + 52, 'text-anchor': 'middle'}, T.step),
      s('circle', {'class': 'open k0', cx: xs[1], cy: fy(xs[1]), r: 11}),
      s('text', {'class': 'lbl halo', x: xs[1] + 14, y: fy(xs[1]) - 19, 'text-anchor': 'end'}, T.truth));
    used.forEach(function (u) { put(el, u.lead, u.dot, u.text); });
    put(out, read, h('span', 'lbl lab-sub', T.bars), wrap, h('p', 'lab-note', T.note));
    function paint() {
      var k = d.states.map(function (q) { return q.id; }).indexOf(st), cur = d.states[k];
      segS.set(st);
      used.forEach(function (u, j) {
        var v = xs[cur.at[j]];
        u.dot.setAttribute('class', cur.cls); u.dot.setAttribute('cx', v); u.dot.setAttribute('cy', fy(v));
        u.lead.setAttribute('x1', v); u.lead.setAttribute('x2', v); u.lead.setAttribute('y1', fy(v)); u.lead.setAttribute('y2', base);
        u.text.setAttribute('x', v); u.text.setAttribute('y', fy(v) + 26);
        u.text.textContent = d.ends[j];
      });
      rows.forEach(function (q) {
        q.bar.className = cur.cls;
        q.bar.style.width = Math.max(1, 100 * q.v[k] / d.max) + '%';
        q.val.textContent = f4(q.v[k]);
      });
      read.textContent = cur.says;
    }
    paint();
  };

  all('[data-lab]').forEach(function (box) {
    var src = one('script[type="application/json"]', box), fn = LABS[box.getAttribute('data-lab')];
    var ctl = one('.lab-ctl', box), out = one('.lab-out', box);
    if (!src || !fn || !ctl || !out) return;
    try {
      var d = JSON.parse(src.textContent);
      clear(ctl); clear(out);
      fn(box, d, ctl, out);
    } catch (err) {
      clear(ctl); clear(out);
      out.appendChild(h('p', 'lab-note', 'This figure could not be drawn: ' + err.message));
    }
  });

  // ---------------------------------------------------------------- one panel of several at a time
  all('[data-pick]').forEach(function (box) {
    var btns = all('button[data-p]', box), panels = all('[data-panel]', box), at = 0;
    function pick(i) {
      at = (i + panels.length) % panels.length;
      btns.forEach(function (b, k) { press(b, k === at); });
      panels.forEach(function (p, k) { p.hidden = k !== at; });
    }
    btns.forEach(function (b, k) { b.addEventListener('click', function () { pick(k); }); });
    all('button[data-pstep]', box).forEach(function (b) { b.addEventListener('click', function () { pick(at + (+b.getAttribute('data-pstep'))); }); });
    if (panels.length) pick(0);
  });
})();
