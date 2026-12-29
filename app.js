'use strict';
const KEY = 'workouts-v1', $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = s => new Date(s + 'T12:00:00');
const addDays = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
const monday = s => addDays(s, -((day(s).getDay() + 6) % 7));
const nice = s => day(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const clamp = (v, a, b, d) => { const n = Math.round(num(v) ?? d); return Math.min(b, Math.max(a, n)); };
const fresh = () => ({ v: 1, unit: 'lb', start: null, flare: false, program: clone(DEFAULT_PROGRAM), log: [], active: null });

function clean(d) { // validates saved or imported data
  if (!d || typeof d !== 'object' || !Array.isArray(d.program) || !Array.isArray(d.log)) throw Error('bad file');
  const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(day(s));
  const ex = e => ({ name: String(e.name || 'Exercise').slice(0, 60), sets: clamp(e.sets, 1, 10, 3), lo: clamp(e.lo, 1, 100, 8), hi: clamp(e.hi, 1, 100, 12), rest: clamp(e.rest, 0, 600, 90),
    bw: !!e.bw, assist: !!e.assist, back: !!e.back, side: !!e.side });
  const set = s => ({ w: s.w === '' || s.w == null ? '' : num(s.w) ?? '', r: s.r === '' || s.r == null ? '' : num(s.r) ?? '', done: !!s.done });
  const note = v => typeof v === 'string' ? v.slice(0, 1000) : '';
  const work = l => ({ id: String(l.id), type: 'lift', date: l.date, dayId: String(l.dayId), name: String(l.name), focus: String(l.focus || ''), week: clamp(l.week, 1, 12, 1), note: note(l.note),
    warm: Array.isArray(l.warm) ? l.warm.map(Boolean) : [], ex: (l.ex || []).map(e => ({ ...ex(e), helped: !!e.helped, skipped: !!e.skipped, note: note(e.note), s: (e.s || []).map(set) })) });
  const entry = l => l.type === 'cardio' ? { id: String(l.id), type: 'cardio', date: l.date, kind: l.kind === 'Run' ? 'Run' : 'Bike', min: num(l.min) || 0, dist: num(l.dist), note: note(l.note) } : work(l);
  return { v: 1, unit: d.unit === 'kg' ? 'kg' : 'lb', start: isDate(d.start) ? d.start : null, flare: !!d.flare,
    program: d.program.map((p, i) => ({ id: String(p.id || 'd' + (i + 1)), name: String(p.name), focus: String(p.focus || ''), dow: clamp(p.dow, 0, 6, 1), ex: (p.ex || []).map(ex) })),
    log: d.log.filter(l => l && isDate(l.date)).map(entry), active: d.active && isDate(d.active.date) ? work(d.active) : null };
}
let S = fresh(), broken = false;
try { const raw = localStorage.getItem(KEY); if (raw) S = clean(JSON.parse(raw)); }
catch { broken = true; try { localStorage.setItem(KEY + '-damaged', localStorage.getItem(KEY)); } catch {} }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('Could not save. Your phone may be out of storage.'); } }

let tab = 'today', view = null, pick = null, endAt = 0, beeped = true, audio, lock;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2600); }

