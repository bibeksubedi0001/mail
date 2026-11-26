// Field-level application drafts. The browser never contacts a university or uploads a file.
(function () {
  'use strict';
  const root = document.querySelector('[data-application-planner]');
  if (!root) return;
  const one = (s, box = document) => box.querySelector(s);
  const all = (s, box = document) => Array.from(box.querySelectorAll(s));
  const node = (tag, text) => { const el = document.createElement(tag); el.textContent = text; return el; };
  const statusNames = {filled:'Filled', todo:'To do', check:'Check', draft:'Draft', waiting:'Waiting', skip:'Skipped'};
  const groupNames = {todo:'Still to do', check:'Needs checking', draft:'Drafts', waiting:'Waiting', filled:'Filled', optional:'Optional'};
  const normal = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
  const board = one('#master'), saveNote = one('#cp-save'), issue = one('#cp-error');
  const pick = one('#cp-pick'), hand = one('#cp-handover');
  const fields = new Map(), plans = new Map();
  const suggested = root.dataset.focus.split(' ');
  let picked = suggested.slice(), focusOnly = false, visiblePlan = null;
  const filters = ['query', 'dates', 'fee', 'region', 'ref'].map(k => one('#cp-' + k));
  const [search, dates, fee, region, referee] = filters;
  const storagePrefix = 'rr:applications:v1:';
  const packType = 'application-handover-v1';
  const utf8 = new TextEncoder();
  let key, published = false, booted = false;
  const pending = new Map(), failed = new Set(), unreadable = new Set();
  const hints = all('[data-cp-save-hint]');

  // The local HTML preview has no sign-in. Keep its drafts in a separate device store.
  // Only the signed-in website can create portable encrypted handovers.
  async function localKey() {
    const fresh = await crypto.subtle.generateKey({name:'AES-GCM', length:256}, false, ['encrypt', 'decrypt']);
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('rr-application-preview', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('keys');
      request.onerror = request.onblocked = () => reject(new Error('Unavailable storage'));
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('keys', 'readwrite'), store = tx.objectStore('keys');
        const read = store.get('device');
        read.onsuccess = () => { if (!read.result) store.put(fresh, 'device'); };
        tx.onabort = () => { db.close(); reject(new Error('Unavailable storage')); };
        tx.oncomplete = () => { db.close(); resolve(read.result || fresh); };
      };
    });
  }

  async function seal(value, purpose) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = utf8.encode(JSON.stringify(value));
    const encrypted = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:utf8.encode(purpose)}, key, data);
    const bytes = new Uint8Array(iv.length + encrypted.byteLength);
    bytes.set(iv); bytes.set(new Uint8Array(encrypted), iv.length);
    let result = '';
    for (let i=0; i<bytes.length; i+=8192) result += String.fromCharCode(...bytes.subarray(i, i+8192));
    return btoa(result);
  }

  async function unseal(value, purpose) {
    const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const result = await crypto.subtle.decrypt({name:'AES-GCM', iv:bytes.subarray(0,12), additionalData:utf8.encode(purpose)}, key, bytes.subarray(12));
    return JSON.parse(new TextDecoder().decode(result));
  }

  function reportSave() {
    const trouble = !key || failed.size || unreadable.size;
    saveNote.toggleAttribute('data-busy', pending.size > 0);
    saveNote.toggleAttribute('data-error', !!trouble);
    for (const hint of hints) hint.textContent = trouble ? 'Check save status above' : pending.size ? 'Saving…' : 'Saved in this browser';
    if (trouble) {
      saveNote.textContent = 'Some edits are unsaved';
      issue.hidden = false;
      issue.textContent = unreadable.size ? 'A saved edit could not be opened. Its stored copy was left untouched. Keep this tab open and check the sign-in used to create it.'
        : 'This browser cannot save the current changes. Keep this tab open and copy any work you need before closing it.';
      return;
    }
    issue.hidden = true;
    saveNote.textContent = pending.size ? 'Saving in this browser…' : 'Saved in this browser · encrypted';
  }

  // Each field has its own storage entry; old asynchronous writes cannot overtake new ones.
  async function save(id, data) {
    if (!booted) return;
    if (!key || unreadable.has(id)) { failed.add(id); reportSave(); return; }
    const revision = Symbol();
    pending.set(id, revision); reportSave();
    try {
      const encrypted = data === null ? null : await seal(data, storagePrefix + id);
      if (pending.get(id) !== revision) return;
      if (encrypted === null) localStorage.removeItem(storagePrefix + id);
      else localStorage.setItem(storagePrefix + id, encrypted);
      failed.delete(id);
    } catch (_) { failed.add(id); }
    finally {
      if (pending.get(id) === revision) pending.delete(id);
      reportSave();
    }
  }

  function read(f) {
    return {state:f.status.value, values:f.inputs.map(x => x.value), included:!!f.include?.checked};
  }
  function resetField(f, data) {
    if (!Object.hasOwn(statusNames, data.state) || (data.state === 'skip' && !f.optional) ||
        !Array.isArray(data.values) || data.values.length !== f.inputs.length || data.values.some(v => typeof v !== 'string')) {
      throw new Error('Unrecognised local edit');
    }
    f.inputs.forEach((input, i) => { input.value = data.values[i]; });
    f.status.value = data.state;
    if (f.include) f.include.checked = data.included === true;
    paintField(f);
  }
  async function restore(id, value) {
    if (pending.has(id)) return;
    try {
      const data = value && await unseal(value, storagePrefix + id);
      if (pending.has(id) || localStorage.getItem(storagePrefix + id) !== value) return;
      if (id === 'focus') {
        if (data && (!Array.isArray(data) || new Set(data).size !== 3 || data.length !== 3 || data.some(s => !plans.has(s)))) throw new Error('Selection');
        picked = data || suggested.slice();
      } else if (fields.has(id)) {
        const f = fields.get(id);
        resetField(f, data || f.initial);
        if (booted) { paintProgress(f.plan); handCount(); }
      }
      unreadable.delete(id);
    } catch (_) { unreadable.add(id); }
  }

  function meter(f) {
    if (!f.meter) return;
    const el = f.meter, {countUnit, limit, min, aim} = el.dataset;
    const s = f.inputs[0].value;
    const n = countUnit === 'words' ? (s.trim() ? s.trim().split(/\s+/u).length : 0) : Array.from(s).length;
    const over = +limit && n > +limit;
    let tail = '';
    if (over) tail = ` · ${n - Number(limit)} over the limit`;
    else if (n < +min) tail = ` · ${Number(min) - n} to reach ${min}`;
    else if (+aim) tail = ` · aim for about ${aim}`;
    el.textContent = n + (+limit ? ' / ' + Number(limit).toLocaleString('en-GB') : '') + ' ' + countUnit + tail;
    el.toggleAttribute('data-over', !!over);
    f.inputs[0].setAttribute('aria-invalid', over ? 'true' : 'false');
  }

  function paintField(f) {
    const data = read(f);
    const edited = JSON.stringify(f.initial) !== JSON.stringify(data);
    f.box.dataset.status = data.state;
    if (f.include) f.include.disabled = data.state === 'skip';
    one('.cp-update', f.box).hidden = !edited;
    one('[data-cp-reset]', f.box).hidden = !edited;
    meter(f);
  }

  function commit(f, changedText = false) {
    if (changedText) {
      const values = f.inputs.map(x => x.value);
      f.status.value = values.every((v,i) => v === f.initial.values[i]) ? f.initial.state
        : values.some(v => v.trim()) ? 'draft' : 'todo';
    }
    if (f.status.value === 'skip' && f.include) f.include.checked = false;
    const data = read(f);
    save(f.id, JSON.stringify(data) === JSON.stringify(f.initial) ? null : data);
    paintField(f); paintProgress(f.plan); handCount();
  }

  function registerField(plan, box) {
    const status = one('[data-cp-status]', box);
    const {field, kind, optional, initial} = box.dataset;
    const f = {plan, box, field, id:plan.id + ':' + field, title:one('h4',box).textContent, kind,
      tab:box.closest('[data-cp-panel]').dataset.cpPanel, optional:optional === '1', status,
      inputs:all('[data-cp-input]',box), include:one('[data-cp-include]',box), meter:one('output',box)};
    status.replaceChildren();
    Object.entries(statusNames).forEach(([value, label]) => {
      if (value !== 'skip' || f.optional) status.add(new Option(label,value,value === initial,value === initial));
    });
    if (fields.has(f.id)) throw new Error('Duplicate application field');
    // Back/forward form restoration must not replace the source record used by Restore original.
    f.inputs.forEach(input => {
      if (input.tagName === 'SELECT') input.selectedIndex = 0;
      else input.value = input.defaultValue;
    });
    if (f.include) f.include.checked = false;
    f.initial = read(f);
    fields.set(f.id, f); plan.fields.push(f);
    f.inputs.forEach(input => input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', () => commit(f,true)));
    status.addEventListener('change', () => commit(f));
    f.include?.addEventListener('change', () => commit(f));
    one('[data-cp-reset]', box).addEventListener('click', () => {
      if (confirm('Replace this field and its status with the original snapshot? Your other edits will stay.')) {
        resetField(f,f.initial); commit(f);
      }
    });
    const copy = one('[data-cp-copy]',box);
    if (copy) copy.addEventListener('click', async () => {
      if (!f.inputs[0].value) { f.inputs[0].focus(); return; }
      try { await navigator.clipboard.writeText(f.inputs[0].value); copy.textContent = 'Copied'; }
      catch (_) { f.inputs[0].focus(); f.inputs[0].select(); copy.textContent = 'Selected · copy manually'; }
      setTimeout(() => { copy.textContent = 'Copy answer'; },1800);
    });
    paintField(f);
  }

  function progress(list) {
    const main = list.filter(f => !f.optional);
    const done = main.filter(f => f.status.value === 'filled').length;
    return {done, total:main.length, check:main.filter(f => f.status.value === 'check').length,
      waiting:main.filter(f => f.status.value === 'waiting').length};
  }
  function paintProgress(plan) {
    const {row, sheet, fields:list} = plan;
    const {done, total, check, waiting} = progress(list);
    const ratio = `${done}/${total} filled`;
    one('[data-cp-progress]',row).textContent = ratio;
    one('progress',row).value = done;
    one('[data-cp-remaining]',row).textContent = [check && `${check} to check`, waiting && `${waiting} waiting`,
      total - done - check - waiting && `${total - done - check - waiting} to finish`].filter(Boolean).join(' · ') || 'Main checks complete';
    const score = node('progress',''); score.max = total; score.value = done; score.setAttribute('aria-label','Main checks completed');
    one('[data-cp-school-stats]',sheet).replaceChildren(node('span',ratio + ' · main checks'),score);
    for (const tab of plan.tabs) {
      const count = one('span',tab);
      if (!count) continue;
      const subset = list.filter(f => f.tab === tab.dataset.cpTab);
      const p = progress(subset);
      count.textContent = p.total ? `${p.done}/${p.total}` : '';
    }
    if (visiblePlan === plan && !one('[data-cp-panel="summary"]',sheet).hidden) buckets(plan);
  }
  function buckets(plan) {
    const dest = one('[data-cp-buckets]',plan.sheet), tools = one('[data-cp-show]',plan.sheet);
    dest.replaceChildren(); tools.replaceChildren();
    function show(which) {
      plan.show = which;
      for (const btn of tools.children) btn.setAttribute('aria-pressed',String(btn.dataset.show === which));
      for (const bucket of dest.children) bucket.hidden = !!which && bucket.dataset.set !== which;
      dest.classList.toggle('cp-one', !!which);
    }
    function addFilter(id,label) {
      const btn = node('button', label); btn.type = 'button'; btn.dataset.show = id;
      btn.onclick = () => show(id); tools.append(btn);
    }
    addFilter('', 'All fields');
    for (const [state, label] of Object.entries(groupNames)) {
      const subset = plan.fields.filter(f => f.optional ? state === 'optional' : f.status.value === state);
      if (!subset.length) continue;
      addFilter(state,`${statusNames[state] || label} · ${subset.length}`);
      const block = node('div',''), title = node('h4',label), list = node('ul','');
      block.className = 'cp-bucket'; block.dataset.set = state;
      title.append(node('span',subset.length)); block.append(title,list);
      for (const f of subset) {
        const li = node('li',''), a = node('a',f.title);
        a.href = '#' + plan.id + '/' + f.tab + '/' + f.field;
        if (f.optional) a.append(node('small', statusNames[f.status.value]));
        li.append(a); list.append(li);
      }
      dest.append(block);
    }
    show(Array.from(dest.children).some(block => block.dataset.set === plan.show) ? plan.show : '');
  }

  function filter() {
    let count = 0;
    const terms = normal(search.value.trim()).split(' ');
    for (const plan of plans.values()) {
      const {row,id} = plan, d = row.dataset;
      const selected = picked.includes(id);
      const show = (!focusOnly || selected) && (!dates.value || d.days.split(' ').includes(dates.value)) &&
        (!region.value || (region.value === 'USA') === (d.region === 'USA')) && (!fee.value || fee.value === d.fee) &&
        (!referee.value || d.refs.split(' ').includes(referee.value)) && terms.every(q => plan.search.includes(q));
      row.hidden = !show;
      one('.cp-pinned',row).hidden = !selected || focusOnly;
      if (show) count++;
    }
    all('[data-cp-scope]').forEach(a => {
      if ((a.dataset.cpScope === 'focus') === focusOnly) a.setAttribute('aria-current','true');
      else a.removeAttribute('aria-current');
    });
    one('#cp-result').textContent = `${count} of ${focusOnly ? picked.length : plans.size} programmes · January deadlines`;
    one('#cp-clear').hidden = !filters.some(el => el.value);
    one('#cp-empty').hidden = !!count;
    const info = one('#cp-focus-help');
    info.hidden = !focusOnly;
    info.textContent = picked.join() === suggested.join() ? 'Suggested by the next deadlines. Use “Edit My 3” to switch programmes.'
      : 'Your three programmes are saved on this browser. You can change them without losing any drafts.';
  }
  function clearFilters() { for (const el of filters) el.value = ''; filter(); }

  function move(scroll) {
    const [id, sub, field] = location.hash.slice(1).split('/');
    if (id === 'my-3') focusOnly = true;
    if (id === 'master' || !id) focusOnly = false;
    visiblePlan = plans.get(id);
    board.hidden = !!visiblePlan;
    for (const plan of plans.values()) plan.sheet.hidden = visiblePlan !== plan;
    if (!visiblePlan) {
      one('#prompts').hidden = id !== 'prompts';
      filter();
      const to = ['referees','fees','prompts','guide'].includes(id) ? document.getElementById(id) : null;
      if (to && to.tagName === 'DETAILS') to.open = true;
      if (to) to.scrollIntoView({block:'start'});
      else if (scroll) window.scrollTo(0,0);
      return;
    }
    const plan = visiblePlan, {sheet,tabs} = plan;
    let n = tabs.findIndex(t => t.dataset.cpTab === sub);
    if (n < 0) n = 0;
    const active = tabs[n].dataset.cpTab;
    all('[data-cp-panel]',sheet).forEach(s => { s.hidden = s.dataset.cpPanel !== active; });
    tabs.forEach((a,i) => { if (i === n) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); });
    const back = one('[data-cp-back]',sheet);
    back.href = focusOnly ? '#my-3' : '#master'; back.textContent = focusOnly ? '← My 3' : '← All programmes';
    one('[data-cp-switch]',sheet).value = id;
    const prev = one('[data-cp-prev]',sheet), next = one('[data-cp-next]',sheet);
    prev.href = n ? tabs[n-1].hash : back.hash; prev.textContent = n ? '← ' + tabs[n-1].firstChild.textContent : back.textContent;
    next.href = n < tabs.length - 1 ? tabs[n+1].hash : tabs[0].hash;
    next.textContent = (n < tabs.length - 1 ? tabs[n+1].firstChild.textContent : 'Overview') + ' →';
    if (active === 'summary') buckets(plan);
    const target = fields.get(id + ':' + field);
    if (target && target.tab === active) {
      target.box.focus({preventScroll:true}); target.box.scrollIntoView({block:'start'});
    } else if (scroll || id) {
      const heading = one('h2',sheet);
      heading.focus({preventScroll:true});
      if (sub && matchMedia('(max-width:1020px)').matches) one('.cp-panels',sheet).scrollIntoView({block:'start'});
      else sheet.scrollIntoView({block:'start'});
    }
  }

  function choose() {
    const boxes = all('.cp-picker input',pick), n = boxes.filter(x => x.checked).length;
    boxes.forEach(x => { x.disabled = n >= 3 && !x.checked; });
    one('#cp-use').disabled = n !== 3;
    one('#cp-picked').textContent = n === 3 ? '3 chosen · untick one to change' : `${n} of 3 chosen`;
  }
  function chosenFields() { return Array.from(fields.values()).filter(f => f.include?.checked && !f.include.disabled && f.kind !== 'private'); }
  function handCount() { const n = chosenFields().length; all('[data-cp-count]').forEach(el => {el.textContent = String(n);}); }
  function preview() {
    const dest = one('#cp-preview'), selected = chosenFields();
    dest.replaceChildren();
    if (!selected.length) dest.append(node('p','No fields selected. Open a programme, select a section and tick Include in handover on the fields you want to share.'));
    for (const f of selected) {
      const box = node('section',''), title = node('b',f.plan.short + ' / ' + f.title);
      const content = f.inputs.map(x => {
        if (f.kind !== 'grid') return x.value;
        return x.closest('label').querySelector('span').textContent + ': ' + (x.value || 'Unanswered');
      }).join('\n');
      const text = node('pre',content || (f.kind === 'file' ? 'Status only. No file attached.' : 'Task only. No answer entered.'));
      const remove = node('button','Remove from handover'); remove.type='button'; remove.className = 'cp-text-button';
      remove.onclick = () => { f.include.checked = false; commit(f); preview(); };
      box.append(title,node('p',statusNames[f.status.value]),text,remove); dest.append(box);
    }
    one('#cp-save-hand').disabled = !selected.length || !key || !published;
    one('#cp-hand-note').textContent = published ? 'The download stays on your device until you choose to share it.'
      : 'Use the signed-in website to create a portable handover. This preview keeps its own device-only drafts.';
    handCount();
  }

  async function download() {
    const msg = one('#cp-hand-note'), button = one('#cp-save-hand');
    if (button.disabled || !key || !published) return;
    button.disabled = true;
    try {
      const selected = chosenFields().map(f => ({programme:f.plan.id, field:f.field, state:f.status.value, values:read(f).values}));
      if (!selected.length) return;
      const data = await seal({fields:selected, created:new Date().toISOString()}, packType);
      const blob = new Blob([JSON.stringify({format:packType, data})], {type:'application/json'});
      if (blob.size > 8000000) { msg.textContent = 'Select fewer fields for each download.'; return; }
      const a = node('a',''); a.href = URL.createObjectURL(blob);
      a.download = 'Application_handover_' + new Date().toISOString().replace(/[-:]/g,'').slice(0,15) + '.json';
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href),30000);
      msg.textContent = `Download requested for ${selected.length} selected field(s). Keep the file private and tell me when to use it.`;
    } catch (_) { msg.textContent = 'The encrypted file could not be created. Your selection is still here.'; }
    finally { button.disabled = false; }
  }

  function bind() {
    filters.forEach(x => x.addEventListener(x === search ? 'input' : 'change',filter));
    one('#cp-clear').onclick = clearFilters;
    one('#cp-reset-filters').onclick = () => { location.hash = 'master'; focusOnly = false; clearFilters(); };
    all('[data-cp-scope]').forEach(x => { x.onclick = () => { focusOnly = x.dataset.cpScope === 'focus'; clearFilters(); }; });
    all('[data-cp-person]').forEach(x => { x.onclick = () => {
      clearFilters(); focusOnly = false; referee.value = x.dataset.cpPerson; filter(); location.hash = 'master';
    }; });
    one('#cp-edit-three').onclick = () => {
      all('.cp-picker input',pick).forEach(x => {x.checked = picked.includes(x.value);});
      choose(); pick.showModal();
    };
    pick.addEventListener('change',choose);
    one('#cp-use').onclick = () => {
      const values = all('.cp-picker input:checked',pick).map(x => x.value);
      if (values.length !== 3) return;
      picked = values; save('focus',picked); pick.close(); focusOnly = true; clearFilters(); location.hash = 'my-3';
    };
    all('[data-cp-close]').forEach(el => {el.onclick = () => el.closest('dialog').close();});
    all('#cp-handover-open,[data-cp-review]').forEach(x => { x.onclick = () => {preview(); hand.showModal();}; });
    one('#cp-save-hand').onclick = download;
    window.addEventListener('hashchange', () => move(true));
    window.addEventListener('storage', async ev => {
      if (!key || !ev.key?.startsWith(storagePrefix) || ev.storageArea !== localStorage) return;
      const id = ev.key.slice(storagePrefix.length);
      if (!fields.has(id) && id !== 'focus') return;
      await restore(id,ev.newValue); reportSave(); filter();
      if (hand.open) { hand.close(); issue.hidden=false; issue.textContent='A draft changed in another tab. Review the selection again before downloading.'; }
    });
    window.addEventListener('beforeunload',ev => {
      if (pending.size || failed.size) { ev.preventDefault(); ev.returnValue = ''; }
    });
  }

  async function start() {
    root.inert = true; one('#cp-handover-open').disabled = true;
    const rows = new Map(all('[data-cp-row]').map(row => [row.dataset.cpRow,row]));
    for (const sheet of all('[data-cp-sheet]')) {
      const id = sheet.dataset.cpSheet, row = rows.get(id);
      const plan = {id, row, sheet, short:sheet.dataset.short, tabs:all('[data-cp-tab]',sheet), fields:[],
        search:normal([row.textContent,sheet.textContent, ...all('textarea',sheet).map(x => x.defaultValue)].join(' ')
          .replace(/statement of (?:academic )?purpose|statement of intent/gi,'$& SOP').replace(/recommendation/gi,'$& LOR'))};
      plans.set(id,plan);
      for (const box of all('[data-field]',sheet)) registerField(plan,box);
    }
    for (const plan of plans.values()) {
      const chooser = one('[data-cp-switch]',plan.sheet);
      for (const other of plans.values()) chooser.add(new Option(other.short,other.id));
      chooser.addEventListener('change', () => { location.hash = chooser.value; });
    }
    try {
      published = typeof window.RR?.plannerKey === 'function';
      if (published) key = await window.RR.plannerKey();
      else if (location.protocol === 'file:' || ['localhost','127.0.0.1'].includes(location.hostname)) key = await localKey();
      if (key) {
        const saved = Object.keys(localStorage).filter(k => k.startsWith(storagePrefix));
        await Promise.all(saved.map(k => restore(k.slice(storagePrefix.length),localStorage.getItem(k))));
      }
    } catch (_) { key = null; }
    for (const p of plans.values()) paintProgress(p);
    bind(); handCount(); reportSave();
    root.inert = false; root.setAttribute('aria-busy','false'); booted = true;
    one('#cp-handover-open').disabled = false;
    move(false);
  }
  function init() {
    start().catch(() => {
      root.inert = false; issue.hidden = false;
      issue.textContent='Could not open the editing tools. The Word guide is available above. Reload the page before entering answers.';
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
