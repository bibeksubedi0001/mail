// The encrypted HTML holds the prompt bank. Camera, microphone and playback are local to this tab.
(function () {
  'use strict';
  const room = document.getElementById('vp');
  if (!room) return;
  const $ = id => document.getElementById('vp-' + id);
  const all = (selector, parent = room) => Array.from(parent.querySelectorAll(selector));
  const tabs = all('.vp-tabs a');
  const checks = all('#vp-checks input');
  const clock = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  const format = n => n + (n === 1 ? ' take' : ' takes');
  const limit = () => Number(room.querySelector('input[name="vp-limit"]:checked').value);
  const bank = all('[data-q]').map(row => ({
    id: row.dataset.q, topic: row.dataset.topic, kind: row.dataset.kind, row,
    text: row.querySelector('.vp-text').textContent,
    tip: row.querySelector('.vp-cue').textContent,
    origin: row.querySelector('.vp-origin').textContent,
    search: row.textContent.toLowerCase()
  }));
  const lookup = new Map(bank.map(q => [q.id, q]));
  const panels = all('.vp-pane');
  const key = 'rr:video-practice:v1';
  const logLimit = 50;
  let saved = new Set(), counts = {}, history = [], total = 0, persistent = true;
  let panel = 'studio', phase = 'idle', selected = null, current = null;
  let startTime = 0, deadline = 0, tick = 0, prevDraw = '';
  let device = '', stream = null, request = 0, waiting = false;
  let audio = null, animation = 0, recorder = null, clip = '';
  const live = $('live'), player = $('replay');

  // Only question IDs and numeric progress survive a visit. No free text or media goes to the notes store.
  function restore() {
    try {
      const state = JSON.parse(localStorage.getItem(key) || '{}');
      saved = new Set((state.saved || []).filter(id => lookup.has(id)));
      counts = Object.fromEntries(Object.entries(state.counts || {}).filter(([id, n]) => lookup.has(id) && Number.isInteger(n) && n > 0));
      total = Number.isInteger(state.total) ? state.total : 0;
      history = (state.history || []).filter(x => x && (lookup.has(x.id) || x.id === 'custom') &&
        Number.isFinite(x.at) && Number.isFinite(x.elapsed) && [120, 180].includes(x.limit)).slice(0, logLimit);
    } catch (_) { persistent = false; }
  }
  function store() {
    try { localStorage.setItem(key, JSON.stringify({saved: [...saved], counts, total, history})); }
    catch (_) { persistent = false; }
    paintProgress();
  }
  function paintProgress() {
    const done = Object.keys(counts).length;
    $('completed').textContent = `${done} / ${bank.length} practised`;
    $('coverage').style.width = (done / bank.length * 100) + '%';
    $('takes').textContent = format(total);
    $('saved-pool').disabled = !saved.size;
    $('saved-pool').textContent = `Saved questions (${saved.size})`;
    if (!saved.size && $('pool').value === 'saved') $('pool').value = 'all';
    if (!persistent) $('hint').textContent = 'Browser storage is unavailable. Progress will last until you close or refresh this page.';
    for (const q of bank) {
      const button = q.row.querySelector('.vp-save');
      button.setAttribute('aria-pressed', String(saved.has(q.id)));
      button.title = saved.has(q.id) ? 'Remove from saved' : 'Save for later';
      button.setAttribute('aria-label', button.title + ': ' + q.text);
      q.row.querySelector('.vp-done').textContent = counts[q.id] ? format(counts[q.id]) : '';
    }
    if (current) {
      const id = current.prompt.id;
      $('save-q').hidden = id === 'custom';
      $('save-q').setAttribute('aria-pressed', String(saved.has(id)));
      $('save-q').querySelector('span').textContent = saved.has(id) ? 'Saved' : 'Save';
    }
    filterQuestions();
  }
  function bookmark(id) {
    if (!lookup.has(id)) return;
    if (saved.has(id)) saved.delete(id); else saved.add(id);
    store();
  }
  function filterQuestions() {
    const text = $('find').value.trim().toLowerCase().split(/\s+/);
    const topic = $('topic').value, type = $('type').value, filter = $('filter').value;
    let shown = 0;
    for (const q of bank) {
      const matches = (topic === 'all' || topic === q.topic) && (type === 'all' || q.kind === type) &&
        (filter !== 'saved' || saved.has(q.id)) && (filter !== 'new' || !counts[q.id]) &&
        (filter !== 'done' || counts[q.id]) && text.every(w => q.search.includes(w));
      q.row.hidden = !matches;
      if (matches) shown++;
    }
    $('count').textContent = `${shown} of ${bank.length} questions · ${saved.size} saved`;
    $('empty').hidden = shown !== 0;
  }
  function choose() {
    const pool = $('pool').value;
    if (pool === 'custom') return {id: 'custom', text: $('custom').value.trim(), origin: 'Your own practice question',
      tip: 'Did you address every part of the question? Pick one thing you would make more specific.'};
    if (pool === 'picked' && selected) return selected;
    const candidates = bank.filter(q => pool === 'all' || pool === q.topic || pool === q.kind ||
      (pool === 'saved' && saved.has(q.id)));
    const shortlist = candidates.length > 1 ? candidates.filter(q => q.id !== prevDraw) : candidates;
    if (!shortlist.length) return null;
    const fewest = Math.min(...shortlist.map(q => counts[q.id] || 0));
    const queue = shortlist.filter(q => (counts[q.id] || 0) === fewest);
    return queue[Math.floor(Math.random() * queue.length)];
  }
  function updateSetup() {
    const pool = $('pool').value, isShort = limit() === 120;
    $('custom').hidden = pool !== 'custom';
    $('pick').hidden = pool !== 'picked';
    $('picked-opt').hidden = pool !== 'picked';
    $('pick').textContent = selected && pool === 'picked' ? selected.text : '';
    $('map-title').textContent = isShort ? 'Your two-minute answer' : 'Your three-minute answer';
    all('#vp-map time').forEach((el,i) => { el.textContent = (isShort ? ['0:00','0:15','0:35','1:30'] : ['0:00','0:20','0:50','2:15'])[i]; });
    const customEmpty = pool === 'custom' && !$('custom').value.trim();
    $('start').disabled = waiting || customEmpty || (pool === 'saved' && !saved.size);
    $('start').querySelector('span').textContent = stream ? 'Start recorded practice' : 'Start practice';
    const how = stream ? (device === 'video' ? 'Video and audio' : 'Audio only') : 'Timer only';
    const what = ['custom','picked'].includes(pool) ? 'Your chosen prompt' : 'The question is hidden until you start';
    $('mode').textContent = waiting ? 'Waiting for permission…' : customEmpty ? 'Type a question to start.' : `${how} · ${what}.`;
  }
  function showHistory() {
    $('history').replaceChildren();
    $('first').hidden = total > 0;
    $('clear').hidden = total === 0;
    $('session').textContent = total ? `Showing ${history.length} of ${format(total)} · Times exclude preparation.` : '';
    for (const x of history) {
      const li = document.createElement('li'), body = document.createElement('div');
      const q = lookup.get(x.id), title = document.createElement('p'), meta = document.createElement('span');
      title.textContent = q ? q.text : 'Custom question'; title.className = 'vp-text';
      const day = new Date(x.at).toLocaleString('en-GB', {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
      meta.textContent = `${day} · ${clock(x.elapsed)} / ${clock(x.limit)} · ` +
        (x.marks == null ? 'Not reviewed' : `Self-check ${x.marks}/${checks.length}`);
      meta.className = 'vp-fine';
      body.append(meta, title); li.append(body);
      if (q) {
        const btn = document.createElement('button');
        btn.className = 'vp-link'; btn.type = 'button'; btn.dataset.use = x.id;
        btn.textContent = 'Practise again →'; li.append(btn);
      }
      $('history').append(li);
    }
  }

  // Tab navigation never starts a take or activates a device. The prompt and clock are the only aids during a take.
  function running() { return phase === 'preparing' || phase === 'speaking' || phase === 'finishing'; }
  function changePanel(id, scroll) {
    if (running()) return;
    panel = panels.some(p => p.id === id) ? id : 'studio';
    if (panel !== 'studio') { stopDevices(); player.pause(); }
    panels.forEach(section => { section.hidden = section.id !== panel; });
    tabs.forEach(tab => {
      if (tab.hash === '#' + panel) tab.setAttribute('aria-current','page');
      else tab.removeAttribute('aria-current');
    });
    if (panel === 'history') showHistory();
    if (panel === 'studio') updateSetup();
    if (scroll) room.scrollIntoView({behavior:'instant', block:'start'});
  }
  function go(id) {
    if (running()) return;
    if (location.hash !== '#' + id) window.history.replaceState(null, '', '#' + id);
    changePanel(id, true);
  }
  function setPhase(name) {
    phase = room.dataset.phase = name;
    const inSetup = name === 'idle', reviewing = name === 'review';
    $('setup').hidden = $('map').hidden = $('devices').hidden = !inSetup;
    $('review').hidden = $('after').hidden = !reviewing;
    $('run').hidden = inSetup || reviewing;
    $('skip').hidden = name !== 'preparing' || limit() !== 120;
    $('cancel').hidden = name !== 'preparing';
    $('stop').hidden = name !== 'speaking';
    $('caption').hidden = reviewing && !$('caption').classList.contains('is-error');
  }
  function configure(q) {
    if (running()) return;
    if (q) { selected = q; $('pool').value = 'picked'; }
    resetTake(); go('studio'); $('start').focus({preventScroll:true});
  }
  room.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]'), pick = event.target.closest('[data-use]');
    if (link) {
      event.preventDefault(); go(link.hash.slice(1));
      const target = link.dataset.example ? $('story-' + link.dataset.example) : link.hasAttribute('data-sources') ? $('sources') : null;
      if (target) { target.focus({preventScroll:true}); target.scrollIntoView({block:'center',behavior:'instant'}); }
    } else if (pick) {
      if (pick.hasAttribute('data-short')) room.querySelector('input[value="120"]').checked = true;
      configure(lookup.get(pick.dataset.use));
    }
    else if (event.target.closest('.vp-save')) bookmark(event.target.closest('[data-q]').dataset.q);
  });
  window.addEventListener('hashchange', () => changePanel(location.hash.slice(1), true));
  $('pool').onchange = () => {
    selected = null; updateSetup();
    if ($('pool').value === 'custom') $('custom').focus();
  };
  $('find').oninput = filterQuestions;
  $('custom').oninput = updateSetup;
  for (const field of ['topic','type','filter']) $(field).onchange = filterQuestions;
  $('reset').onclick = () => {
    $('find').value = ''; $('topic').value = $('type').value = $('filter').value = 'all'; filterQuestions();
  };
  $('mock').onclick = () => {
    room.querySelector('input[value="180"]').checked = true; $('pool').value = 'all'; selected = null; configure(null);
  };
  all('input[name="vp-limit"]').forEach(el => { el.onchange = updateSetup; });
  $('clear').onclick = () => {
    if (!window.confirm('Clear practice times and self-checks in this browser? Your saved questions will stay.')) return;
    history = []; counts = {}; total = 0; store(); showHistory();
  };

  // A level meter, not speech recognition. There is no audio output from this graph.
  const lights = all('.vp-level i');
  function meter(input) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      audio = new Audio();
      const analyser = audio.createAnalyser(); analyser.fftSize = 1024;
      const samples = new Float32Array(analyser.fftSize);
      audio.createMediaStreamSource(input).connect(analyser);
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      let last = 0;
      function paint(t) {
        if (!audio || input !== stream) return;
        animation = requestAnimationFrame(paint);
        if (t - last < 65 || audio.state !== 'running') return;
        last = t; analyser.getFloatTimeDomainData(samples);
        let power = 0;
        for (const v of samples) power += v*v;
        const level = Math.sqrt(power / samples.length);
        const bars = Math.round(Math.min(1, Math.sqrt(level * 6)) * lights.length);
        lights.forEach((el,i) => el.classList.toggle('vp-lit', i < bars));
        if (phase !== 'speaking') return;
        const stats = current.audio, now = performance.now();
        stats.measured = true;
        if (level >= .012) {
          if (!stats.first) stats.first = now;
          if (stats.last) stats.gap = Math.max(stats.gap, now - stats.last);
          stats.last = now;
        }
      }
      animation = requestAnimationFrame(paint);
    } catch (_) { /* Meter support is optional; the recorder still works. */ }
  }
  function message(text, error = false) {
    $('device-msg').textContent = text;
    $('caption').classList.toggle('is-error', error);
    $('caption').hidden = phase === 'review' && !error;
  }
  function devicesUI() {
    if (device) room.dataset.device = device; else delete room.dataset.device;
    $('camera').textContent = device === 'video' ? 'Camera on' : 'Camera off';
    $('mic').textContent = stream ? 'Mic on' : 'Mic off';
    $('enable').hidden = $('audio').hidden = waiting || !!stream;
    $('disable').hidden = !waiting && !stream;
    $('disable').lastChild.textContent = waiting ? 'Cancel request' : 'Turn off';
    updateSetup();
  }
  function stopDevices() {
    ++request; waiting = false;
    cancelAnimationFrame(animation);
    if (audio) { audio.close().catch(() => {}); audio = null; }
    lights.forEach(el => el.classList.remove('vp-lit'));
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null; device = ''; live.srcObject = null; live.hidden = true;
    devicesUI();
    if (phase === 'idle') message('Camera and mic are optional. Recordings stay on this device.');
  }
  async function enable(type) {
    if (waiting || stream || phase !== 'idle') return false;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      message('Recording needs a supported browser on a secure page. You can still use the timer.',true); return false;
    }
    const seq = ++request;
    waiting = true; devicesUI(); message('Allow access in your browser. You can cancel and use the timer.');
    try {
      const input = await navigator.mediaDevices.getUserMedia({audio: true, video: type === 'video' &&
        {facingMode:'user', width:{ideal:1280}, height:{ideal:720}}});
      if (seq !== request || phase !== 'idle' || panel !== 'studio') {
        input.getTracks().forEach(t => t.stop()); return false;
      }
      stream = input; device = type; waiting = false;
      if (!input.getAudioTracks().length || (type === 'video' && !input.getVideoTracks().length)) throw new Error('Missing input');
      if (type === 'video') {
        live.srcObject = input; live.hidden = false; live.muted = true;
        live.play().catch(() => { if (input === stream && phase === 'idle') message('Preview blocked. Check browser access, then try again.',true); });
      }
      meter(stream);
      input.getTracks().forEach(t => t.addEventListener('ended', () => {
        if (input !== stream) return;
        if (phase === 'speaking') finish('Input disconnected. Check the clip before practising again.');
        else { resetTake(); message('Input disconnected. Reconnect it or practise with the timer.',true); }
      }));
      devicesUI();
      message('Preview only. Speak to check the mic level. Recording starts after preparation.');
      return true;
    } catch (err) {
      if (seq !== request) return false;
      stopDevices();
      const why = err.name === 'NotAllowedError' ? 'Access blocked. Check this site’s camera and microphone permissions.' :
        err.name === 'NotReadableError' ? 'Device busy. Close other apps using it and try again.' : 'Device unavailable. Check your input settings.';
      message(why + ' The timer still works.',true); return false;
    }
  }
  $('enable').onclick = () => enable('video');
  $('audio').onclick = () => enable('audio');
  $('disable').onclick = stopDevices;

  function clearClip() {
    player.pause(); player.removeAttribute('src'); player.load(); player.hidden = true;
    $('download').removeAttribute('href'); $('clip').hidden = true;
    if (clip) URL.revokeObjectURL(clip);
    clip = '';
  }
  function record(take) {
    const video = device === 'video';
    const types = video ? ['video/webm;codecs=vp8,opus','video/webm','video/mp4'] : ['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg'];
    const mimeType = types.find(t => MediaRecorder.isTypeSupported?.(t));
    const rec = new MediaRecorder(stream,mimeType ? {mimeType} : {}), parts = [];
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    rec.onerror = () => {
      if (rec !== recorder) return;
      take.error = 'Recording interrupted. Check your device before trying again.';
      if (phase === 'speaking') finish(take.error);
    };
    rec.onstop = () => {
      if (recorder !== rec || take !== current) return;
      recorder = null;
      if (phase === 'speaking') { finish('Recording stopped unexpectedly.'); return; }
      if (parts.length) {
        const type = parts[0].type || rec.mimeType || types[1];
        clip = URL.createObjectURL(new Blob(parts,{type}));
        const extension = type.includes('mp4') ? (video ? 'mp4' : 'm4a') : type.includes('ogg') ? 'ogg' : 'webm';
        player.classList.toggle('vp-sound',!video);
        player.src = clip; player.hidden = false;
        $('download').href = clip;
        $('download').download = `practice-${take.at}.${extension}`;
        $('clip').hidden = false;
      } else take.error = 'The recorder produced no data. Try a short device check.';
      review(take);
    };
    rec.start(1000); recorder = rec;
  }
  $('discard').onclick = () => {
    clearClip(); $('noclip').hidden = false; message('Recording discarded. Your self-check is still available.');
    $('caption').hidden = false;
  };

  function resetTake() {
    clearInterval(tick); current = null;
    setPhase('idle'); stopDevices(); clearClip();
    $('noclip').hidden = true; $('words').value = ''; $('rate').textContent = '';
    $('words').closest('details').open = false;
    checks.forEach(input => { input.checked = false; });
  }
  function start(q) {
    if (running() || waiting || !q || !q.text) return;
    clearClip(); $('noclip').hidden = true; prevDraw = q.id;
    current = {prompt:q, limit:limit(), device, audio:{gap:0}};
    $('question').textContent = q.text;
    setPhase('preparing');
    $('phase').textContent = 'Prepare · 30 seconds';
    $('signal').textContent = stream ? 'Recording starts automatically at zero.' : 'Start speaking at zero. Timer only.';
    $('run').classList.remove('is-ending');
    message(stream ? 'Preview only. Recording has not started.' : 'Timer only. The camera and microphone are off.');
    deadline = performance.now() + 30000;
    display(); tick = setInterval(display,100);
    room.scrollIntoView({block:'start',behavior:'instant'}); $('question').focus({preventScroll:true});
  }
  function speak() {
    if (phase !== 'preparing') return;
    setPhase('speaking');
    if (stream) {
      try { record(current); }
      catch (_) {
        current.error = 'Recording could not start. This take uses the timer only.'; current.device = ''; stopDevices();
      }
    }
    $('phase').textContent = recorder ? 'Recording · Go' : 'Speak now · Timer only';
    if (recorder) $('camera').textContent = device === 'video' ? 'Recording' : 'Recording audio';
    message(current.error || (recorder ? 'Recording on this device. Finish when your answer is complete.' : 'Timer only. The camera and microphone are off.'),!!current.error);
    startTime = performance.now(); deadline = startTime + current.limit * 1000;
    $('signal').textContent = recorder ? 'One continuous take. You can finish early.' : 'The timer is running. You can finish early.';
    $('stop').focus({preventScroll:true}); display();
  }
  function display() {
    const remaining = Math.max(0,deadline - performance.now());
    const secs = Math.ceil(remaining/1000), reading = phase === 'preparing';
    if (secs === 0) { if (reading) speak(); else finish(); return; }
    const time = clock(secs);
    if ($('clock').textContent !== time) $('clock').textContent = time;
    const duration = (reading ? 30 : current.limit) * 1000;
    $('progress').style.width = (100 * remaining / duration) + '%';
    if (!reading && secs <= 15 && !$('run').classList.contains('is-ending')) {
      $('run').classList.add('is-ending'); $('signal').textContent = '15 seconds left.';
    }
  }
  function finish(error = '') {
    if (phase !== 'speaking') return;
    clearInterval(tick); setPhase('finishing');
    current.elapsed = Math.min(current.limit,Math.max(1,Math.round((performance.now()-startTime)/1000)));
    current.at = Date.now(); current.error = error || current.error;
    $('phase').textContent = 'Finishing'; $('signal').textContent = 'Preparing your review…';
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    stopDevices();
    if (!recorder) review(current);
  }

  function audioFeedback(stats) {
    if (!stats.measured) return 'Listen for a clear first sentence and a natural pause before the ending.';
    if (!stats.first) return 'The microphone level stayed very low. Check that your voice is audible before the next take.';
    const wait = (stats.first - startTime)/1000, gap = stats.gap/1000;
    return `First audible sound: ${wait.toFixed(1)} s. ` + (gap >= 2 ? `Longest quiet gap between sounds: about ${gap.toFixed(1)} s.` :
      'No quiet stretch of two seconds between sounds.') + ' These are mic levels, not a speech score.';
  }
  function review(take) {
    if (phase !== 'finishing' || take !== current) return;
    setPhase('review');
    const q = take.prompt, duration = clock(take.elapsed), cap = clock(take.limit);
    $('summary').textContent = `Take ${total+1} · ${duration} of ${cap}`;
    $('reviewed').textContent = q.text;
    $('origin').textContent = q.origin;
    $('tip').textContent = q.tip;
    const recall = q.row?.querySelector('a[data-example]');
    $('recall').hidden = !recall;
    if (recall) {
      $('recall').textContent = recall.textContent.trim() + ' →';
      $('recall').dataset.example = recall.dataset.example;
    }
    $('result').textContent = take.elapsed >= take.limit ? 'Time limit reached. Did you finish your last sentence?' :
      `You finished with ${clock(take.limit-take.elapsed)} left. A complete answer can end early.`;
    $('elapsed').textContent = duration; $('noclip').hidden = !!clip && take.device === 'video';
    $('audio-check').textContent = take.device ? audioFeedback(take.audio) : 'Timer only. Did you pause before the key point and leave enough time for the ending?';
    if (take.error) message(take.error,true);
    $('mark').textContent = 'Not rated'; $('next').textContent = '';
    total++;
    if (lookup.has(q.id)) counts[q.id] = (counts[q.id] || 0) + 1;
    take.entry = {at:take.at, id:q.id, elapsed:take.elapsed, limit:take.limit, marks:null};
    history.unshift(take.entry); history.length = Math.min(history.length,logLimit);
    store(); $('reviewed').focus({preventScroll:true});
    room.scrollIntoView({block:'start',behavior:'instant'});
  }
  function assess() {
    const missed = checks.findIndex(c => !c.checked), n = checks.filter(c => c.checked).length;
    $('mark').textContent = `${n} / ${checks.length} self-checks`;
    const suggestions = [
      'Next take: skip the introduction and answer the exact question first.',
      'Next take: choose one scene, one decision and a detail a listener can picture.',
      'Next take: separate your action from the team’s work. Explain the reason for your choice.',
      'Next take: replace an acronym with a plain description of what it measures or does.',
      'Next take: shorten the background and keep time for a final sentence about the outcome.'
    ];
    $('next').textContent = missed < 0 ? 'Try an unfamiliar question and aim for the same clarity.' : suggestions[missed];
    current.entry.marks = n; store();
  }
  $('checks').onchange = assess;
  $('words').oninput = () => {
    const text = $('words').value.trim(), n = text ? text.split(/\s+/).length : 0;
    const fillers = (text.match(/\b(?:um+|uh+|erm+|er+)\b/gi) || []).length;
    $('rate').textContent = n ? `${n} words · About ${Math.round(60*n/current.elapsed)} words/min · ${fillers} possible fillers (um, uh, erm, er).` : '';
  };
  $('start').onclick = () => start(choose());
  $('skip').onclick = speak;
  $('stop').onclick = () => finish();
  $('cancel').onclick = () => { resetTake(); $('start').focus({preventScroll:true}); };
  $('save-q').onclick = () => bookmark(current.prompt.id);
  $('back').onclick = () => { resetTake(); $('start').focus({preventScroll:true}); };
  async function another(repeat) {
    if (phase !== 'review') return;
    const previous = current;
    if (!repeat && ['custom','picked'].includes($('pool').value)) { selected = null; $('pool').value = 'all'; }
    resetTake();
    if (previous.device && !await enable(previous.device)) return;
    start(repeat ? previous.prompt : choose());
  }
  $('retry').onclick = () => another(true);
  $('another').onclick = () => another(false);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (phase === 'speaking') finish('The tab was hidden, so the take ended early.');
    else if (phase === 'preparing') { resetTake(); message('Preparation cancelled when you left the tab. Start again when ready.'); }
    else if (phase === 'idle') stopDevices();
    else if (phase === 'review') player.pause();
  });
  window.addEventListener('pagehide', () => {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = null; resetTake(); $('custom').value = '';
  });
  restore(); paintProgress(); updateSetup();
  changePanel(location.hash.slice(1),false);
})();