/* ---------- program logic ---------- */
const rawWeek = () => S.start ? Math.floor(Math.round((day(monday(iso())) - day(S.start)) / 864e5) / 7) + 1 : 1;
const week = () => Math.min(12, Math.max(1, rawWeek()));
const setsFor = (n, w) => w <= 2 ? Math.min(n, 2) : w === 7 ? Math.ceil(n / 2) : n;
function effort(w) {
  if (w <= 2) return 'Two sets per exercise. Stop 3-4 reps before failure.';
  if (w <= 6) return 'Full sets. Stop about 2 reps before failure.';
  if (w === 7) return 'Recovery week. Half the sets, same weights, nothing hard.';
  return 'Full sets. Stop 1-2 reps before failure. The last set on machines can go to failure.';
}
const lifts = () => S.log.filter(l => l.type === 'lift').sort((a, b) => a.date.localeCompare(b.date) || Number(a.id) - Number(b.id));
const doneSets = e => e.s.filter(s => s.done);
function last(name) { const a = lifts(); for (let i = a.length - 1; i >= 0; i--) for (const e of a[i].ex) if (e.name === name && doneSets(e).length) return { e, date: a[i].date, name: a[i].name }; return null; }
function nextDay() { const a = lifts(), l = a[a.length - 1]; const i = l ? S.program.findIndex(p => p.id === l.dayId) : -1; return S.program[(i + 1) % S.program.length]; }
const wt = (e, w) => w === '' || w == null ? (e.bw ? 'bodyweight' : 'no weight') : e.bw ? (w < 0 ? `${-w} ${S.unit} help` : w > 0 ? `+${w} ${S.unit}` : 'bodyweight') : `${w} ${S.unit}`;
const show = (e, s) => `${wt(e, s.w)} × ${s.r}`;
function advice(e, w) {
  const l = last(e.name); if (!l) return e.back ? 'First time: start light and keep 2+ reps in reserve.' 
    : e.assist ? `First time: if you can't get ${e.lo} clean reps, use assistance.` : 'First time: pick a weight you could do a few extra reps with.';
  if (w === 7) return 'Recovery week: keep the same weight.';
  const d = doneSets(l.e), full = d.length >= Math.min(2, e.sets) && d.length === l.e.s.length && d.every(s => s.r >= e.hi);
  if (full) return l.e.helped ? 'You hit the top on every set. Use a little less help.' : 'You hit the top on every set. Go up by the smallest jump.';
  return `Keep the weight and add reps until every set reaches ${e.hi}.`;
}
function begin(id) {
  const p = S.program.find(d => d.id === id), w = week();
  if (!S.start) S.start = monday(iso());
  S.active = { id: String(Date.now()), type: 'lift', date: iso(), dayId: p.id, name: p.name, focus: p.focus, week: w, note: '', warm: WARMUP.map(() => false),
    ex: p.ex.map(e => { const l = last(e.name), ls = l ? doneSets(l.e) : [];
      return { ...clone(e), helped: !!l?.e.helped, skipped: S.flare && !!e.back, note: '', s: Array.from({ length: setsFor(e.sets, w) }, (_, i) => ({ w: (ls[i] || ls[ls.length - 1])?.w ?? '', r: '', done: false })) }; }) };
  save(); view = 'workout'; draw(true); awake();
}

