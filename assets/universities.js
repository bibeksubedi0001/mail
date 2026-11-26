(function () {
  var table = document.getElementById('u-table');
  var tb = document.getElementById('u-toolbar');
  if (!table || !tb) return;

  var tbody = table.querySelector('tbody');
  var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr.db-row'));
  var ghdrs = Array.prototype.slice.call(tbody.querySelectorAll('tr.db-ghdr'));
  var qInput = tb.querySelector('[data-u-q]');
  var refSel = tb.querySelector('[data-u-ref]');
  var feeSel = tb.querySelector('[data-u-fee]');
  var engSel = tb.querySelector('[data-u-eng]');
  var sortSel = tb.querySelector('[data-u-sort]');
  var starBox = tb.querySelector('[data-u-star]');
  var countEl = tb.querySelector('[data-u-count]');
  var emptyEl = document.querySelector('[data-u-empty]');
  var gBtns = Array.prototype.slice.call(tb.querySelectorAll('[data-u-g] button'));
  var tBtns = Array.prototype.slice.call(tb.querySelectorAll('[data-u-t] button'));

  var st = {g: 'shortlist', t: 'all', ref: 'all', fee: 'all', eng: 'all', sort: 'default', star: false, q: ''};
  try {
    var saved = JSON.parse(sessionStorage.getItem('rr:unis') || 'null');
    if (saved && typeof saved === 'object') Object.assign(st, saved);
  } catch (err) {}
  if (!gBtns.some(function (b) { return b.dataset.g === st.g; })) st.g = 'shortlist';

  function saveState() {
    try { sessionStorage.setItem('rr:unis', JSON.stringify(st)); } catch (err) {}
  }

  function paintCountdowns() {
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    Array.prototype.slice.call(document.querySelectorAll('[data-iso]')).forEach(function (el) {
      var parts = (el.dataset.iso || '').split('-');
      if (parts.length !== 3) return;
      var target = new Date(+parts[0], +parts[1] - 1, +parts[2]);
      var diff = Math.round((target - today) / 86400000);
      el.classList.remove('is-urgent', 'is-soon');
      if (diff < 0) el.textContent = Math.abs(diff) + ' d ago';
      else if (diff === 0) { el.textContent = 'Today'; el.classList.add('is-urgent'); }
      else if (diff === 1) { el.textContent = 'Tomorrow'; el.classList.add('is-urgent'); }
      else if (diff <= 7) { el.textContent = 'In ' + diff + ' days'; el.classList.add('is-soon'); }
      else el.textContent = 'In ' + diff + ' days';
    });
  }

  function compareRows(a, b) {
    if (st.sort === 'qs') return (+a.dataset.qs - +b.dataset.qs) || (+a.dataset.idx - +b.dataset.idx);
    if (st.sort === 'the') return (+a.dataset.the - +b.dataset.the) || (+a.dataset.idx - +b.dataset.idx);
    if (st.sort === 'fee') return (+a.dataset.fee - +b.dataset.fee) || (+a.dataset.idx - +b.dataset.idx);
    if (st.sort === 'rat') return (+b.dataset.rat - +a.dataset.rat) || (+a.dataset.qs - +b.dataset.qs);
    if (st.sort === 'name') return a.dataset.name.localeCompare(b.dataset.name);
    return (+a.dataset.gord - +b.dataset.gord) || (+a.dataset.idx - +b.dataset.idx);
  }

  function matchGroup(r, searching) {
    if (searching || st.g === 'all') return true;
    if (st.g === 'shortlist') return r.dataset.short === '1';
    if (st.g === 'workbook') return r.dataset.wb === '1';
    if (st.g === 'replied') return r.dataset.rep === '1';
    return r.dataset.group === st.g;
  }

  function render() {
    gBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.g === st.g)); });
    tBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.t === st.t)); });
    if (refSel.value !== st.ref) refSel.value = st.ref;
    if (feeSel.value !== st.fee) feeSel.value = st.fee;
    if (engSel.value !== st.eng) engSel.value = st.eng;
    if (sortSel.value !== st.sort) sortSel.value = st.sort;
    if (starBox.checked !== !!st.star) starBox.checked = !!st.star;
    if (qInput.value !== st.q) qInput.value = st.q;

    var words = st.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    var searching = words.length > 0;
    var ordered = rows.slice().sort(compareRows);
    var useGroups = st.sort === 'default';
    var shownByGroup = {}, shown = 0, feeSum = 0;

    if (useGroups) {
      ghdrs.forEach(function (gh) {
        var gk = gh.dataset.ghdr;
        tbody.appendChild(gh);
        ordered.forEach(function (r) { if (r.dataset.group === gk) tbody.appendChild(r); });
      });
    } else {
      ghdrs.forEach(function (gh) { gh.hidden = true; });
      ordered.forEach(function (r) { tbody.appendChild(r); });
    }

    ordered.forEach(function (r) {
      var okG = matchGroup(r, searching);
      var okT = st.t === 'all' || r.dataset.track === st.t;
      var refList = (r.dataset.refs || '').split(' ').filter(Boolean);
      var okR = st.ref === 'all' || refList.indexOf(st.ref) !== -1;
      var okF = st.fee === 'all' || r.dataset.feef === st.fee;
      var okE = st.eng === 'all' || r.dataset.engf === st.eng;
      var okS = !st.star || r.classList.contains('is-starred');
      var hay = r.dataset.hay || '';
      var okQ = !words.length || words.every(function (w) { return hay.indexOf(w) !== -1; });
      var show = okG && okT && okR && okF && okE && okS && okQ;
      r.hidden = !show;
      if (show) {
        shown += 1;
        shownByGroup[r.dataset.group] = (shownByGroup[r.dataset.group] || 0) + 1;
        var f = +r.dataset.fee;
        if (f < 999999 && r.dataset.group === 'after') feeSum += f;
      }
    });

    if (useGroups) {
      ghdrs.forEach(function (gh) {
        var n = shownByGroup[gh.dataset.ghdr] || 0;
        gh.hidden = n === 0;
        var cnt = gh.querySelector('[data-gcnt]');
        if (cnt) cnt.textContent = String(n);
      });
    }

    Array.prototype.slice.call(document.querySelectorAll('.db-rchip[data-ref-pick]')).forEach(function (ch) {
      ch.classList.toggle('is-on', st.ref !== 'all' && ch.dataset.refPick === st.ref);
    });

    if (countEl) {
      var scope = searching ? ' (searched all ' + rows.length + ')' : '';
      countEl.textContent = 'Showing ' + shown + ' of ' + rows.length + scope + (feeSum ? ' · Next fees: $' + feeSum : '');
    }
    if (emptyEl) emptyEl.hidden = shown > 0;
    saveState();
  }

  gBtns.forEach(function (b) { b.addEventListener('click', function () { st.g = b.dataset.g; render(); }); });
  tBtns.forEach(function (b) { b.addEventListener('click', function () { st.t = b.dataset.t; render(); }); });
  refSel.addEventListener('change', function () { st.ref = refSel.value; render(); });
  feeSel.addEventListener('change', function () { st.fee = feeSel.value; render(); });
  engSel.addEventListener('change', function () { st.eng = engSel.value; render(); });
  sortSel.addEventListener('change', function () { st.sort = sortSel.value; render(); });
  starBox.addEventListener('change', function () { st.star = starBox.checked; render(); });
  qInput.addEventListener('input', function () { st.q = qInput.value; render(); });

  document.addEventListener('click', function (ev) {
    var pick = ev.target.closest('[data-ref-pick]');
    if (pick) {
      var rid = pick.dataset.refPick;
      if (pick.classList.contains('db-rbtn')) {
        st.g = 'shortlist'; st.t = 'all'; st.fee = 'all'; st.eng = 'all'; st.q = ''; st.ref = rid;
        location.hash = 'view=list';
      } else {
        st.ref = (st.ref === rid) ? 'all' : rid;
      }
      render();
      var sec = document.getElementById('master-table');
      if (pick.classList.contains('db-rbtn') && sec) sec.scrollIntoView({behavior: 'smooth', block: 'start'});
      return;
    }
    if (ev.target.closest('[data-u-reset]')) {
      st = {g: 'shortlist', t: 'all', ref: 'all', fee: 'all', eng: 'all', sort: 'default', star: false, q: ''};
      render();
    }
  });

  document.addEventListener('rr:stars', render);
  paintCountdowns();
  render();
})();
