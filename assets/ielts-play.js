// Practice inside the IELTS notes (ielts_play.py). Every question, card and sentence is in the page; this only makes
// what it finds there work. What you do is kept in this browser, under rr:ielts-play:, and nowhere else.
(function () {
  'use strict';
  var KEY = 'rr:ielts-play:';
  function all(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function one(sel, el) { return (el || document).querySelector(sel); }
  function up(node, sel) { return node && node.closest ? node.closest(sel) : null; }
  function make(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function load(k, d) { try { var v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); } catch (err) { return d; } }
  function save(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (err) { /* nowhere to keep it: the page still works */ } }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function clock(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60); }
  function band(avg) { var f = avg - Math.floor(avg); return f < 0.25 ? Math.floor(avg) : f < 0.75 ? Math.floor(avg) + 0.5 : Math.ceil(avg); }
  var sound = null;
  function wake() {  // at a tap on Start: the sound the clock makes later is then allowed to play
    try {
      sound = sound || new (window.AudioContext || window.webkitAudioContext)();
      if (sound.state === 'suspended') sound.resume();
    } catch (err) { /* no sound: the clock still shows it */ }
  }
  function beep(freq) {
    try {
      wake();
      var o = sound.createOscillator(), g = sound.createGain();
      o.frequency.value = freq || 880; g.gain.value = 0.08;
      o.connect(g); g.connect(sound.destination);
      o.start(); o.stop(sound.currentTime + 0.3);
    } catch (err) { /* no sound: the clock still shows it */ }
  }
  var canSay = 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
  if (canSay) { try { window.speechSynthesis.getVoices(); } catch (err) { /* the list is asked for again when something is read */ } }
  function say(text, rate, done) {  // done: called once, when the voice has finished, was cut off, or never reported its end
    if (!canSay) return false;
    try {
      var u = new SpeechSynthesisUtterance(text), voices = window.speechSynthesis.getVoices();
      var pick = voices.filter(function (v) { return /^en[-_]GB/i.test(v.lang); })[0] || voices.filter(function (v) { return /^en/i.test(v.lang); })[0];
      u.lang = pick ? pick.lang : 'en-GB';
      if (pick) u.voice = pick;
      u.rate = rate || 1;
      window.speechSynthesis.cancel();
      if (done) {
        var over = false, guard = null, end = function () { if (over) return; over = true; clearTimeout(guard); done(); };
        u.onend = end; u.onerror = end;
        guard = setTimeout(end, 3000 + text.length * 110);
      }
      window.speechSynthesis.speak(u);
      return true;
    } catch (err) { return false; }
  }

  // ---------------------------------------------------------------- what is done: kept for each activity, shown on the board
  var board = one('[data-ip-board]');
  function status(root, st) {
    var out = one('[data-ip-status]', root);
    root.classList.toggle('is-done', !!(st && st.d));
    if (out) out.textContent = st && st.d ? 'Done' : '';
  }
  function mark(root, score, of, done) {
    var k = root.getAttribute('data-ip-key');
    if (!k) return;
    var p = load('progress', {}), old = p[k] || {};
    p[k] = {s: score, o: of, d: !!(done || old.d), t: Date.now()};
    save('progress', p);
    status(root, p[k]);
    paintBoard();
  }
  function paintBoard() {
    if (!board) return;
    var p = load('progress', {}), list = one('[data-ip-list]', board), done = 0, total = 0;
    list.textContent = '';
    all('.ip-sh[data-ip-name]').forEach(function (h) {  // a line for each section: its name, then what there is to do in it
      var row = make('div', 'ip-row'), name = make('a', 'ip-rowh', h.getAttribute('data-ip-name')), box = make('div', 'ip-list');
      name.href = '#' + h.id;
      all('.ip[data-ip-key]', up(h, 'section') || document).forEach(function (r) {
        var st = p[r.getAttribute('data-ip-key')], t = one('.ip-t', r), a = make('a', 'ip-go' + (st && st.d ? ' is-done' : ''));
        a.href = '#' + r.id;
        a.appendChild(make('span', '', t ? t.textContent : r.id));
        if (st && st.o > 1) a.appendChild(make('small', '', st.s + '/' + st.o));
        if (st && st.d) done++;
        total++;
        box.appendChild(a);
      });
      row.appendChild(name);
      row.appendChild(box);
      list.appendChild(row);
    });
    one('[data-ip-done]', board).textContent = done + ' of ' + total;
    one('[data-ip-bar]', board).style.width = (total ? Math.round(done / total * 100) : 0) + '%';
    var rev = load('revised', {}), secs = all('[data-ip-rev]');
    one('[data-ip-revd]', board).textContent = secs.filter(function (b) { return rev[b.getAttribute('data-ip-rev')]; }).length + ' of ' + secs.length;
  }

  // ---------------------------------------------------------------- a clock that runs through stages
  function Stages(list, onPaint, onStage, onEnd) {
    var total = 0, base = 0, elapsed = 0, tick = null, cur = -1;
    list.forEach(function (s) { total += s.secs; });
    function now() { return elapsed + (tick ? (Date.now() - base) / 1000 : 0); }
    function halt() { if (tick) { elapsed = now(); clearInterval(tick); tick = null; } }
    function frame() {
      var t = Math.min(total, now()), acc = 0, idx = list.length - 1;
      for (var i = 0; i < list.length; i++) { if (t < acc + list[i].secs) { idx = i; break; } acc += list[i].secs; }
      if (t >= total) { halt(); elapsed = total; onPaint({t: total, total: total, idx: list.length - 1, left: 0, end: true}); onEnd(); return; }
      if (idx !== cur) { cur = idx; onStage(idx); }
      onPaint({t: t, total: total, idx: idx, left: acc + list[idx].secs - t, end: false});
    }
    this.start = function () { if (tick) return; if (elapsed >= total) { elapsed = 0; cur = -1; } base = Date.now(); tick = setInterval(frame, 250); frame(); };
    this.pause = function () { halt(); frame(); };
    this.reset = function () { halt(); elapsed = 0; cur = -1; onPaint({t: 0, total: total, idx: 0, left: list[0].secs, end: false}); };
    this.running = function () { return !!tick; };
    this.ended = function () { return elapsed >= total; };
    this.reset();
  }

  var ENGINES = {};

  // ---------------------------------------------------------------- questions with choices
  ENGINES.quiz = function (root) {
    var qs = all('.ip-q', root), score = one('[data-ip-score]', root), right = 0, answered = 0;
    function paint() { score.textContent = answered ? right + ' of ' + qs.length + ' right' + (answered < qs.length ? ' so far' : '') : qs.length + ' questions'; }
    function mix() {
      qs.forEach(function (q) {
        var box = one('.ip-opts', q);
        if (!box.hasAttribute('data-fixed')) shuffle(all('.ip-opt', box)).forEach(function (b) { box.appendChild(b); });
      });
    }
    root.addEventListener('click', function (ev) {
      var b = up(ev.target, '.ip-opt'), q = up(b, '.ip-q');
      if (b && q && !q.classList.contains('is-set')) {
        var ok = b.hasAttribute('data-ok');
        q.classList.add('is-set'); answered++;
        if (ok) right++;
        all('.ip-opt', q).forEach(function (x) { x.disabled = true; if (x.hasAttribute('data-ok')) x.classList.add('is-key'); });
        b.classList.add(ok ? 'is-right' : 'is-wrong');
        var why = one('.ip-why', q);
        if (why) why.hidden = false;
        paint();
        if (answered === qs.length) mark(root, right, qs.length, true);
        return;
      }
      if (up(ev.target, '[data-ip-reset]')) {
        right = answered = 0;
        qs.forEach(function (q) {
          q.classList.remove('is-set');
          all('.ip-opt', q).forEach(function (x) { x.disabled = false; x.className = 'ip-opt'; });
          var why = one('.ip-why', q);
          if (why) why.hidden = true;
        });
        mix(); paint();
      }
    });
    mix(); paint();
  };

  // ---------------------------------------------------------------- cards to turn: the ones you know are kept
  ENGINES.cards = function (root) {
    var src = all('.ip-src li', root).map(function (li) { return {f: one('[data-f]', li).innerHTML, b: one('[data-b]', li).innerHTML}; });
    var k = 'cards:' + root.getAttribute('data-ip-key'), known = load(k, []).filter(function (i) { return i >= 0 && i < src.length; });
    var card = one('[data-ip-flip]', root), face = one('[data-face]', root), side = one('[data-side]', root), count = one('[data-ip-count]', root);
    var got = one('[data-got]', root), again = one('[data-again]', root), queue = [], back = false;
    function fill() { queue = shuffle(src.map(function (_c, i) { return i; }).filter(function (i) { return known.indexOf(i) < 0; })); }
    function show() {
      back = false;
      card.classList.remove('is-back');
      card.classList.toggle('is-end', !queue.length);
      got.disabled = again.disabled = true;
      count.textContent = known.length + ' of ' + src.length + ' known';
      if (!queue.length) {
        side.textContent = 'Deck done';
        face.textContent = 'You know all ' + src.length + '. Restart to go through them again.';
        return;
      }
      side.textContent = 'Question';
      face.innerHTML = src[queue[0]].f;
    }
    root.addEventListener('click', function (ev) {
      if (up(ev.target, '[data-ip-flip]')) {
        if (!queue.length) return;
        back = !back;
        card.classList.toggle('is-back', back);
        side.textContent = back ? 'Answer' : 'Question';
        face.innerHTML = back ? src[queue[0]].b : src[queue[0]].f;
        if (back) got.disabled = again.disabled = false;
        return;
      }
      if (up(ev.target, '[data-got]') && !got.disabled) {
        known.push(queue.shift()); save(k, known);
        mark(root, known.length, src.length, known.length === src.length);
        show();
        return;
      }
      if (up(ev.target, '[data-again]') && !again.disabled) { queue.push(queue.shift()); show(); return; }
      if (up(ev.target, '[data-ip-reset]')) { known = []; save(k, known); fill(); show(); }
    });
    fill(); show();
  };

  // ---------------------------------------------------------------- things to sort into boxes: tap one, then its box (or drag it)
  ENGINES.sort = function (root) {
    var pool = one('[data-pool]', root), bins = all('.ip-bin', root), score = one('[data-ip-score]', root), picked = null;
    function chips() { return all('.ip-chip', root); }
    function clean(c) { c.classList.remove('is-right', 'is-wrong'); }
    function pick(c) {
      if (picked) picked.setAttribute('aria-pressed', 'false');
      picked = c;
      if (c) c.setAttribute('aria-pressed', 'true');
      root.classList.toggle('has-pick', !!c);
    }
    function place(c, bin) { one('[data-drop]', bin).appendChild(c); clean(c); pick(null); }
    function home(c) { pool.appendChild(c); clean(c); }
    function left() { var n = all('.ip-chip', pool).length; score.textContent = n ? n + ' still to place' : 'All placed: check them'; }
    function check() {
      var cs = chips(), right = 0;
      cs.forEach(function (c) {
        var bin = up(c, '.ip-bin');
        clean(c);
        if (!bin) return;
        var ok = bin.getAttribute('data-bin') === c.getAttribute('data-bin');
        c.classList.add(ok ? 'is-right' : 'is-wrong');
        if (ok) right++;
      });
      score.textContent = right + ' of ' + cs.length + ' in the right box';
      mark(root, right, cs.length, right === cs.length);
    }
    function reset() { shuffle(chips()).forEach(home); pick(null); left(); }
    root.addEventListener('click', function (ev) {
      var c = up(ev.target, '.ip-chip'), bin = up(ev.target, '.ip-bin');
      if (c && picked && picked !== c && bin) { place(picked, bin); left(); return; }
      if (c) {
        if (c.parentNode === pool) pick(picked === c ? null : c); else { home(c); pick(c); }
        left();
        return;
      }
      if (bin && picked) { place(picked, bin); left(); return; }
      if (up(ev.target, '[data-ip-check]')) check();
      if (up(ev.target, '[data-ip-reset]')) reset();
    });
    root.addEventListener('dragstart', function (ev) {
      var c = up(ev.target, '.ip-chip');
      if (!c) return;
      pick(c);
      try { ev.dataTransfer.setData('text/plain', c.textContent); ev.dataTransfer.effectAllowed = 'move'; } catch (err) { /* the tap still works */ }
    });
    bins.concat([pool]).forEach(function (zone) {
      zone.addEventListener('dragover', function (ev) { if (picked) ev.preventDefault(); });
      zone.addEventListener('drop', function (ev) {
        if (!picked) return;
        ev.preventDefault();
        if (zone === pool) { home(picked); pick(null); } else place(picked, zone);
        left();
      });
    });
    reset();
  };

  // ---------------------------------------------------------------- a list to put in order: the arrows, or drag a line
  ENGINES.order = function (root) {
    var list = one('.ip-order', root), score = one('[data-ip-score]', root), dragged = null;
    function items() { return all('li', list); }
    function clean() { items().forEach(function (li) { li.classList.remove('is-right', 'is-wrong'); }); score.textContent = ''; }
    function reset() {
      var its = items(), tries = 0;
      do { shuffle(its); tries++; } while (its.length > 1 && tries < 20 && its.every(function (li, i) { return +li.getAttribute('data-pos') === i; }));
      its.forEach(function (li) { list.appendChild(li); });
      clean();
    }
    root.addEventListener('click', function (ev) {
      var b = up(ev.target, '[data-up],[data-down]'), li = up(b, 'li');
      if (li) {
        if (b.hasAttribute('data-up') && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
        else if (b.hasAttribute('data-down') && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
        clean();
        b.focus();
        return;
      }
      if (up(ev.target, '[data-ip-check]')) {
        var its = items(), right = 0;
        its.forEach(function (x, i) { var ok = +x.getAttribute('data-pos') === i; x.classList.toggle('is-right', ok); x.classList.toggle('is-wrong', !ok); if (ok) right++; });
        score.textContent = right === its.length ? 'In order' : right + ' of ' + its.length + ' in the right place';
        mark(root, right, its.length, right === its.length);
      }
      if (up(ev.target, '[data-ip-reset]')) reset();
    });
    list.addEventListener('dragstart', function (ev) {
      dragged = up(ev.target, 'li');
      if (!dragged) return;
      dragged.classList.add('is-drag');
      try { ev.dataTransfer.setData('text/plain', 'line'); ev.dataTransfer.effectAllowed = 'move'; } catch (err) { /* the arrows still work */ }
    });
    list.addEventListener('dragover', function (ev) {
      var over = up(ev.target, 'li');
      if (!dragged || !over || over === dragged) return;
      ev.preventDefault();
      var box = over.getBoundingClientRect();
      list.insertBefore(dragged, ev.clientY < box.top + box.height / 2 ? over : over.nextSibling);
    });
    list.addEventListener('dragend', function () { if (dragged) dragged.classList.remove('is-drag'); dragged = null; clean(); });
    reset();
  };

  // ---------------------------------------------------------------- words to pick out of a line
  ENGINES.spot = function (root) {
    var score = one('[data-ip-score]', root), why = one('.ip-why', root);
    function toks() { return all('.ip-tok', root); }
    root.addEventListener('click', function (ev) {
      var t = up(ev.target, '.ip-tok');
      if (t) {
        if (!root.classList.contains('is-set')) t.setAttribute('aria-pressed', t.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
        return;
      }
      if (up(ev.target, '[data-ip-check]') && !root.classList.contains('is-set')) {
        var hits = 0, need = 0, wrong = 0;
        toks().forEach(function (x) {
          var on = x.getAttribute('aria-pressed') === 'true', hit = x.hasAttribute('data-hit');
          if (hit) need++;
          if (on && hit) { hits++; x.classList.add('is-right'); } else if (on) { wrong++; x.classList.add('is-wrong'); } else if (hit) x.classList.add('is-missed');
        });
        root.classList.add('is-set');
        if (why) why.hidden = false;
        score.textContent = hits + ' of ' + need + ' found' + (wrong ? ', ' + wrong + ' picked that should stay' : '');
        mark(root, Math.max(0, hits - wrong), need, hits === need && !wrong);
      }
      if (up(ev.target, '[data-ip-reset]')) {
        root.classList.remove('is-set');
        toks().forEach(function (x) { x.setAttribute('aria-pressed', 'false'); x.classList.remove('is-right', 'is-wrong', 'is-missed'); });
        if (why) why.hidden = true;
        score.textContent = '';
      }
    });
  };

  // ---------------------------------------------------------------- a clock in stages
  ENGINES.timer = function (root) {
    var list = root.getAttribute('data-stages').split('|').map(function (s) { var p = s.split(':'); return {name: p[0], secs: +p[1]}; });
    var face = one('[data-clock]', root), label = one('[data-stage]', root), track = one('[data-track]', root), go = one('[data-start]', root);
    list.forEach(function (s) {
      var seg = make('span');
      seg.style.flexGrow = s.secs;
      seg.appendChild(make('i'));
      seg.appendChild(make('em', '', s.name + ' ' + clock(s.secs)));
      track.appendChild(seg);
    });
    var segs = all('span', track);
    var st = new Stages(list, function (f) {
      var acc = 0;
      segs.forEach(function (seg, i) {
        seg.firstChild.style.width = (Math.max(0, Math.min(1, (f.t - acc) / list[i].secs)) * 100).toFixed(1) + '%';
        seg.classList.toggle('is-on', !f.end && i === f.idx && f.t > 0);
        acc += list[i].secs;
      });
      face.textContent = f.end ? 'Time' : clock(Math.ceil(f.left));
      label.textContent = f.end ? 'Finished' : list[f.idx].name + (list.length > 1 ? ' \u00b7 ' + clock(Math.ceil(f.total - f.t)) + ' left in all' : '');
      root.classList.toggle('is-up', f.end);
    }, function (idx) { if (idx > 0) beep(880); }, function () { beep(660); go.textContent = 'Start again'; mark(root, 1, 1, true); });
    root.addEventListener('click', function (ev) {
      if (up(ev.target, '[data-start]')) {
        if (st.running()) { st.pause(); go.textContent = 'Resume'; } else { wake(); st.start(); go.textContent = 'Pause'; }
      }
      if (up(ev.target, '[data-reset]')) { st.reset(); go.textContent = 'Start'; }
    });
  };

  // ---------------------------------------------------------------- sentences read aloud, to type
  ENGINES.dictation = function (root) {
    var items = all('.ip-dict', root), score = one('[data-ip-score]', root), rate = +root.getAttribute('data-rate') || 0.92;
    function norm(s) { return String(s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
    var heard = items.some(function (li) { return li.hasAttribute('data-say'); });
    function tally() {
      var done = items.filter(function (li) { return li.classList.contains('is-right') || li.classList.contains('is-wrong'); }).length;
      var right = items.filter(function (li) { return li.classList.contains('is-right'); }).length;
      score.textContent = done ? right + ' of ' + items.length + ' right' + (done < items.length ? ' so far' : '') : items.length + (heard ? ' to hear' : ' to do');
      if (done === items.length) mark(root, right, items.length, true);
    }
    function check(li) {
      var v = norm(one('input', li).value);
      if (!v) return;
      var ok = li.getAttribute('data-ok').split('|').some(function (a) { return norm(a) === v; });
      li.classList.toggle('is-right', ok);
      li.classList.toggle('is-wrong', !ok);
      one('.ip-why', li).hidden = false;
      tally();
    }
    if (!canSay && heard) {
      root.classList.add('no-voice');
      items.forEach(function (li) { li.insertBefore(make('p', 'ip-saytext', li.getAttribute('data-say')), one('.ip-why', li)); one('[data-listen]', li).hidden = true; });
    }
    root.addEventListener('click', function (ev) {
      var li = up(ev.target, '.ip-dict');
      if (li && up(ev.target, '[data-listen]')) { say(li.getAttribute('data-say'), rate); one('input', li).focus(); return; }
      if (li && up(ev.target, '[data-check]')) { check(li); return; }
      if (up(ev.target, '[data-ip-reset]')) {
        items.forEach(function (x) { x.classList.remove('is-right', 'is-wrong'); one('input', x).value = ''; one('.ip-why', x).hidden = true; });
        tally();
      }
    });
    root.addEventListener('keydown', function (ev) {
      var li = up(ev.target, '.ip-dict');
      if (ev.key === 'Enter' && li && ev.target.tagName === 'INPUT') { ev.preventDefault(); check(li); }
    });
    tally();
  };
  ENGINES.typed = ENGINES.dictation;  // a sentence to rewrite or a gap to fill: the same check, and nothing is read aloud

  // ---------------------------------------------------------------- a bank of sentences read aloud: a few at a time, and those got right do not come back
  function bookmark() {  // the sign on the button that saves a line for later
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 10 13');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', 'M1 1h8v11L5 9l-4 3z');
    svg.appendChild(path);
    return svg;
  }
  function copyText(text, done) {  // done(true) once it is on the clipboard, done(false) if the browser refuses
    function old() {
      var ta = make('textarea'), ok = false;
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      document.body.removeChild(ta);
      done(ok);
    }
    try { navigator.clipboard.writeText(text).then(function () { done(true); }, old); } catch (err) { old(); }
  }
  ENGINES.drill = function (root) {
    var bank = JSON.parse(one('script[data-bank]', root).textContent), list = one('[data-list]', root), kind = one('select[data-kind]', root);
    var speed = one('select[data-rate]', root), score = one('[data-ip-score]', root);
    var key = 'drill:' + root.getAttribute('data-ip-key'), batch = +root.getAttribute('data-batch') || 8, need = +root.getAttribute('data-need') || 40;
    var only = one('input[data-bm-only]', root), keptList = one('[data-bm-list]', root), told = one('[data-bm-told]', root);
    var known = {}, bySaid = {};
    bank.forEach(function (x) { known[x.i] = 1; bySaid[x.s] = x; });
    var right = load(key, []).filter(function (i) { return known[i]; });
    function norm(s) {  // capitals, spaces, commas and signs do not count; a full stop between two figures does, and a colon is read as one
      return String(s).toLowerCase().replace(/:/g, '.').replace(/(\d)\.(?=\d)/g, '$1\u0001').replace(/[^a-z0-9\u0001]/g, '').replace(/\u0001/g, '.');
    }
    function ofKind(x) { return !kind || !kind.value || x.k === kind.value; }
    function mine() { return bank.filter(ofKind); }
    // what is saved for later. A line is known by the sentence that is read, and is kept with its words: if the bank is
    // made again and the sentence is no longer in it, the line is still here as it was saved
    var keptKey = 'saved:' + root.getAttribute('data-ip-key');
    var kept = load(keptKey, []).filter(function (s) { return s && typeof s.s === 'string' && s.a && s.a.length; });
    function plainOf(html) { var d = make('div'); d.innerHTML = html; return d.textContent; }
    function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    function lineOf(s) { return bySaid[s.s] || {i: '', k: s.k, w: s.w, s: s.s, a: s.a, t: esc(s.p || s.a[0])}; }
    function keptAt(x) { for (var n = 0; n < kept.length; n++) { if (kept[n].s === x.s) return n; } return -1; }
    function keptLines() { return kept.map(lineOf).filter(ofKind); }
    function paintSave(b, on) {
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', on ? 'Saved for later: press to take it out' : 'Save for later');
      b.title = on ? 'Saved for later: press to take it out' : 'Save for later';
      b.lastChild.textContent = on ? 'Saved' : 'Save';
    }
    function paintKept() {
      all('[data-bm-n]', root).forEach(function (n) { n.textContent = kept.length; });
      one('[data-bm-none]', root).hidden = !!kept.length;
      one('[data-bm-copy]', root).disabled = !kept.length;
      keptList.textContent = '';
      kept.slice().reverse().forEach(function (s) {  // the last one saved comes first
        var x = lineOf(s), li = make('li', 'ip-bmi'), hear = make('button', 'btn', 'Listen'), txt = make('span', 'ip-bmt'), words = make('span'), out = make('button', 'linkbtn', 'Remove');
        hear.type = out.type = 'button';
        hear.setAttribute('data-bm-say', '');
        out.setAttribute('data-bm-out', '');
        if (kind) txt.appendChild(make('small', '', x.w));
        words.innerHTML = x.t;
        txt.appendChild(words);
        li._x = x;
        if (canSay) li.appendChild(hear);
        li.appendChild(txt);
        li.appendChild(out);
        keptList.appendChild(li);
      });
    }
    function flip(x) {  // save a line, or take it out of what is saved
      var n = keptAt(x);
      if (n >= 0) kept.splice(n, 1); else kept.push({k: x.k, w: x.w, s: x.s, a: x.a, p: plainOf(x.t)});
      save(keptKey, kept);
      all('.ip-dict', list).forEach(function (li) { if (li._x.s === x.s) paintSave(one('[data-bm]', li), n < 0); });
      paintKept();
      tell();
    }
    function tell() {
      if (only && only.checked) {
        score.textContent = keptLines().length + ' saved' + (kind && kind.value ? ' of this kind' : '') + ' \u00b7 ' + right.length + ' of ' + bank.length + ' right in all';
        return;
      }
      var set = mine(), got = set.filter(function (x) { return right.indexOf(x.i) >= 0; }).length;
      score.textContent = got + ' of ' + set.length + ' right' + (kind && kind.value ? ' in this kind \u00b7 ' + right.length + ' of ' + bank.length + ' in all' : '');
    }
    function deal() {
      var saved = !!(only && only.checked);  // only what is saved: those come back whether or not they were got right
      var pool = shuffle(saved ? keptLines() : mine().filter(function (x) { return right.indexOf(x.i) < 0; })).slice(0, batch);
      list.textContent = '';
      if (!pool.length) {
        list.appendChild(make('li', 'ip-dnone', saved ? (kept.length ? 'Nothing you saved is of this kind.' : 'Nothing is saved yet. Press Save beside a line to keep it for later.')
          : 'You have every one of these right. ' + (kind ? 'Pick another kind, or forget them and go again.' : 'Forget them and go again.')));
      }
      pool.forEach(function (x) {
        var li = make('li', 'ip-dict'), hear = make('button', 'btn', 'Listen'), inp = make('input'), chk = make('button', 'btn', 'Check'), why = make('p', 'ip-why');
        var keep = make('button', 'btn ip-bmk');
        hear.type = chk.type = keep.type = 'button';
        hear.setAttribute('data-listen', '');
        chk.setAttribute('data-check', '');
        keep.setAttribute('data-bm', '');
        keep.appendChild(bookmark());
        keep.appendChild(make('span', '', 'Save'));
        paintSave(keep, keptAt(x) >= 0);
        inp.type = 'text';
        inp.setAttribute('autocomplete', 'off');
        inp.setAttribute('autocapitalize', 'off');
        inp.setAttribute('spellcheck', 'false');
        inp.setAttribute('aria-label', x.w);
        why.innerHTML = x.t;
        why.hidden = true;
        li._x = x;
        li.appendChild(make('span', 'ip-dl', x.w));
        li.appendChild(hear);
        li.appendChild(inp);
        li.appendChild(chk);
        li.appendChild(keep);
        if (!canSay) { li.appendChild(make('p', 'ip-saytext', x.s)); hear.hidden = true; }
        li.appendChild(why);
        list.appendChild(li);
      });
      tell();
    }
    function check(li) {
      var v = norm(one('input', li).value), x = li._x;
      if (!v) return;
      var ok = x.a.some(function (a) { return norm(a) === v; });
      li.classList.toggle('is-right', ok);
      li.classList.toggle('is-wrong', !ok);
      one('.ip-why', li).hidden = false;
      if (ok && x.i && right.indexOf(x.i) < 0) { right.push(x.i); save(key, right); }
      tell();
      mark(root, right.length, bank.length, right.length >= need);
    }
    if (!canSay) root.classList.add('no-voice');
    root.addEventListener('click', function (ev) {
      var li = up(ev.target, '.ip-dict'), row = up(ev.target, '.ip-bmi');
      if (li && up(ev.target, '[data-listen]')) { say(li._x.s, speed ? +speed.value : 0.92); one('input', li).focus(); return; }
      if (li && up(ev.target, '[data-check]')) { check(li); return; }
      if (li && up(ev.target, '[data-bm]')) { flip(li._x); return; }
      if (row && up(ev.target, '[data-bm-say]')) { say(row._x.s, speed ? +speed.value : 0.92); return; }
      if (row && up(ev.target, '[data-bm-out]')) { flip(row._x); return; }
      if (up(ev.target, '[data-bm-copy]')) {
        copyText(kept.slice().reverse().map(function (s) { var x = lineOf(s); return (kind ? x.w + ': ' : '') + plainOf(x.t); }).join('\n'), function (ok) {
          told.textContent = ok ? 'Copied: paste it where you keep your notes.' : 'This browser did not let the list be copied.';
        });
        return;
      }
      if (up(ev.target, '[data-next]')) { deal(); return; }
      if (up(ev.target, '[data-ip-reset]')) {
        if (right.length && !window.confirm('Forget the ' + right.length + ' you have got right here, and start again? What you saved for later stays.')) return;
        right = [];
        save(key, right);
        deal();
      }
    });
    root.addEventListener('keydown', function (ev) {
      var li = up(ev.target, '.ip-dict');
      if (ev.key !== 'Enter' || !li || ev.target.tagName !== 'INPUT') return;
      ev.preventDefault();
      check(li);
      if (!li.classList.contains('is-right')) return;
      var open = all('.ip-dict', list).filter(function (x) { return !x.classList.contains('is-right') && !x.classList.contains('is-wrong'); });
      var go = open.filter(function (x) { return x.compareDocumentPosition(li) & 2; })[0] || open[0];  // 2: li comes before x
      if (go) { one('input', go).focus(); say(go._x.s, speed ? +speed.value : 0.92); }  // right, so on to the next: it is read at once
    });
    if (kind) kind.addEventListener('change', deal);
    if (only) only.addEventListener('change', deal);
    paintKept();
    deal();
  };

  // ---------------------------------------------------------------- a talk read aloud line by line, and a map, a plan or a diagram to label
  var talking = 0, ownVoices = false;
  function voice() {  // a British voice if the browser has one; only the voices of this device once one from the network has failed
    var voices = window.speechSynthesis.getVoices().filter(function (v) { return !ownVoices || v.localService; });
    return voices.filter(function (v) { return /^en[-_]GB/i.test(v.lang); })[0] || voices.filter(function (v) { return /^en/i.test(v.lang); })[0] || null;
  }
  function pieces(text) {  // a line in lengths a voice says in one go: its sentences, and a long sentence cut at the comma nearest its middle
    var found = text.match(/[^.!?]+[.!?]+["'\u201d\u2019)]*\s*/g) || [], out = [];
    if (found.join('').length !== text.length) return [text];
    found.forEach(function (s) {
      s = s.trim();
      var cuts = [], at = -1;
      while (s.length > 130 && (at = s.indexOf(', ', at + 1)) > 0) cuts.push(at);
      if (!cuts.length) { if (s) out.push(s); return; }
      var mid = cuts.reduce(function (a, b) { return Math.abs(b - s.length / 2) < Math.abs(a - s.length / 2) ? b : a; });
      out.push(s.slice(0, mid + 1));
      out.push(s.slice(mid + 2));
    });
    return out;
  }
  function sayAll(lines, rate, each, done) {  // each(i) as line i starts; done(true) at the end, done(false) if it is stopped
    var me = ++talking, i = 0, watch = 0;
    function speak(text, again) {
      var fired = false, pick = voice(), t0 = Date.now();
      function on(ev) {
        if (fired) return;
        fired = true;
        clearTimeout(watch);
        if (me !== talking) return;
        if (ev && ev.type === 'error' && !again && pick && !pick.localService && Date.now() - t0 < 1500) {
          ownVoices = true;  // a voice from the network that fails at once: the line again, in a voice of this device
          speak(text, true);
          return;
        }
        setTimeout(next, 280);
      }
      try {
        var u = new SpeechSynthesisUtterance(text);
        u.lang = pick ? pick.lang : 'en-GB';
        if (pick) u.voice = pick;
        u.rate = rate || 1;
        u.onend = on;
        u.onerror = on;
        window.speechSynthesis.speak(u);
        watch = setTimeout(on, text.length * 110 / (rate || 1) + 3500);  // for a browser that never says a line is over
      } catch (err) { talking++; done(false); }
    }
    function next() {
      clearTimeout(watch);
      if (me !== talking) return;
      if (i >= lines.length) { talking++; done(true); return; }
      each(i);
      speak(lines[i++], false);
    }
    try { window.speechSynthesis.cancel(); } catch (err) { /* nothing was being said */ }
    setTimeout(next, 60);
    return function () {
      if (me !== talking) return;
      talking++;
      clearTimeout(watch);
      try { window.speechSynthesis.cancel(); } catch (err) { /* nothing was being said */ }
      done(false);
    };
  }
  ENGINES.map = function (root) {
    var lines = JSON.parse(one('script[data-says]', root).textContent), svg = one('svg.m-map', root), qs = all('.ip-mq', root);
    var score = one('[data-ip-score]', root), speed = one('select[data-rate]', root), follow = one('input[data-follow]', root);
    var play = one('[data-play]', root), walk = one('[data-walk]', root), after = one('[data-after]', root), rows = all('.ip-script li', root);
    var stop = null, checked = false, noun = root.getAttribute('data-noun') || 'places';
    function rate() { return speed ? +speed.value : 0.95; }
    function light(keys, letters) {  // before the answers are checked a letter is never lit: only the roads and the places that are named
      all('.is-lit', svg).forEach(function (g) { g.classList.remove('is-lit'); });
      (keys || []).forEach(function (k) {
        if (!letters && /^[A-Z]$/.test(k)) return;
        var g = one('[data-k="' + k + '"]', svg);
        if (g) g.classList.add('is-lit');
      });
    }
    function now(i) { rows.forEach(function (li, j) { li.classList.toggle('is-now', j === i); }); }
    function halt() { if (stop) stop(); }
    function run(full) {  // full: the walk after the answers, with the letters lit and the line that is read marked
      var btn = full ? walk : play, same = !!stop && btn.hasAttribute('data-on'), parts = [], owner = [];
      halt();
      if (same) return;  // the button of what is playing: it only stops it
      lines.forEach(function (l, i) { pieces(l.s).forEach(function (p) { parts.push(p); owner.push(i); }); });
      btn.setAttribute('data-on', '');
      btn.textContent = 'Stop';
      stop = sayAll(parts, rate(), function (j) {
        if (full || (follow && follow.checked)) light(lines[owner[j]].k, full);
        if (full) now(owner[j]);
      }, function () {
        stop = null;
        btn.removeAttribute('data-on');
        btn.textContent = full ? 'Walk me through it again' : 'Play it again';
        light([]);
        now(-1);
      });
    }
    function check() {
      var open = qs.filter(function (q) { return !one('select', q).value; });
      if (open.length) {
        score.textContent = 'Choose a letter for each of the ' + qs.length + ' ' + noun + ' first. In the test, never leave a blank.';
        one('select', open[0]).focus();
        return;
      }
      halt();
      var right = 0;
      qs.forEach(function (q) {
        var sel = one('select', q), ok = sel.value === q.getAttribute('data-ok');
        q.classList.toggle('is-right', ok);
        q.classList.toggle('is-wrong', !ok);
        one('.ip-why', q).hidden = false;
        sel.disabled = true;
        if (ok) right++;
      });
      checked = true;
      root.classList.add('is-checked');
      all('.m-cand', svg).forEach(function (g) {
        g.classList.toggle('is-key', qs.some(function (q) { return q.getAttribute('data-ok') === g.getAttribute('data-k'); }));
      });
      after.hidden = false;
      score.textContent = right + ' of ' + qs.length + ' right';
      mark(root, right, qs.length, true);
    }
    function reset() {
      halt();
      checked = false;
      root.classList.remove('is-checked');
      qs.forEach(function (q) {
        var sel = one('select', q);
        q.classList.remove('is-right', 'is-wrong');
        one('.ip-why', q).hidden = true;
        sel.disabled = false;
        sel.value = '';
      });
      all('.is-key', svg).forEach(function (g) { g.classList.remove('is-key'); });
      after.hidden = canSay;
      play.textContent = 'Play the recording';
      walk.textContent = 'Walk me through it';
      score.textContent = qs.length + ' ' + noun + ' to find';
    }
    root.addEventListener('click', function (ev) {
      if (up(ev.target, '[data-play]')) { run(false); return; }
      if (up(ev.target, '[data-walk]')) { run(true); return; }
      if (up(ev.target, '[data-ip-check]')) { check(); return; }
      if (up(ev.target, '[data-ip-reset]')) { reset(); return; }
      var li = up(ev.target, '.ip-script li');
      if (li && (checked || !canSay)) {  // one line on its own: its places light up, and it is read
        var i = rows.indexOf(li);
        halt();
        light(lines[i].k, checked);
        now(i);
        if (canSay) stop = sayAll(pieces(lines[i].s), rate(), function () {}, function () { stop = null; });
      }
    });
    if (!canSay) { root.classList.add('no-voice'); play.hidden = true; walk.hidden = true; }
    reset();
  };

  // ---------------------------------------------------------------- the stressed part of a word
  ENGINES.stress = function (root) {
    var words = all('.ip-word', root), score = one('[data-ip-score]', root);
    function tally() {
      var done = words.filter(function (w) { return w.classList.contains('is-set'); }).length;
      var right = words.filter(function (w) { return w.classList.contains('is-right'); }).length;
      score.textContent = done ? right + ' of ' + words.length + ' right' + (done < words.length ? ' so far' : '') : words.length + ' words';
      if (done === words.length) mark(root, right, words.length, true);
    }
    root.addEventListener('click', function (ev) {
      var w = up(ev.target, '.ip-word');
      if (w && up(ev.target, '[data-listen]')) { say(w.getAttribute('data-say'), 0.85); return; }
      var s = up(ev.target, '.ip-syl');
      if (w && s && !w.classList.contains('is-set')) {
        var syls = all('.ip-syl', w), key = +w.getAttribute('data-ok'), ok = syls.indexOf(s) === key;
        w.classList.add('is-set', ok ? 'is-right' : 'is-wrong');
        syls[key].classList.add('is-key');
        if (!ok) s.classList.add('is-miss');
        tally();
        return;
      }
      if (up(ev.target, '[data-ip-reset]')) {
        words.forEach(function (x) { x.classList.remove('is-set', 'is-right', 'is-wrong'); all('.ip-syl', x).forEach(function (y) { y.classList.remove('is-key', 'is-miss'); }); });
        tally();
      }
    });
    if (!canSay) all('[data-listen]', root).forEach(function (b) { b.hidden = true; });
    tally();
  };

  // ---------------------------------------------------------------- a cue card: a minute to prepare, two to speak, a recording, how it went
  ENGINES.cue = function (root) {
    var cards = JSON.parse(one('script[data-cards]', root).textContent), box = one('[data-card]', root), cur = -1;
    var face = one('[data-clock]', root), label = one('[data-stage]', root), go = one('[data-start]', root), recBox = one('[data-rec]', root);
    var player = one('audio', root), msg = one('[data-msg]', root), logEl = one('[data-log]', root);
    var ansBtn = one('[data-answer-toggle]', root), ansBox = one('[data-answers]', root);
    var canRec = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    var rec = null, stream = null, chunks = [], list = [{name: 'Prepare', secs: +root.getAttribute('data-prep') || 60}, {name: 'Speak', secs: +root.getAttribute('data-talk') || 120}];
    if (!canRec) up(recBox, 'label').hidden = true;
    function answer(on) {  // the answer made for this card before, under the card: shown, and hidden again
      if (!ansBtn || !ansBox) return;
      ansBox.hidden = !on;
      all('[data-answer]', ansBox).forEach(function (a) { a.hidden = !on || +a.getAttribute('data-answer') !== cur; });
      ansBtn.textContent = on ? 'Hide my answer' : 'Show my answer';
      ansBtn.setAttribute('aria-expanded', on ? 'true' : 'false');
    }
    function draw() {
      var i;
      do { i = Math.floor(Math.random() * cards.length); } while (cards.length > 1 && i === cur);
      cur = i;
      var c = cards[i];
      box.textContent = '';
      box.appendChild(make('p', 'lbl', 'Cue card'));
      box.appendChild(make('p', 'ip-cueh', c.h));
      box.appendChild(make('p', 'ip-cues', 'You should say:'));
      var ul = make('ul');
      c.p.forEach(function (x) { ul.appendChild(make('li', '', x)); });
      box.appendChild(ul);
      if (c.e) box.appendChild(make('p', 'ip-cuee', c.e));
      var a = make('a', '', 'Your own talk for this card');
      a.href = c.u;
      box.appendChild(a);
      answer(false);
    }
    function stopRec() {
      if (rec && rec.state === 'recording') rec.stop();
      else if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    }
    var st = new Stages(list, function (f) {
      face.textContent = f.end ? 'Time' : clock(Math.ceil(f.left));
      label.textContent = f.end ? 'Two minutes: being stopped here is normal' : f.t > 0 || st && st.running() ? list[f.idx].name : 'One minute to prepare, then two to speak';
      root.classList.toggle('is-up', f.end);
      root.classList.toggle('is-talk', !f.end && f.idx === 1);
    }, function (idx) {
      if (idx !== 1) return;
      beep(880);
      if (rec && rec.state === 'inactive') { chunks = []; try { rec.start(); } catch (err) { /* the clock still runs */ } }
    }, function () { beep(660); stopRec(); go.textContent = 'Start'; });
    function begin() { st.reset(); st.start(); go.textContent = 'Stop'; }
    root.addEventListener('click', function (ev) {
      if (up(ev.target, '[data-answer-toggle]')) { answer(ansBox.hidden); return; }
      if (up(ev.target, '[data-new]')) { st.reset(); stopRec(); go.textContent = 'Start'; draw(); return; }
      if (up(ev.target, '[data-start]')) {
        if (st.running()) { st.reset(); stopRec(); go.textContent = 'Start'; return; }
        msg.textContent = '';
        wake();
        if (canRec && recBox.checked) {
          navigator.mediaDevices.getUserMedia({audio: true}).then(function (s) {
            stream = s;
            rec = new MediaRecorder(s);
            rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
            rec.onstop = function () {
              if (chunks.length) { player.src = URL.createObjectURL(new Blob(chunks, {type: rec.mimeType || 'audio/webm'})); player.hidden = false; }
              if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
              rec = null;
            };
            begin();
          }).catch(function () { rec = null; msg.textContent = 'The microphone was not allowed, so the clock runs without a recording.'; begin(); });
        } else { rec = null; begin(); }
        return;
      }
      if (up(ev.target, '[data-keep]')) {
        var log = load('cue-log', []), row = {t: Date.now(), c: cards[cur] ? cards[cur].t : ''};
        all('select[data-crit]', root).forEach(function (s) { row[s.getAttribute('data-crit')] = +s.value; });
        log.unshift(row);
        log = log.slice(0, 30);
        save('cue-log', log);
        paintLog();
        mark(root, log.length, log.length, true);
      }
    });
    function paintLog() {
      var log = load('cue-log', []);
      logEl.textContent = '';
      log.slice(0, 5).forEach(function (r) {
        var d = new Date(r.t), keys = ['f', 'v', 'g', 'p'], sum = 0;
        function b1(k) { return (r[k] || 0).toFixed(1); }
        keys.forEach(function (k) { sum += r[k] || 0; });
        logEl.appendChild(make('li', '', d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ', ' + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes()
          + (r.c ? ' \u00b7 ' + r.c : '') + ' \u00b7 fluency ' + b1('f') + ', vocabulary ' + b1('v') + ', grammar ' + b1('g') + ', pronunciation ' + b1('p') + ' \u00b7 about ' + band(sum / 4).toFixed(1)));
      });
    }
    draw(); paintLog();
  };

  // ---------------------------------------------------------------- how long an answer runs; the question can be asked aloud first
  ENGINES.pace = function (root) {
    var qs = JSON.parse(one('script[data-qs]', root).textContent), parts = all('button[data-part]', root), q = one('[data-q]', root), own = one('[data-own]', root);
    var face = one('[data-clock]', root), verdict = one('[data-verdict]', root), go = one('[data-start]', root), score = one('[data-ip-score]', root);
    var voice = one('[data-voice]', root), voiceBox = one('[data-voice-box]', root);
    var need = +root.getAttribute('data-need') || 5, part = '1', cur = null, t0 = 0, tick = null, tries = 0, turn = 0, asking = false;
    function aloud() { return !!(canSay && voice && voice.checked); }
    function hush() {  // a question that is being asked is cut off, and its clock does not start
      turn++;
      if (!asking) return;
      asking = false;
      try { window.speechSynthesis.cancel(); } catch (err) { /* nothing was being said */ }
      go.textContent = 'Start speaking';
      verdict.textContent = '';
    }
    function draw() {
      var pool = qs.filter(function (x) { return String(x.p) === part && x !== cur; });
      if (!pool.length) return;
      cur = pool[Math.floor(Math.random() * pool.length)];
      q.textContent = cur.q;
      own.href = cur.u;
      face.textContent = '0:00';
      verdict.textContent = '';
    }
    function range() { var b = parts.filter(function (x) { return x.getAttribute('data-part') === part; })[0]; return [+b.getAttribute('data-lo'), +b.getAttribute('data-hi')]; }
    function run() {
      asking = false;
      t0 = Date.now();
      verdict.textContent = '';
      go.textContent = 'Stop';
      tick = setInterval(function () { face.textContent = clock((Date.now() - t0) / 1000); }, 250);
    }
    function ask() {  // the question in a voice, as an examiner asks it; the clock starts when it ends
      var mine = ++turn;
      asking = true;
      go.textContent = 'Stop';
      face.textContent = '0:00';
      verdict.textContent = 'Listen. The clock starts when the question ends.';
      if (!say(cur.q, 0.95, function () { if (mine === turn && asking) run(); })) run();
    }
    function stop() {
      clearInterval(tick); tick = null;
      go.textContent = 'Start speaking';
      var secs = Math.round((Date.now() - t0) / 1000), r = range();
      face.textContent = clock(secs);
      verdict.textContent = secs < r[0] ? secs + ' s: short. Add a reason or a detail of your own.' : secs > r[1] ? secs + ' s: long for this part. Stop once the point is made.'
        : secs + ' s: inside ' + r[0] + '\u2013' + r[1] + ' s.';
      tries++;
      score.textContent = tries + ' timed' + (tries < need ? ' \u00b7 ' + (need - tries) + ' more to finish' : '');
      mark(root, Math.min(tries, need), need, tries >= need);
    }
    root.addEventListener('click', function (ev) {
      var p = up(ev.target, 'button[data-part]');
      if (p) {
        if (tick) return;
        hush();
        part = p.getAttribute('data-part');
        parts.forEach(function (x) { x.setAttribute('aria-pressed', x === p ? 'true' : 'false'); });
        draw();
        return;
      }
      if (up(ev.target, '[data-start]')) {
        if (tick) { stop(); return; }
        if (asking) { hush(); return; }
        if (aloud()) ask(); else run();
        return;
      }
      if (up(ev.target, '[data-skip]')) {
        if (tick && !aloud()) return;
        if (tick) { clearInterval(tick); tick = null; go.textContent = 'Start speaking'; }  // an answer left unfinished is not counted
        hush();
        draw();
        if (aloud()) ask();
      }
    });
    if (voice) {
      if (!canSay) { voice.checked = false; if (voiceBox) voiceBox.hidden = true; }
      else {
        voice.checked = load('pace-voice', true) !== false;
        voice.addEventListener('change', function () { save('pace-voice', voice.checked); if (!voice.checked) hush(); });
      }
    }
    score.textContent = 'Time ' + need + ' answers';
    draw();
  };

  // ---------------------------------------------------------------- the same answer at two or three levels
  ENGINES.ladder = function (root) {
    var tabs = all('.seg [data-v]', root), vers = all('.ip-ver', root), seen = {'0': 1};
    function show(v) {
      var every = v === 'all';
      tabs.forEach(function (t) { t.setAttribute('aria-pressed', t.getAttribute('data-v') === v ? 'true' : 'false'); });
      vers.forEach(function (x) {
        var on = every || x.getAttribute('data-ver') === v;
        x.hidden = !on;
        if (on) seen[x.getAttribute('data-ver')] = 1;
      });
      root.classList.toggle('is-all', every);
      if (Object.keys(seen).length >= vers.length) mark(root, 1, 1, true);
    }
    root.addEventListener('click', function (ev) { var t = up(ev.target, '.seg [data-v]'); if (t) show(t.getAttribute('data-v')); });
  };

  // ---------------------------------------------------------------- a weak sentence or a small task: your version, then a stronger one
  ENGINES.reveal = function (root) {
    var items = all('.ip-rv', root), score = one('[data-ip-score]', root);
    function tally() {
      var rated = items.filter(function (li) { return li.hasAttribute('data-rated'); }).length;
      var close = items.filter(function (li) { return li.getAttribute('data-rated') === '1'; }).length;
      score.textContent = rated ? close + ' of ' + items.length + ' close to the model' + (rated < items.length ? ' so far' : '') : items.length + ' to try';
      if (rated === items.length) mark(root, close, items.length, true);
    }
    root.addEventListener('click', function (ev) {
      var li = up(ev.target, '.ip-rv'), show = up(ev.target, '[data-show]'), mine = up(ev.target, '[data-mine]');
      if (li && show) { one('.ip-rva', li).hidden = false; show.hidden = true; return; }
      if (li && mine) {
        li.setAttribute('data-rated', mine.getAttribute('data-mine'));
        all('[data-mine]', li).forEach(function (b) { b.setAttribute('aria-pressed', b === mine ? 'true' : 'false'); });
        tally();
        return;
      }
      if (up(ev.target, '[data-ip-reset]')) {
        items.forEach(function (x) {
          x.removeAttribute('data-rated');
          one('.ip-rva', x).hidden = true;
          one('[data-show]', x).hidden = false;
          one('textarea', x).value = '';
          all('[data-mine]', x).forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
        });
        tally();
      }
    });
    tally();
  };

  // ---------------------------------------------------------------- words to pair with what they mean: tap one, then its partner
  ENGINES.match = function (root) {
    var grid = one('[data-mgrid]', root), lefts = all('.ip-m[data-side="l"]', grid), rights = all('.ip-m[data-side="r"]', grid);
    var score = one('[data-ip-score]', root), n = lefts.length, picked = null, done = 0, misses = 0;
    function row(b, r) { b.style.gridRow = String(r); b._row = r; }
    function count(k) { return k + (k === 1 ? ' miss' : ' misses'); }
    function paint() {
      score.textContent = done === n ? 'All ' + n + ' paired, with ' + (misses ? count(misses) : 'no miss')
        : done + ' of ' + n + ' paired' + (misses ? ' \u00b7 ' + count(misses) : '');
    }
    function pick(b) {
      if (picked) picked.setAttribute('aria-pressed', 'false');
      picked = b;
      if (b) b.setAttribute('aria-pressed', 'true');
    }
    function mix() {
      done = misses = 0;
      pick(null);
      lefts.forEach(function (b, i) { b.disabled = false; b.className = 'ip-m'; row(b, i + 1); });
      shuffle(rights.slice()).forEach(function (b, i) { b.disabled = false; b.className = 'ip-m'; row(b, i + 1); });
      paint();
    }
    root.addEventListener('click', function (ev) {
      var b = up(ev.target, '.ip-m');
      if (b && !b.disabled) {
        if (!picked || picked.getAttribute('data-side') === b.getAttribute('data-side')) { pick(picked === b ? null : b); return; }
        if (picked.getAttribute('data-m') === b.getAttribute('data-m')) {  // a pair: the right-hand one moves into the line of the left
          var l = b.getAttribute('data-side') === 'l' ? b : picked, r = l === b ? picked : b;
          var there = rights.filter(function (x) { return x._row === l._row; })[0];
          if (there && there !== r) row(there, r._row);
          row(r, l._row);
          [l, r].forEach(function (x) { x.classList.add('is-right'); x.disabled = true; x.setAttribute('aria-pressed', 'false'); });
          picked = null;
          done++;
          paint();
          if (done === n) mark(root, Math.max(0, n - misses), n, true);
        } else {
          misses++;
          b.classList.add('is-wrong');
          setTimeout(function () { b.classList.remove('is-wrong'); }, 700);
          paint();
        }
        return;
      }
      if (up(ev.target, '[data-ip-reset]')) mix();
    });
    mix();
  };

  // ---------------------------------------------------------------- marks out of 40 -> band, read from the table of the page
  ENGINES.raw = function (root) {
    var table = one(root.getAttribute('data-table'));
    if (!table) { root.hidden = true; return; }
    var cols = {L: 1, R: 2}, touched = false;
    var rows = all('tbody tr', table).map(function (tr) {
      var c = all('td', tr).map(function (td) { return td.textContent; });
      function rng(s) { var m = s.match(/(\d+)\D+(\d+)/); return m ? [+m[1], +m[2]] : null; }
      return {band: c[0].trim(), L: rng(c[cols.L]), R: rng(c[cols.R])};
    });
    function paint() {
      all('input[type=range]', root).forEach(function (inp) {
        var k = inp.getAttribute('data-skill'), n = +inp.value, out = one('[data-out="' + k + '"]', root), hit = -1;
        one('[data-n="' + k + '"]', root).textContent = n;
        rows.forEach(function (r, i) { if (r[k] && n >= r[k][0] && n <= r[k][1]) hit = i; });
        out.textContent = '';
        if (hit < 0) {
          var low = rows[rows.length - 1];
          out.appendChild(document.createTextNode('Under the table: ' + (low[k][0] - n) + ' more for Band ' + low.band + '.'));
          return;
        }
        out.appendChild(document.createTextNode('About Band '));
        out.appendChild(make('b', '', rows[hit].band));
        out.appendChild(document.createTextNode(hit > 0 ? ' \u00b7 ' + (rows[hit - 1][k][0] - n) + ' more for ' + rows[hit - 1].band : ' \u00b7 the top of the scale'));
      });
      if (touched) mark(root, 1, 1, true);
    }
    root.addEventListener('input', function () { touched = true; paint(); });
    paint();
  };

  // ---------------------------------------------------------------- the band descriptor tables: some bands only, one criterion at a time
  all('[data-bd]').forEach(function (wrap) {
    var head = one('.bd-head', wrap), table = one('table', wrap);
    if (!head || !table) return;
    var bar = make('div', 'ip-bdbar'), seg = make('div', 'seg'), clear = make('button', 'linkbtn', 'Show all');
    bar.appendChild(make('span', 'lbl', 'Compare bands'));
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Bands shown');
    ['9', '8', '7', '6', '5'].forEach(function (b) {
      var x = make('button', '', b);
      x.type = 'button';
      x.setAttribute('aria-pressed', 'false');
      x.setAttribute('data-band', b);
      seg.appendChild(x);
    });
    bar.appendChild(seg);
    clear.type = 'button';
    clear.hidden = true;
    bar.appendChild(clear);
    bar.appendChild(make('span', 'note', 'Pick two bands to read them side by side; tap the name of a criterion to read it on its own.'));
    head.parentNode.insertBefore(bar, head.nextSibling);
    var colBtns = [];
    function paint() {
      var on = all('button[aria-pressed="true"]', seg).map(function (x) { return x.getAttribute('data-band'); });
      all('tbody tr', table).forEach(function (tr) {
        var m = tr.className.match(/bd-b(\d)/);
        tr.classList.toggle('ip-hid', on.length > 0 && !(m && on.indexOf(m[1]) >= 0));
      });
      clear.hidden = !on.length && !table.hasAttribute('data-ip-col');
    }
    function focus(i) {
      if (i) table.setAttribute('data-ip-col', i); else table.removeAttribute('data-ip-col');
      all('thead th', table).forEach(function (th, j) { th.classList.toggle('ip-colon', i > 0 && j === i); });
      colBtns.forEach(function (b, j) { b.setAttribute('aria-pressed', i > 0 && j + 1 === i ? 'true' : 'false'); });
      all('tbody tr', table).forEach(function (tr) {
        var tds = all('td', tr);
        if (tds.length < 4) return;
        tds.forEach(function (td, j) { td.classList.toggle('ip-dim', i > 0 && j !== i - 1); });
      });
    }
    seg.addEventListener('click', function (ev) {
      var x = up(ev.target, 'button');
      if (!x) return;
      x.setAttribute('aria-pressed', x.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      paint();
    });
    clear.addEventListener('click', function () {
      all('button', seg).forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
      focus(0); paint();
    });
    all('thead th', table).forEach(function (th, j) {
      if (!j) return;
      var b = make('button', 'ip-colbtn', th.textContent);
      b.type = 'button';
      b.title = 'Read this criterion on its own';
      b.setAttribute('aria-pressed', 'false');
      th.textContent = '';
      th.appendChild(b);
      colBtns.push(b);
      b.addEventListener('click', function () { focus(+table.getAttribute('data-ip-col') === j ? 0 : j); paint(); });
    });
  });

  // ---------------------------------------------------------------- a box to write in: the words counted, the text kept
  all('[data-ip-draft]').forEach(function (box) {
    var ta = one('textarea', box), k = 'draft:' + ta.getAttribute('data-draft'), min = +box.getAttribute('data-min'), lo = +box.getAttribute('data-lo'), hi = +box.getAttribute('data-hi');
    var n = one('[data-wc]', box), fill = one('[data-fill]', box), note = one('[data-wc-note]', box), clear = one('[data-clear]', box), wait = 0;
    ta.value = load(k, '');
    function paint() {
      var words = (ta.value.match(/\S+/g) || []).length;
      n.textContent = words;
      fill.style.width = Math.min(100, words / hi * 100).toFixed(1) + '%';
      box.classList.remove('is-low', 'is-ok', 'is-sweet', 'is-long');
      box.classList.add(words < min ? 'is-low' : words < lo ? 'is-ok' : words <= hi ? 'is-sweet' : 'is-long');
      note.textContent = !words ? 'What you type is kept on this device.' : words < min ? (min - words) + ' more to reach the ' + min + ' asked for'
        : words < lo ? 'Over the minimum; ' + lo + '\u2013' + hi + ' is the range to aim for' : words <= hi ? 'Inside ' + lo + '\u2013' + hi + ', the range to aim for' : 'Over ' + hi + ': keep time to check it';
    }
    ta.addEventListener('input', function () { paint(); clearTimeout(wait); wait = setTimeout(function () { save(k, ta.value); }, 400); });
    if (clear) clear.addEventListener('click', function () {
      if (ta.value && !window.confirm('Clear what you wrote here?')) return;
      ta.value = ''; save(k, ''); paint();
    });
    paint();
  });

  // ---------------------------------------------------------------- your own notes on a section, and the mark that it is revised
  all('[data-ip-notebox]').forEach(function (box) {
    var ta = one('textarea', box), k = 'note:' + ta.getAttribute('data-ip-note'), out = one('[data-saved]', box), wait = 0;
    ta.value = load(k, '');
    function flag() { box.classList.toggle('has-text', !!ta.value.trim()); }
    ta.addEventListener('input', function () {
      flag();
      out.textContent = '';
      clearTimeout(wait);
      wait = setTimeout(function () { save(k, ta.value); out.textContent = 'Kept on this device.'; }, 400);
    });
    flag();
  });
  all('[data-ip-rev]').forEach(function (b) {
    var k = b.getAttribute('data-ip-rev');
    function paint() {
      var on = !!load('revised', {})[k];
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.textContent = on ? 'Revised \u2713' : 'Mark this section as revised';
    }
    b.addEventListener('click', function () { var r = load('revised', {}); r[k] = !r[k]; save('revised', r); paint(); paintBoard(); });
    paint();
  });

  // ---------------------------------------------------------------- a highlighter for the lines of the notes, and a view of those lines only
  var marker = one('[data-ip-marker]'), notes = one('.inote-main');
  if (marker && notes) {
    var hlBtn = one('[data-ip-hl]', marker), hlOnly = one('[data-ip-hlonly]', marker), hlNote = one('[data-ip-hln]', marker), marks = load('marks', {});
    var lines = all('.inote-sec [data-row]', notes).filter(function (r) { return !up(r, '.ip, .ip-sec'); });
    var hash = function (s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };
    lines.forEach(function (r) {
      var sec = up(r, 'section');
      r._ipk = (sec ? sec.id : '') + ':' + hash(r.textContent.replace(/\s+/g, ' ').trim().slice(0, 160));
      if (marks[r._ipk]) r.classList.add('ip-hl');
    });
    var tell = function () {
      var n = lines.filter(function (r) { return r.classList.contains('ip-hl'); }).length, on = hlBtn.getAttribute('aria-pressed') === 'true';
      hlNote.textContent = (on ? 'On: tap a line of the notes to mark it, and again to clear it. ' : '')
        + (n ? n + (n === 1 ? ' line marked.' : ' lines marked.') : on ? '' : 'Mark the lines you want to read again before the test.');
      hlOnly.disabled = !n;
      if (!n && hlOnly.checked) { hlOnly.checked = false; notes.classList.remove('ip-onlyhl'); }
    };
    hlBtn.addEventListener('click', function () {
      var on = hlBtn.getAttribute('aria-pressed') !== 'true';
      hlBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      notes.classList.toggle('ip-marking', on);
      tell();
    });
    hlOnly.addEventListener('change', function () { notes.classList.toggle('ip-onlyhl', hlOnly.checked); });
    notes.addEventListener('click', function (ev) {
      if (!notes.classList.contains('ip-marking') || ev.defaultPrevented || up(ev.target, 'a, button, input, select, textarea, label, summary')) return;
      var r = up(ev.target, '[data-row]');
      if (!r || lines.indexOf(r) < 0) return;
      if (r.classList.toggle('ip-hl')) marks[r._ipk] = 1; else delete marks[r._ipk];
      save('marks', marks);
      tell();
    });
    tell();
  }

  // ---------------------------------------------------------------- the tables of the notes: cover the answers, then tap a cell to see it
  all('.inote-sec table.inote-t').forEach(function (table) {
    var wrap = up(table, '.tablewrap') || table, bar = make('p', 'ip-coverbar'), b = make('button', 'linkbtn', 'Cover the answers and recall them');
    b.type = 'button';
    b.setAttribute('aria-pressed', 'false');
    bar.appendChild(b);
    wrap.parentNode.insertBefore(bar, wrap);
    function show(td) { td.classList.remove('ip-cov'); td.removeAttribute('tabindex'); }
    b.addEventListener('click', function () {
      var on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.textContent = on ? 'Show everything again' : 'Cover the answers and recall them';
      all('tbody td', table).forEach(function (td) {
        if (!td.cellIndex) return;  // the first column stays: it is what you recall from
        if (on) { td.classList.add('ip-cov'); td.setAttribute('tabindex', '0'); } else show(td);
      });
    });
    table.addEventListener('click', function (ev) { var td = up(ev.target, 'td.ip-cov'); if (td) { ev.preventDefault(); show(td); } });
    table.addEventListener('keydown', function (ev) {
      var td = up(ev.target, 'td.ip-cov');
      if (td && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); show(td); }
    });
  });

  // ---------------------------------------------------------------- start everything, then the board, the days left and the ring of ticks
  var seen = load('progress', {});
  all('.ip[data-ip]').forEach(function (root) {
    var engine = ENGINES[root.getAttribute('data-ip')];
    status(root, seen[root.getAttribute('data-ip-key')]);
    if (!engine) return;
    try { engine(root); } catch (err) { root.classList.add('is-broken'); if (window.console) console.error('ielts-play', root.id, err); }
  });
  if (board) {
    var day = board.getAttribute('data-date'), daysEl = one('[data-ip-days]', board);
    if (day && daysEl) {
      var then = new Date(day + 'T00:00:00'), today = new Date();
      today.setHours(0, 0, 0, 0);
      var days = Math.round((then - today) / 864e5);
      daysEl.textContent = days > 1 ? days + ' days to your test' : days === 1 ? 'Your test is tomorrow' : days === 0 ? 'Your test is today' : '';
    }
    board.addEventListener('click', function (ev) {
      if (!up(ev.target, '[data-ip-wipe]')) return;
      if (!window.confirm('Clear everything you did here on this device: scores, cards, drafts, your notes, what you saved for later and the lines you marked?')) return;
      try {
        Object.keys(localStorage).forEach(function (k) { if (k.indexOf(KEY) === 0) localStorage.removeItem(k); });
      } catch (err) { /* nothing was kept */ }
      location.reload();
    });
    paintBoard();
  }
  var ring = one('[data-ip-ring]');
  if (ring) {
    var boxes = all(ring.getAttribute('data-ip-ring'));
    var paintRing = function () {
      var n = boxes.filter(function (b) { return b.checked; }).length;
      ring.style.setProperty('--p', boxes.length ? n / boxes.length : 0);
      one('b', ring).textContent = n + '/' + boxes.length;
    };
    document.addEventListener('change', function (ev) { if (ev.target.matches && ev.target.matches('input[data-check]')) paintRing(); });
    document.addEventListener('rr:checks', paintRing);
    paintRing();
  }
})();