/* ---------- screens ---------- */
const btn = (a, t, c = '', x = '') => `<button type="button" class="${c}" data-a="${a}" ${x}>${t}</button>`;
function today() {
  const w = week(), t = iso(), dow = day(t).getDay(), m = monday(t), n = nextDay(), c = CARDIO[dow];
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const plan = d => S.program.some(p => p.dow === d) ? 'Lift' : CARDIO[d]?.[0] || 'Rest';
  const strip = names.map((x, i) => { const dt = addDays(m, i), did = S.log.filter(l => l.date === dt);
    return `<div class="${dt === t ? 'now ' : ''}${did.length ? 'done' : ''}">${x}<b>${did.length ? '✓ ' + (did[0].type === 'lift' ? 'Lift' : did[0].kind) : plan((i + 1) % 7)}</b></div>`; }).join('');
  const over = rawWeek() > 12;
  return `<h1>${nice(t)}</h1><p class="mut">Week ${w} of 12</p><div class="week">${strip}</div>
  ${broken ? '<div class="tip warn">Saved data could not be read, so the app started fresh. A copy of the damaged data was kept.</div>' : ''}
  ${over ? `<div class="card"><h3>You finished the 12 weeks</h3><p class="mut">Start again at week 1 with your current weights.</p>${btn('restart', 'Start a new 12 weeks', 'pri wide')}</div>` : ''}
  ${S.active ? `<div class="card"><h3>${esc(S.active.name)} is in progress</h3><p class="mut">${esc(S.active.focus)}, started ${nice(S.active.date)}</p>${btn('resume', 'Continue workout', 'pri wide')}</div>`
    : `<div class="card"><p class="mut sm">Next lift</p><h3>${esc(n.name)}: ${esc(n.focus)}</h3><p class="mut sm">${n.ex.map(e => esc(e.name)).join(', ')}</p>
    <div class="tip">${effort(w)}</div>${btn('begin', `Start ${esc(n.name)}`, 'pri wide', `data-id="${esc(n.id)}"`)}
    <div class="row" style="margin-top:8px">${S.program.filter(p => p !== n).map(p => btn('begin', `${esc(p.name)} instead`, 'txt grow', `data-id="${esc(p.id)}"`)).join('')}</div></div>`}
  <div class="card"><h3>Log cardio</h3><p class="mut sm">${c ? `Today: ${c[0]}, ${c[1]}` : 'Twice a week: one bike, one run.'}</p>
    <form id="cardio" class="grid2" style="margin-top:10px"><label>Type<select name="kind"><option>Bike</option><option ${dow === 6 ? 'selected' : ''}>Run</option></select></label>
    <label>Minutes<input name="min" inputmode="decimal" autocomplete="off"></label><label>Distance (${S.unit === 'kg' ? 'km' : 'miles'}), optional<input name="dist" inputmode="decimal" autocomplete="off"></label><label>Note, optional<input name="note" maxlength="1000" autocomplete="off"></label>
    <button class="pri" style="grid-column:1/-1">Save</button></form></div>
  <div class="card"><label class="check"><input type="checkbox" data-c="flare" ${S.flare ? 'checked' : ''}>My back is flaring up</label>
    <p class="mut sm">Skips Romanian deadlifts and back extensions in new workouts. Turn it off when it settles, and restart those lighter.</p>
    ${S.flare ? '<div class="tip warn">Get emergency care for new leg weakness, numbness around the groin, or loss of bladder or bowel control.</div>' : ''}</div>`;
}
function workout() {
  const a = S.active;
  return `<div class="row"><h1 class="grow">${esc(a.name)}</h1>${btn('home', 'Close', 'txt')}</div><p class="mut">${esc(a.focus)}. Week ${a.week}.</p><div class="tip">${effort(a.week)}</div>
  <details class="card" style="padding:4px 16px" ${a.warm.every(Boolean) || a.ex.some(e => doneSets(e).length) ? '' : 'open'}><summary>Warm-up, about 8 min</summary>${WARMUP.map((x, i) => `<label class="check"><input type="checkbox" data-c="warm" data-i="${i}" ${a.warm[i] ? 'checked' : ''}><span>${x[0]} <span class="mut sm">${x[1]}</span></span></label>`).join('')}</details>
  ${a.ex.map((e, i) => exCard(e, i, a.week)).join('')}
  <section class="card"><label>Workout note<textarea rows="3" maxlength="1000" data-n="all" placeholder="Energy, sleep, how your back felt">${esc(a.note)}</textarea></label></section>
  ${btn('finish', 'Finish workout', 'pri wide')}${btn('discard', 'Discard workout', 'txt bad wide')}`;
}
function exCard(e, i, w) {
  const l = last(e.name);
  if (e.skipped) return `<section class="card"><div class="row"><div class="grow"><h3>${esc(e.name)}</h3><p class="mut sm">Skipped today</p></div>${btn('skip', 'Do it', '', `data-i="${i}"`)}</div></section>`;
  return `<section class="card" id="ex${i}"><div class="row"><div class="grow"><h3>${esc(e.name)}</h3><p class="mut sm">${e.s.length} × ${e.lo}-${e.hi}${e.side ? ' per side' : ''}</p></div>${btn('skip', 'Skip', 'txt', `data-i="${i}"`)}</div>
  ${l ? `<div class="last"><p class="mut sm">Last time: ${nice(l.date)}, ${esc(l.name)}</p><p class="num"><b>${doneSets(l.e).map(s => show(l.e, s)).join('<br>')}</b></p>${l.e.note ? `<p class="sm note">${esc(l.e.note)}</p>` : ''}</div>` : ''}<div class="tip">${advice(e, w)}</div>
  ${e.assist ? `<label class="check"><input type="checkbox" data-c="helped" data-i="${i}" ${e.helped ? 'checked' : ''}>Using assistance (band or machine)</label>` : ''}
  <div class="set"><span></span><span class="hd">${e.helped ? 'Help' : e.bw ? 'Added' : 'Weight'} (${S.unit})</span><span class="hd">Reps</span><span class="hd">Done</span></div>
  ${e.s.map((s, j) => `<div class="set"><span class="mut num">${j + 1}</span><input inputmode="decimal" autocomplete="off" aria-label="${esc(e.name)} set ${j + 1} weight" data-f="w" data-i="${i}" data-j="${j}" value="${s.w === '' ? '' : Math.abs(s.w)}" placeholder="${e.bw ? 0 : '–'}">
  <input inputmode="numeric" autocomplete="off" aria-label="${esc(e.name)} set ${j + 1} reps" data-f="r" data-i="${i}" data-j="${j}" value="${s.r}" placeholder="${e.lo}-${e.hi}">
  <button type="button" class="chk" data-a="done" data-i="${i}" data-j="${j}" aria-pressed="${s.done}" aria-label="${esc(e.name)} set ${j + 1} done">✓</button></div>`).join('')}
  <div class="row">${btn('addset', 'Add set', 'txt', `data-i="${i}"`)}${e.s.length > 1 ? btn('rmset', 'Remove set', 'txt', `data-i="${i}"`) : ''}</div>
  <label>Note<textarea rows="1" maxlength="1000" data-n="${i}" placeholder="Seat height, how it felt">${esc(e.note)}</textarea></label></section>`;
}
function history() {
  const a = [...S.log].sort((x, y) => y.date.localeCompare(x.date) || Number(y.id) - Number(x.id));
  return `<h1>History</h1>${a.length ? `<div class="card list">${a.map(l => l.type === 'cardio'
    ? `<div class="item"><span class="grow"><b>${l.kind}</b><br><span class="mut sm">${nice(l.date)}, ${l.min} min${l.dist ? `, ${l.dist} ${S.unit === 'kg' ? 'km' : 'mi'}` : ''}</span>${l.note ? `<br><span class="sm note">${esc(l.note)}</span>` : ''}</span>${btn('del', 'Delete', 'txt bad', `data-id="${esc(l.id)}"`)}</div>`
    : `<details><summary><span>${esc(l.name)}: ${esc(l.focus)}<br><span class="mut sm">${nice(l.date)}, ${l.ex.reduce((n, e) => n + doneSets(e).length, 0)} sets</span></span></summary>
      ${l.ex.filter(e => doneSets(e).length || e.note).map(e => `<p class="sm"><b>${esc(e.name)}</b><br><span class="num mut">${doneSets(e).map(s => show(e, s)).join(', ')}</span>${e.note ? `<br><span class="note">${esc(e.note)}</span>` : ''}</p>`).join('')}<label>Workout note<textarea rows="2" maxlength="1000" data-h="${esc(l.id)}" placeholder="Add how you felt the next day">${esc(l.note)}</textarea></label>${btn('del', 'Delete workout', 'txt bad', `data-id="${esc(l.id)}"`)}</details>`).join('')}</div>`
    : '<div class="card"><p>Nothing logged yet. Finished workouts and cardio show up here.</p></div>'}`;
}
function points(name) {
  const out = [];
  for (const l of lifts()) { const s = l.ex.filter(e => e.name === name).flatMap(doneSets); if (!s.length) continue;
    const e = l.ex.find(x => x.name === name), best = e.bw ? s.reduce((a, b) => (b.w < 0) !== (a.w < 0) ? (a.w < 0 ? b : a) : b.r > a.r ? b : a) : s.reduce((a, b) => (b.w || 0) > (a.w || 0) || (b.w || 0) === (a.w || 0) && b.r > a.r ? b : a);
    out.push({ date: l.date, y: e.bw ? best.r : best.w || 0, bw: e.bw, help: best.w < 0, label: show(e, best) }); }
  return out.some(x => !x.help) ? out.filter(x => !x.help) : out; // unassisted sets always outrank assisted ones
}
function progress() {
  const names = [...new Set(lifts().flatMap(l => l.ex.filter(e => doneSets(e).length).map(e => e.name)))].sort();
  if (!names.length) return '<h1>Progress</h1><div class="card"><p>Finish a workout to see your bests and a chart for each exercise.</p></div>';
  if (!names.includes(pick)) pick = names[0];
  const p = points(pick), bw = p[p.length - 1].bw, best = p.reduce((a, b) => b.y > a.y ? b : a);
  return `<h1>Progress</h1><label style="margin-top:14px">Exercise<select data-c="pick">${names.map(n => `<option ${n === pick ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
  <div class="card"><p class="mut sm">Personal best</p><p class="num" style="font-size:26px;font-weight:700">${best.label}</p><p class="mut sm">${nice(best.date)}</p></div>
  <div class="card"><h3>${bw ? 'Most reps in a set' : `Heaviest set (${S.unit})`}</h3>${p.length > 1 ? chart(p) : '<p class="mut">The chart starts after your second session.</p>'}</div>
  <div class="card"><table><thead><tr><th>Date</th><th>Best set</th></tr></thead><tbody>${[...p].reverse().map(x => `<tr><td>${nice(x.date)}</td><td class="num">${x.label}</td></tr>`).join('')}</tbody></table></div>`;
}
function chart(p) {
  const W = 330, H = 180, L = 38, R = 14, T = 14, B = 26, t = p.map(x => +day(x.date)), t0 = t[0], t1 = t[t.length - 1];
  let lo = Math.min(...p.map(x => x.y)), hi = Math.max(...p.map(x => x.y)); const pad = Math.max(1, (hi - lo) * .2); lo = Math.max(0, Math.floor(lo - pad)); hi = Math.ceil(hi + pad);
  const x = i => t1 === t0 ? L + (W - L - R) * i / (p.length - 1) : L + (W - L - R) * (t[i] - t0) / (t1 - t0), y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const short = s => day(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), n = p.length - 1;
  return `<p id="read" class="sm num mut" aria-live="polite">${short(p[n].date)}: ${p[n].label}</p><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Best set over time. The table below lists every value.">
  ${[lo, (lo + hi) / 2, hi].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${+v.toFixed(1)}</text>`).join('')}
  <polyline points="${p.map((q, i) => `${x(i)},${y(q.y)}`).join(' ')}" fill="none" stroke="var(--acc)" stroke-width="2" stroke-linejoin="round"/>
  ${p.map((q, i) => `<circle cx="${x(i)}" cy="${y(q.y)}" r="4" fill="var(--acc)" stroke="var(--card)" stroke-width="2"/><circle cx="${x(i)}" cy="${y(q.y)}" r="16" fill="transparent" data-a="point" data-t="${esc(`${short(q.date)}: ${q.label}`)}"/>`).join('')}
  <text x="${L}" y="${H - 6}">${short(p[0].date)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${short(p[n].date)}</text></svg>`;
}
function program() {
  return `<h1>Program</h1><p class="mut">Changes apply to your next workout.</p>${S.program.map((d, k) => `<h2>${esc(d.name)}: ${esc(d.focus)}</h2><div class="card list" style="padding:4px 16px">
  ${d.ex.map((e, i) => `<details><summary><span class="grow">${esc(e.name)}<br><span class="mut sm">${e.sets} × ${e.lo}-${e.hi}${e.side ? ' per side' : ''}, rest ${e.rest} sec</span></span></summary>
    <label>Name<input data-p="name" data-k="${k}" data-i="${i}" value="${esc(e.name)}" maxlength="60"></label>
    <div class="grid2" style="margin-top:8px">${[['sets', 'Sets'], ['rest', 'Rest (sec)'], ['lo', 'Lowest reps'], ['hi', 'Highest reps']].map(([f, t]) => `<label>${t}<input inputmode="numeric" data-p="${f}" data-k="${k}" data-i="${i}" value="${e[f]}"></label>`).join('')}</div>
    <label class="check"><input type="checkbox" data-p="bw" data-k="${k}" data-i="${i}" ${e.bw ? 'checked' : ''}>Bodyweight exercise</label>
    <label class="check"><input type="checkbox" data-p="back" data-k="${k}" data-i="${i}" ${e.back ? 'checked' : ''}>Skip when my back flares up</label>
    <div class="row">${i ? btn('up', 'Move up', '', `data-k="${k}" data-i="${i}"`) : ''}${btn('rmex', 'Remove', 'bad', `data-k="${k}" data-i="${i}"`)}</div><div style="height:12px"></div></details>`).join('')}
  ${btn('addex', 'Add exercise', 'txt', `data-k="${k}"`)}</div>`).join('')}
  <h2>Settings</h2><div class="card"><div class="grid2"><label>Units<select data-c="unit"><option value="lb" ${S.unit === 'lb' ? 'selected' : ''}>Pounds</option><option value="kg" ${S.unit === 'kg' ? 'selected' : ''}>Kilograms</option></select></label>
  <label>Current week<select data-c="week">${Array.from({ length: 12 }, (_, i) => `<option ${week() === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label></div></div>
  <div class="card"><h3>Backup</h3><p class="mut sm">Your workouts are stored only on this device. Save a backup now and then, for example to iCloud Drive.</p>
  <div class="grid2" style="margin-top:10px">${btn('export', 'Save backup', 'pri')}${btn('import', 'Restore backup')}</div><input id="file" type="file" accept=".json,application/json" hidden></div>`;
}
function draw(top) {
  if (view === 'workout' && !S.active) view = null;
  $('#app').innerHTML = view === 'workout' ? workout() : { today, history, progress, program }[tab]();
  $('#tabs').innerHTML = [['today', 'Today'], ['history', 'History'], ['progress', 'Progress'], ['program', 'Program']].map(([k, t]) => btn('tab', t, '', `data-id="${k}" ${tab === k ? 'aria-current="page"' : ''}`)).join('');
  if (top) scrollTo(0, 0);
}

/* ---------- rest timer ---------- */
function rest(sec) { if (!sec) return; endAt = Date.now() + sec * 1000; beeped = false; tick(); }
function tick() {
  const e = $('#timer'); if (!endAt) { e.hidden = true; return; }
  const s = Math.ceil((endAt - Date.now()) / 1000);
  if (s < -60) { endAt = 0; e.hidden = true; return; }
  if (!e.firstChild) e.innerHTML = `<b></b>${btn('plus', '+30 sec')}${btn('stop', 'Skip')}`;
  e.hidden = false; e.classList.toggle('over', s <= 0);
  e.querySelector('b').textContent = s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Go';
  if (s <= 0 && !beeped) { beeped = true; beep(); }
}
function unlock() { try { audio ||= new (window.AudioContext || webkitAudioContext)(); audio.resume(); } catch {} }
function beep() { try { [0, .25].forEach(d => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.value = .25; o.connect(g).connect(audio.destination); o.start(audio.currentTime + d); o.stop(audio.currentTime + d + .15); }); } catch {} }
async function awake() { try { if (S.active && view === 'workout' && document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen'); } catch {} }
const sleep = () => { try { lock?.release(); } catch {} lock = null; };
setInterval(tick, 250);
document.addEventListener('visibilitychange', () => { tick(); awake(); if (document.visibilityState === 'visible' && view !== 'workout' && tab === 'today' && !document.activeElement?.matches('input,select')) draw(); });

/* ---------- actions ---------- */
const backup = async () => {
  const name = `workouts-${iso()}.json`, f = new File([JSON.stringify(S, null, 1)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [f] }) && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000);
};
const act = {
  tab: d => { tab = d.id; view = null; sleep(); draw(true); }, home: () => { view = null; tab = 'today'; sleep(); draw(true); },
  resume: () => { view = 'workout'; draw(true); awake(); }, begin: d => begin(d.id),
  restart: () => { S.start = monday(iso()); save(); draw(true); },
  skip: d => { const e = S.active.ex[d.i]; e.skipped = !e.skipped; save(); draw(); },
  addset: d => { const s = S.active.ex[d.i].s; s.push({ w: s[s.length - 1].w, r: '', done: false }); save(); draw(); },
  rmset: d => { const s = S.active.ex[d.i].s; if (s[s.length - 1].done && !confirm('Remove a completed set?')) return; s.pop(); save(); draw(); },
  done: (d, el) => {
    const e = S.active.ex[d.i], s = e.s[d.j];
    if (!s.done) { if (!(s.r > 0)) { toast('Enter your reps first'); $(`input[data-f=r][data-i="${d.i}"][data-j="${d.j}"]`).focus(); return; }
      if (s.w === '' && !e.bw) { toast('Enter the weight first (0 is fine)'); $(`input[data-f=w][data-i="${d.i}"][data-j="${d.j}"]`).focus(); return; } }
    s.done = !s.done; el.setAttribute('aria-pressed', s.done);
    if (s.done) { unlock(); document.activeElement?.blur(); rest(e.rest);
      e.s.slice(+d.j + 1).forEach((n, k) => { if (n.w === '' && s.w !== '') { n.w = s.w; $(`input[data-f=w][data-i="${d.i}"][data-j="${+d.j + 1 + k}"]`).value = Math.abs(s.w); } }); }
    save();
  },
  finish: () => {
    const a = S.active, n = a.ex.reduce((t, e) => t + doneSets(e).length, 0), left = a.ex.filter(e => !e.skipped).reduce((t, e) => t + e.s.length, 0) - a.ex.filter(e => !e.skipped).reduce((t, e) => t + doneSets(e).length, 0);
    if (!n) return toast('Check off at least one set first');
    if (left && !confirm(`${left} ${left === 1 ? 'set is' : 'sets are'} not checked off. Finish anyway?`)) return;
    S.log.push(a); S.active = null; endAt = 0; save(); sleep(); view = null; tab = 'history'; draw(true); toast('Workout saved'); navigator.storage?.persist?.().catch(() => {});
  },
  discard: () => { if (confirm('Discard this workout? Its sets will be lost.')) { S.active = null; endAt = 0; save(); sleep(); view = null; draw(true); } },
  del: d => { if (confirm('Delete this entry? This cannot be undone.')) { S.log = S.log.filter(l => l.id !== d.id); save(); draw(); } },
  point: d => { $('#read').textContent = d.t; },
  plus: () => { endAt = Math.max(endAt, Date.now()) + 30000; beeped = false; tick(); }, stop: () => { endAt = 0; tick(); },
  up: d => { const a = S.program[d.k].ex, i = +d.i; [a[i - 1], a[i]] = [a[i], a[i - 1]]; save(); draw(); },
  rmex: d => { const a = S.program[d.k].ex; if (a.length < 2) return toast('Keep at least one exercise'); if (confirm(`Remove ${a[d.i].name}? Its history stays.`)) { a.splice(d.i, 1); save(); draw(); } },
  addex: d => { const n = prompt('Exercise name')?.trim(); if (n) { S.program[d.k].ex.push(X(n.slice(0, 60), 3, 8, 12, 90)); save(); draw(); } },
  export: backup, import: () => $('#file').click(),
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) act[b.dataset.a](b.dataset, b); });
document.addEventListener('input', e => {
  const d = e.target.dataset;
  if (d.n) { (d.n === 'all' ? S.active : S.active.ex[d.n]).note = e.target.value; return save(); }
  if (d.h) { const l = S.log.find(x => x.id === d.h); if (l) l.note = e.target.value; return save(); }
  if (!d.f) return; const x = S.active.ex[d.i], s = x.s[d.j]; let v = num(e.target.value);
  if (v !== null) { v = Math.abs(v); if (d.f === 'r') v = Math.round(v); else if (x.helped) v = -v; }
  s[d.f] = v ?? '';
  if (d.f === 'r' && !(s.r > 0) && s.done) { s.done = false; $(`.chk[data-i="${d.i}"][data-j="${d.j}"]`).setAttribute('aria-pressed', false); }
  save();
});
document.addEventListener('change', async e => {
  const t = e.target, d = t.dataset;
  if (t.id === 'file') {
    const f = t.files[0]; if (!f) return;
    try { const n = clean(JSON.parse(await f.text())); if (!n.program.length || n.program.some(p => !p.ex.length)) throw Error(); if (confirm(`Replace everything in the app with this backup (${n.log.length} entries)?`)) { S = n; save(); draw(true); toast('Backup restored'); } } catch { toast('That file is not a workout backup'); }
    t.value = ''; return;
  }
  if (d.p) {
    const x = S.program[d.k].ex[d.i];
    if (t.type === 'checkbox') x[d.p] = t.checked; else if (d.p === 'name') x.name = t.value.trim() || x.name;
    else { x[d.p] = clamp(t.value, d.p === 'rest' ? 0 : 1, { sets: 10, rest: 600 }[d.p] || 100, x[d.p]); if (d.p === 'lo') x.hi = Math.max(x.hi, x.lo); if (d.p === 'hi') x.lo = Math.min(x.lo, x.hi); }
    save(); const c = t.closest('details'); ['name', 'lo', 'hi', 'sets', 'rest'].forEach(f => { c.querySelector(`[data-p=${f}]`).value = x[f]; }); toast('Saved'); return;
  }
  if (d.c === 'flare') { S.flare = t.checked; save(); draw(); }
  if (d.c === 'warm') { S.active.warm[d.i] = t.checked; save(); }
  if (d.c === 'helped') { const x = S.active.ex[d.i]; x.helped = t.checked; x.s.forEach(s => { if (!s.done) s.w = ''; }); save(); draw(); }
  if (d.c === 'pick') { pick = t.value; draw(); }
  if (d.c === 'week') { S.start = addDays(monday(iso()), -7 * (Number(t.value) - 1)); save(); toast('Week updated'); }
  if (d.c === 'unit' && t.value !== S.unit) {
    const k = t.value === 'kg' ? .45359237 : 1 / .45359237, m = t.value === 'kg' ? 1.609344 : 1 / 1.609344, r = v => Math.round(v * 10) / 10;
    [...S.log, S.active].filter(Boolean).forEach(l => l.type === 'cardio' ? l.dist && (l.dist = Math.round(l.dist * m * 100) / 100) : l.ex.forEach(x => x.s.forEach(s => { if (s.w !== '') s.w = r(s.w * k); })));
    S.unit = t.value; save(); toast('Units changed and past weights converted');
  }
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = new FormData(e.target), m = num(f.get('min')); if (!(m > 0)) return toast('Enter the minutes');
  const dist = num(f.get('dist')); S.log.push({ id: String(Date.now()), type: 'cardio', date: iso(), kind: f.get('kind'), min: m, dist: dist > 0 ? dist : null, note: String(f.get('note') || '').trim() }); if (!S.start) S.start = monday(iso()); save(); draw(); toast('Cardio saved');
});
draw();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
