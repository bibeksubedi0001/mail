// IELTS Band Criteria & Notes + shared sticky sidebar scrollspy (ielts_notes.py)
(function () {
  'use strict';

  // 1. Toggle Bands 4-0 in official descriptor tables
  document.querySelectorAll('[data-bd]').forEach(function (wrap) {
    var btn = wrap.querySelector('[data-bd-toggle]');
    var lows = wrap.querySelectorAll('[data-bd-low]');
    if (!btn || !lows.length) return;
    btn.addEventListener('click', function () {
      var open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      btn.textContent = open ? 'Show Bands 4\u20130' : 'Hide Bands 4\u20130';
      lows.forEach(function (tr) { tr.hidden = open; });
    });
  });

  // 2. Interactive overall band calculator (official IELTS rounding: .25 -> .5, .75 -> next whole)
  var calc = document.querySelector('[data-ielts-calc]');
  if (calc) {
    var sels = calc.querySelectorAll('select[data-skill]');
    var resEl = calc.querySelector('[data-calc-res]');
    var avgEl = calc.querySelector('[data-calc-avg]');
    function updateCalc() {
      var sum = 0;
      sels.forEach(function (s) { sum += parseFloat(s.value) || 0; });
      var avg = sum / sels.length;
      var frac = avg - Math.floor(avg);
      var band;
      if (frac < 0.25) band = Math.floor(avg);
      else if (frac < 0.75) band = Math.floor(avg) + 0.5;
      else band = Math.ceil(avg);
      resEl.textContent = band.toFixed(1);
      var dir = Math.abs(band - avg) < 1e-6 ? 'exact' : (band > avg ? 'rounds up' : 'rounds down');
      avgEl.textContent = 'avg ' + avg.toFixed(3).replace(/0+$/, '').replace(/\.$/, '') + ' \u2192 ' + dir;
    }
    sels.forEach(function (s) { s.addEventListener('change', updateCalc); });
    updateCalc();
  }

  // 3. Sticky sidebar scrollspy
  var side = document.querySelector('[data-inote-side]');
  if (side) {
    var links = Array.prototype.slice.call(side.querySelectorAll('a[data-toc-link]'));
    var targets = links.map(function (a) {
      return { link: a, el: document.getElementById(a.dataset.tocLink) };
    }).filter(function (x) { return x.el; });
    if (targets.length) {
      var raf = 0;
      function paintSpy() {
        raf = 0;
        var y = window.scrollY + 140;
        var cur = targets[0];
        for (var i = 0; i < targets.length; i++) {
          if (targets[i].el.getBoundingClientRect().top + window.scrollY <= y) cur = targets[i];
        }
        links.forEach(function (a) { a.classList.toggle('is-on', a === cur.link); });
      }
      function queueSpy() { if (!raf) raf = requestAnimationFrame(paintSpy); }
      window.addEventListener('scroll', queueSpy, { passive: true });
      window.addEventListener('resize', queueSpy, { passive: true });
      paintSpy();
    }
  }
})();
