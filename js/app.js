import * as C from './core.js';
import { store } from './store.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => Math.floor(Date.now() / 1000);
const pct = (r) => (r === null ? '' : `${Math.round(r * 100)}%`);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const long = (d) => C.fmt(d, { weekday: 'long', day: 'numeric', month: 'long' });
const dm = (d) => C.fmt(d, { day: 'numeric', month: 'short' });
const span = (a, b) => (a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)} to ${C.fmt(b, { day: 'numeric', month: 'long' })}` : `${C.fmt(a, { day: 'numeric', month: 'long' })} to ${C.fmt(b, { day: 'numeric', month: 'long' })}`);

const VIEWS = [['today', 'Today'], ['week', 'Week'], ['month', 'Month'], ['overall', 'Overall'], ['habits', 'Habits']];
const ICON = {
  left: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6"/></svg>',
  right: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7.5 4 6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.8 3.8 7.2-8.4"/></svg>',
};

let today = C.localToday();
const ui = { view: 'today', day: today, week: null, month: null, just: null };
const S = () => store.state;
const lastDay = () => C.minD(today, S().end);
const started = () => today >= S().start;

// ---------------------------------------------------------------- pieces
const nav = (kind, prev, next, labels) => `<div class="stepper">
  <button type="button" data-act="${kind}" data-to="${prev || ''}" ${prev ? '' : 'disabled'} aria-label="${labels[0]}">${ICON.left}</button>
  <button type="button" data-act="${kind}" data-to="${next || ''}" ${next ? '' : 'disabled'} aria-label="${labels[1]}">${ICON.right}</button></div>`;

function reel() {
  const s = S(), n = C.diffDays(s.start, s.end) + 1;
  const months = C.monthsOf(s), pos = (d) => (C.diffDays(s.start, d) / n) * 100;
  const bars = started() ? C.eachDay(s.start, lastDay()).map((d, i) => {
    const r = C.dayStat(s, d).rate || 0;
    const h = r ? Math.max(5, r * 100) : 0;
    return h ? `<rect class="${r === 1 ? 'full' : ''}" x="${i + 0.12}" y="${100 - h}" width=".76" height="${h}"/>` : '';
  }).join('') : '';
  const sel = ui.view === 'today' && C.inPlan(s, ui.day) ? ui.day : null;
  const val = sel ? C.diffDays(s.start, sel) : 0;
  return `<div class="reel">
    <div class="reel-months" aria-hidden="true">${months.map(([a]) => `<span style="left:${pos(a)}%">${C.fmt(a, { month: 'short' })}</span>`).join('')}</div>
    <div class="reel-track" id="reel" ${started() ? `role="slider" tabindex="0" aria-label="Pick a day" aria-valuemin="0" aria-valuemax="${C.diffDays(s.start, lastDay())}" aria-valuenow="${val}" aria-valuetext="${sel ? `${long(sel)}, ${pct(C.dayStat(s, sel).rate)}` : 'No day picked'}"` : ''}>
      ${months.slice(1).map(([a]) => `<i style="left:${pos(a)}%"></i>`).join('')}
      <svg viewBox="0 0 ${n} 100" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>
      ${sel ? `<b class="playhead" style="left:${((val + 0.5) / n) * 100}%"></b>` : ''}
    </div></div>`;
}

const delta = (a, b, what) => {
  if (a === null || b === null) return '';
  const d = Math.round(a * 100) - Math.round(b * 100);
  return d === 0 ? `Level with ${what}.` : `${d > 0 ? 'Up' : 'Down'} ${plural(Math.abs(d), 'point')} on ${what}.`;
};

/** Columns, 0 to 100%. items: {label, rate, tip, dim} */
const columns = (items, name, every = 1) => `<div class="cols" role="img" aria-label="${esc(name)}: ${esc(items.filter((x) => x.rate !== null).map((x) => `${x.full || x.label} ${pct(x.rate)}`).join(', ') || 'nothing yet')}">
  <div class="cols-axis"><span>100%</span><span>50%</span><span>0</span></div>
  <div class="cols-plot">${items.map((x, i) => `<div class="col" data-tip="${esc(`${x.full || x.label}: ${x.rate === null ? 'no days yet' : pct(x.rate)}`)}"><div class="col-slot">${x.rate === null ? '' : `<i class="${x.now ? 'now' : ''}" style="height:${Math.max(1.5, x.rate * 100)}%"></i>`}</div><span>${i % every ? '' : esc(x.label)}</span></div>`).join('')}</div></div>`;

const groupMeters = (a, b) => `<ul class="meters">${C.GROUPS.map((g) => {
  const r = C.rangeStat(S(), a, b, today, (h) => h.group === g.id).rate;
  return r === null ? '' : `<li class="g-${g.id}"><span>${g.name}</span><div class="meter"><i style="width:${r * 100}%"></i></div><b>${pct(r)}</b></li>`;
}).join('')}</ul>`;

/** Habits as tracks, days as frames. Back-to-back days join into one clip. */
function tracks(a, b, editable) {
  const s = S(), days = C.eachDay(a, b), n = days.length;
  const head = `<div class="trk trk-head"><div></div><div class="cells" style="--n:${n}">${days.map((d) => {
    const can = d <= lastDay() && C.inPlan(s, d);
    const txt = editable ? `<span>${C.fmt(d, { weekday: 'short' })}</span><b>${+d.slice(8)}</b>` : `<b class="${+d.slice(8) % 5 && +d.slice(8) !== 1 ? 'minor' : ''}">${+d.slice(8)}</b>`;
    return `<button type="button" data-act="day" data-to="${d}" ${can ? '' : 'disabled'} class="${d === today ? 'is-today' : ''}" aria-label="Open ${long(d)}">${txt}</button>`;
  }).join('')}</div><div></div></div>`;
  const row = (h) => {
    const r = C.habitStat(s, h, a, b, today);
    const right = h.freq === 'daily' ? pct(r.rate) : h.freq === 'weekly' ? (editable ? `${r.done}/${C.weekTarget(s, h, C.weekStart(a))}` : pct(r.rate)) : `${r.done}×`;
    const cells = days.map((d, i) => {
      const on = C.isDone(s, h.id, d), can = d <= lastDay() && C.inPlan(s, d) && C.liveOn(h, d);
      const cls = `${on ? 'on' : ''} ${on && i && C.isDone(s, h.id, days[i - 1]) ? 'jl' : ''} ${on && i < n - 1 && C.isDone(s, h.id, days[i + 1]) ? 'jr' : ''} ${can ? '' : 'off'} ${ui.just === `${h.id}|${d}` ? 'just' : ''}`;
      return editable
        ? `<button type="button" role="checkbox" aria-checked="${on}" data-act="cell" data-h="${h.id}" data-d="${d}" data-key="${h.id}|${d}" ${can ? '' : 'disabled'} class="${cls}" aria-label="${esc(h.name)}, ${long(d)}"></button>`
        : `<span class="${cls}" ${can ? `data-tip="${esc(h.name)}, ${dm(d)}: ${on ? 'done' : 'not done'}"` : ''}></span>`;
    }).join('');
    return `<div class="trk g-${h.group}"><div class="trk-name">${esc(h.name)}</div><div class="cells" style="--n:${n}" ${editable ? '' : `role="img" aria-label="${plural(r.done, 'day')} done"`}>${cells}</div><div class="trk-end">${right}</div></div>`;
  };
  const live = s.habits.filter((h) => days.some((d) => C.liveOn(h, d)));
  const body = C.GROUPS.map((g) => {
    const list = live.filter((h) => h.group === g.id);
    return list.length ? `<h3 class="trk-group g-${g.id}">${g.name}</h3>${list.map(row).join('')}` : '';
  }).join('');
  const foot = editable ? `<div class="trk trk-foot"><div class="trk-name">Day score</div><div class="cells" style="--n:${n}">${days.map((d) => `<span>${d <= lastDay() && C.inPlan(s, d) ? pct(C.dayStat(s, d).rate) : ''}</span>`).join('')}</div><div></div></div>` : '';
  return `<div class="tracks ${editable ? 'is-week' : 'is-month'}">${head}${body}${foot}</div>`;
}

/** Habit rates in a period, for "kept" and "slipping" lists. */
const ranked = (a, b) => S().habits.map((h) => ({ h, ...C.habitStat(S(), h, a, b, today) })).filter((x) => x.rate !== null);
const names = (list, max = 4) => list.slice(0, max).map((x) => esc(x.h.name)).join(', ') + (list.length > max ? ` and ${list.length - max} more` : '');

function readout(a, b, pa, pb, word) {
  const s = S(), out = [];
  const list = ranked(a, b);
  if (!list.length) return '';
  const kept = list.filter((x) => x.rate >= 0.999);
  const slip = list.filter((x) => x.rate < 0.6).sort((x, y) => x.rate - y.rate);
  if (kept.length) out.push(['Never missed', names(kept, 6)]);
  if (slip.length) out.push(['Needs work', slip.slice(0, 4).map((x) => `${esc(x.h.name)} (${pct(x.rate)})`).join(', ')]);
  if (pa) {
    const mv = list.map((x) => ({ ...x, was: C.habitStat(s, x.h, pa, pb, today).rate })).filter((x) => x.was !== null).map((x) => ({ ...x, d: Math.round((x.rate - x.was) * 100) }));
    const up = mv.filter((x) => x.d >= 10).sort((x, y) => y.d - x.d), down = mv.filter((x) => x.d <= -10).sort((x, y) => x.d - y.d);
    if (up.length) out.push(['Improved most', up.slice(0, 3).map((x) => `${esc(x.h.name)} (+${x.d})`).join(', ')]);
    if (down.length) out.push(['Dropped most', down.slice(0, 3).map((x) => `${esc(x.h.name)} (−${-x.d})`).join(', ')]);
  }
  const dr = C.dayRates(s, a, b, today).filter((x) => x.d !== today);
  if (dr.length > 1) {
    const best = dr.reduce((p, q) => (q.rate > p.rate ? q : p)), worst = dr.reduce((p, q) => (q.rate < p.rate ? q : p));
    if (best.rate !== worst.rate) out.push(['Best and worst day', `${C.fmt(best.d, { weekday: 'long', day: 'numeric', month: 'short' })} (${pct(best.rate)}), ${C.fmt(worst.d, { weekday: 'long', day: 'numeric', month: 'short' })} (${pct(worst.rate)})`]);
  }
  return out.length ? `<dl class="readout" aria-label="This ${word} in words">${out.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : '';
}

const notYet = () => `<div class="blank"><p>Analysis starts on ${long(S().start)}. Anything you tick before then is practice and isn't counted.</p><button type="button" class="btn" data-act="view" data-to="today">Go to today</button></div>`;

// ---------------------------------------------------------------- day
function dayHead() {
  const s = S(), d = ui.day, st = C.dayStat(s, d), left = st.total - st.done;
  const n = C.diffDays(s.start, d) + 1, total = C.diffDays(s.start, s.end) + 1;
  const where = d < s.start ? `Practice day. The count starts on ${long(s.start)}.` : d > s.end ? `Your plan ended on ${long(s.end)}. Extend it under Habits.` : `Day ${n} of ${total}`;
  const first = C.minD(s.start, today);
  return `<div class="head"><div><h1>${long(d)}</h1><p>${where}${d === today ? '' : ` <button type="button" class="link" data-act="day" data-to="${today}">Back to today</button>`}</p></div>
    <div class="head-side"><p class="count" role="status"><b>${st.done}</b> of ${st.total} done${st.total && !left ? '<span>Every daily habit, finished.</span>' : ''}</p>
    ${nav('day', d > first ? C.addDays(d, -1) : null, d < today ? C.addDays(d, 1) : null, ['Day before', 'Day after'])}</div></div>`;
}
function dayLists() {
  const s = S(), d = ui.day;
  const row = (h) => {
    const on = C.isDone(s, h.id, d);
    let tag = '';
    if (h.freq === 'weekly') tag = `${C.weekCount(s, h, d)} of ${C.weekTarget(s, h, C.weekStart(d)) || h.times} this week`;
    else if (h.freq === 'optional') tag = 'Optional';
    else { const k = C.streaks(s, h, today).now; if (k >= 2) tag = `${k} days running`; }
    return `<li><button type="button" class="habit ${on ? 'on' : ''} ${ui.just === `${h.id}|${d}` ? 'just' : ''}" role="checkbox" aria-checked="${on}" data-act="tick" data-h="${h.id}" data-key="t-${h.id}">
      <span class="box">${ICON.check}</span><span class="habit-text"><span>${esc(h.name)}</span>${h.detail ? `<small>${esc(h.detail)}</small>` : ''}</span><span class="tag">${tag}</span></button></li>`;
  };
  const live = C.habitsOn(s, d);
  if (!live.length) return '<div class="blank"><p>No habits yet. Add the first one to start ticking.</p><button type="button" class="btn" data-act="add">Add a habit</button></div>';
  return C.GROUPS.map((g) => {
    const list = live.filter((h) => h.group === g.id);
    return list.length ? `<section class="group g-${g.id}"><h2>${g.name}<span>${list.filter((h) => C.isDone(s, h.id, d)).length}/${list.length}</span></h2><ul>${list.map(row).join('')}</ul></section>` : '';
  }).join('');
}
const dayView = () => `<div id="dayhead">${dayHead()}</div><div id="lists" class="groups">${dayLists()}</div>
  <section class="journal"><label for="note">What you feel today</label><p id="note-hint">Only you can see this. It saves with your ticks${S().habits.some((h) => h.journal) ? ', and writing here ticks the habit for you' : ''}.</p>
  <textarea id="note" rows="5" aria-describedby="note-hint" data-day="${ui.day}">${esc(C.note(S(), ui.day))}</textarea></section>`;

// ---------------------------------------------------------------- week, month, overall
function weekView() {
  if (!started()) return notYet();
  const s = S(), weeks = C.weeksOf(s);
  ui.week ||= C.weekStart(lastDay());
  let i = weeks.findIndex((w) => w[2] === ui.week);
  if (i < 0) i = 0;
  const [a, b] = weeks[i], prev = weeks[i - 1], next = weeks[i + 1];
  const r = C.rangeStat(s, a, b, today).rate, p = prev ? C.rangeStat(s, prev[0], prev[1], today).rate : null;
  const live = a <= today && today <= b;
  return `<div class="head"><div><h1>${span(a, b)}</h1><p>Week ${i + 1} of ${weeks.length}</p></div><div class="head-side">
    <p class="score"><b>${r === null ? 'No score yet' : pct(r)}</b><span>${live ? 'So far. ' : ''}${delta(r, p, 'the week before')}</span></p>
    ${nav('week', prev?.[2], next && next[0] <= today ? next[2] : null, ['Week before', 'Week after'])}</div></div>
    ${tracks(a, b, true)}<div class="two">${readout(a, b, prev?.[0], prev?.[1], 'week')}<section><h2>By area</h2>${groupMeters(a, b)}</section></div>`;
}
function monthView() {
  if (!started()) return notYet();
  const s = S(), months = C.monthsOf(s);
  ui.month ||= C.monthStart(lastDay());
  let i = months.findIndex((m) => m[2] === ui.month);
  if (i < 0) i = 0;
  const [a, b] = months[i], prev = months[i - 1], next = months[i + 1];
  const r = C.rangeStat(s, a, b, today).rate, p = prev ? C.rangeStat(s, prev[0], prev[1], today).rate : null;
  const live = a <= today && today <= b;
  const wk = C.weeksOf(s).map(([x, y]) => [C.maxD(x, a), C.minD(y, b)]).filter(([x, y]) => x <= y)
    .map(([x, y]) => ({ label: `${+x.slice(8)}–${+y.slice(8)}`, full: `${dm(x)} to ${dm(y)}`, rate: C.rangeStat(s, x, y, today).rate, now: x <= today && today <= y }));
  const perfect = C.dayRates(s, a, b, today).filter((x) => x.rate === 1).length;
  return `<div class="head"><div><h1>${C.fmt(a, { month: 'long', year: 'numeric' })}</h1><p>Month ${i + 1} of ${months.length}</p></div><div class="head-side">
    <p class="score"><b>${r === null ? 'No score yet' : pct(r)}</b><span>${live ? 'So far. ' : ''}${delta(r, p, C.fmt(prev?.[0] || a, { month: 'long' }))} ${plural(perfect, 'perfect day')}.</span></p>
    ${nav('month', prev?.[2], next && next[0] <= today ? next[2] : null, ['Month before', 'Month after'])}</div></div>
    ${tracks(a, b, false)}
    <div class="two"><section><h2>Week by week</h2>${columns(wk, 'Score by week')}</section><section><h2>By area</h2>${groupMeters(a, b)}</section></div>
    ${readout(a, b, prev?.[0], prev?.[1], 'month')}`;
}
function overallView() {
  if (!started()) return notYet();
  const s = S(), total = C.diffDays(s.start, s.end) + 1, n = C.diffDays(s.start, lastDay()) + 1;
  const r = C.rangeStat(s, s.start, s.end, today).rate;
  const dr = C.dayRates(s, s.start, s.end, today), months = C.monthsOf(s);
  let run = 0, best = 0;
  for (const x of dr) { run = x.rate >= 0.8 ? run + 1 : 0; best = Math.max(best, run); }
  const weeks = C.weeksOf(s).map(([a, b], i) => ({ label: `${i + 1}`, full: `Week ${i + 1}, ${dm(a)} to ${dm(b)}`, rate: C.rangeStat(s, a, b, today).rate, now: a <= today && today <= b }));
  const wd = WD.map((name, i) => {
    const x = dr.filter((q) => C.weekday(q.d) === i && q.d !== today);
    return { label: name.slice(0, 3), full: name, rate: x.length ? x.reduce((t, q) => t + q.rate, 0) / x.length : null };
  });
  const known = wd.filter((x) => x.rate !== null).sort((x, y) => y.rate - x.rate);
  const rows = ranked(s.start, s.end).sort((x, y) => y.rate - x.rate);
  const bonus = s.habits.filter((h) => h.freq === 'optional').map((h) => ({ h, ...C.habitStat(s, h, s.start, s.end, today) }));
  const cell = (h, [a, b]) => { const q = C.habitStat(s, h, a, b, today).rate; return q === null ? '<td></td>' : `<td class="heat" style="--v:${Math.round(q * 100)}">${pct(q)}</td>`; };
  const tr = ({ h, rate, done }) => { const k = C.streaks(s, h, today); return `<tr class="g-${h.group}"><th scope="row"><i class="sw"></i>${esc(h.name)}</th><td class="num strong">${rate === null ? 'Optional' : pct(rate)}</td><td class="num">${done}</td><td class="num">${plural(k.now, k.unit)}</td><td class="num">${plural(k.best, k.unit)}</td>${months.map((m) => (rate === null ? '<td></td>' : cell(h, m))).join('')}</tr>`; };
  const over = today > s.end;
  return `<div class="head"><div><h1>${over ? 'All six months' : 'So far'}</h1><p>${over ? `${total} days, ${span(s.start, s.end)}` : `Day ${n} of ${total}. ${plural(total - n, 'day')} to go.`}</p></div>
    <div class="head-side"><p class="score"><b>${r === null ? 'No score yet' : pct(r)}</b><span>${plural(dr.filter((x) => x.rate === 1).length, 'perfect day')}. Longest run at 80% or better: ${plural(best, 'day')}.</span></p></div></div>
    <div class="two"><section><h2>Week by week</h2>${columns(weeks, 'Score by week', 4)}</section>
    <section><h2>By day of the week</h2>${columns(wd, 'Average score by weekday')}${known.length > 1 && known[0].rate !== known.at(-1).rate ? `<p class="cap">${known[0].full} is your strongest day, ${known.at(-1).full} your weakest.</p>` : ''}</section></div>
    <div class="two">${readout(s.start, s.end, null, null, 'plan')}<section><h2>By area</h2>${groupMeters(s.start, s.end)}</section></div>
    <section><h2>Every habit</h2><div class="scroll" tabindex="0" role="region" aria-label="Every habit, by month"><table><thead><tr><th scope="col">Habit</th><th scope="col" class="num">Overall</th><th scope="col" class="num">Days done</th><th scope="col" class="num">Current run</th><th scope="col" class="num">Best run</th>${months.map(([a]) => `<th scope="col" class="num">${C.fmt(a, { month: 'short' })}</th>`).join('')}</tr></thead><tbody>${[...rows, ...bonus].map(tr).join('')}</tbody></table></div></section>
    <p class="cap">Today counts only for what you've ticked, so an unfinished day never lowers your score. Optional habits are never counted against you.</p>`;
}

// ---------------------------------------------------------------- habits and settings
const freqText = (h) => (h.freq === 'daily' ? 'Every day' : h.freq === 'weekly' ? `${h.times}× a week` : 'Optional');
function habitsView() {
  const s = S(), live = s.habits.filter((h) => !h.to || h.to >= today);
  return `<div class="head"><div><h1>Habits</h1><p>${plural(live.length, 'habit')}, ${span(s.start, s.end)} ${s.end.slice(0, 4)}</p></div><div class="head-side"><button type="button" class="btn" data-act="add">Add a habit</button></div></div>
    <div class="groups">${C.GROUPS.map((g) => {
    const list = live.filter((h) => h.group === g.id);
    return list.length ? `<section class="group g-${g.id}"><h2>${g.name}</h2><ul>${list.map((h) => `<li><button type="button" class="habit edit" data-act="edit" data-h="${h.id}" data-key="e-${h.id}" aria-label="Edit ${esc(h.name)}"><i class="sw"></i><span class="habit-text"><span>${esc(h.name)}</span>${h.detail ? `<small>${esc(h.detail)}</small>` : ''}</span><span class="tag">${freqText(h)}</span></button></li>`).join('')}</ul></section>` : '';
  }).join('')}</div>
    <div class="settings">
      <form id="plan"><h2>Dates</h2><div class="fields"><label>First day<input type="date" name="start" required value="${s.start}"></label><label>Last day<input type="date" name="end" required value="${s.end}"></label></div><p class="err" role="alert"></p><button class="btn quiet">Save dates</button></form>
      <section><h2>Look</h2><div class="seg" role="group" aria-label="Look">${[['', 'Match device'], ['light', 'Light'], ['dark', 'Dark']].map(([v, t]) => `<button type="button" data-act="theme" data-to="${v}" aria-pressed="${(theme() || '') === v}">${t}</button>`).join('')}</div></section>
      <section><h2>Backup</h2><p>GitHub keeps every past version of your data already. These are extra copies for you.</p><div class="row"><button type="button" class="btn quiet" data-act="backup">Download backup</button><button type="button" class="btn quiet" data-act="csv">Download spreadsheet</button><button type="button" class="btn quiet" data-act="restore">Restore a backup</button><input type="file" id="file" accept=".json,application/json" hidden></div><p class="err" id="file-msg" role="status"></p></section>
      <section><h2>Saving to</h2><p><a href="https://github.com/${esc(store.cfg.owner)}/${esc(store.cfg.repo)}" target="_blank" rel="noopener">${esc(store.cfg.owner)}/${esc(store.cfg.repo)}</a>, your private repository on GitHub.</p><div class="row"><button type="button" class="btn quiet" data-act="rekey">Change access key</button><button type="button" class="btn quiet" data-act="signout">Disconnect this device</button></div></section>
    </div>`;
}

function editor(h) {
  const isNew = !h;
  h ||= { name: '', detail: '', group: 'body', freq: 'daily', times: 3 };
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog" id="habit-form" data-h="${h.id || ''}"><h2>${isNew ? 'Add a habit' : 'Edit habit'}</h2>
    <label>Name<input name="name" required maxlength="80" value="${esc(h.name)}"></label>
    <label>Details, if any<input name="detail" maxlength="120" value="${esc(h.detail)}"></label>
    <div class="fields"><label>Area<select name="group">${C.GROUPS.map((g) => `<option value="${g.id}" ${g.id === h.group ? 'selected' : ''}>${g.name}</option>`).join('')}</select></label>
    <label>How often<select name="freq"><option value="daily" ${h.freq === 'daily' ? 'selected' : ''}>Every day</option>${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${h.freq === 'weekly' && h.times === n ? 'selected' : ''}>${n}× a week</option>`).join('')}<option value="optional" ${h.freq === 'optional' ? 'selected' : ''}>Optional</option></select></label></div>
    ${isNew ? '<p>It counts from today, so earlier days aren\'t marked as missed.</p>' : ''}
    <div class="row end">${isNew ? '' : '<button type="button" class="btn danger" data-act="remove">Remove</button>'}<button type="button" class="btn quiet" data-act="close">Cancel</button><button class="btn">${isNew ? 'Add habit' : 'Save habit'}</button></div></form>`;
  dlg.showModal();
}
function confirmBox(title, text, act, label, extra = '') {
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog"><h2>${title}</h2><p>${text}</p><div class="row end"><button type="button" class="btn quiet" data-act="close">Cancel</button><button type="button" class="btn danger" data-act="${act}" ${extra}>${label}</button></div></form>`;
  if (!dlg.open) dlg.showModal();
}

// ---------------------------------------------------------------- connect
function connectView(problem = '') {
  const owner = store.cfg?.owner || (location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '');
  const repo = store.cfg?.repo || 'habit-data';
  const link = `https://github.com/settings/personal-access-tokens/new?name=Habit+tracker&description=Lets+my+habit+tracker+save+progress&expires_in=366&contents=write${owner ? `&target_name=${encodeURIComponent(owner)}` : ''}`;
  return `<div class="connect"><h1>Connect your data</h1>
    <p class="lead">Your habits and progress live in a private GitHub repository. An access key lets this browser read and save them. You do this once on each device.</p>
    <ol><li><b>Create a key.</b> <a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Open GitHub's key page</a><span>The name, expiry and permission are filled in for you.</span></li>
    <li><b>Limit it to your data.</b><span>Under Repository access, choose "Only select repositories" and pick <strong>${esc(repo)}</strong>.</span></li>
    <li><b>Check the permission.</b><span>Contents should say "Read and write".</span></li>
    <li><b>Generate it, copy it, and paste it here.</b>
      <form id="connect"><label>Access key<input type="password" name="token" required autocomplete="off" spellcheck="false" placeholder="github_pat_…"></label>
      <details ${owner ? '' : 'open'}><summary>Where the data is</summary><div class="fields"><label>GitHub username<input name="owner" required value="${esc(owner)}" autocapitalize="off" autocorrect="off"></label><label>Repository<input name="repo" required value="${esc(repo)}" autocapitalize="off" autocorrect="off"></label></div></details>
      <p class="err" role="alert">${esc(problem)}</p><div class="row"><button class="btn" id="go">Connect</button>${store.connected ? '<button type="button" class="btn quiet" data-act="view" data-to="habits">Cancel</button>' : ''}</div></form></li></ol>
    <p class="cap">The key stays in this browser and is only ever sent to GitHub. Don't share it with anyone.</p></div>`;
}

// ---------------------------------------------------------------- render
const theme = () => { try { return localStorage.getItem('sixmonths.theme') || ''; } catch { return ''; } };
const applyTheme = () => { const t = theme(); t ? (document.documentElement.dataset.theme = t) : delete document.documentElement.dataset.theme; };

function renderStatus() {
  const el = $('#status');
  const map = { saving: 'Saving', saved: 'Saved', offline: 'Offline, saved on this device', error: 'Not saved to GitHub', idle: '' };
  el.className = `status is-${store.status}`;
  el.textContent = store.connected ? map[store.status] : '';
  const bar = $('#problem'), e = store.error;
  const show = store.connected && ui.view !== 'connect' && e && store.status === 'error';
  bar.hidden = !show;
  if (show) bar.innerHTML = `<p>${esc(e.message)}</p><button type="button" class="btn" data-act="${['auth', 'repo', 'write'].includes(e.kind) ? 'rekey' : 'retry'}">${['auth', 'repo', 'write'].includes(e.kind) ? 'Reconnect' : 'Try again'}</button>`;
}

function render() {
  const main = $('#main');
  const live = store.connected && S();
  document.body.classList.toggle('locked', !live || ui.view === 'connect');
  $('#nav').innerHTML = VIEWS.map(([id, t]) => `<a href="#${id}" ${ui.view === id ? 'aria-current="page"' : ''}>${t}</a>`).join('');
  if (!live || ui.view === 'connect') {
    if (!$('#connect')) main.innerHTML = connectView();
    return renderStatus();
  }
  const active = document.activeElement, key = active?.dataset?.key, onReel = active?.id === 'reel';
  // Someone typing in the journal keeps their text box untouched.
  if (ui.view === 'today' && active?.id === 'note' && active.dataset.day === ui.day) {
    $('#dayhead').innerHTML = dayHead(); $('#lists').innerHTML = dayLists(); $('#strip').innerHTML = reel();
    return renderStatus();
  }
  $('#strip').innerHTML = ui.view === 'habits' ? '' : reel();
  main.innerHTML = { today: dayView, week: weekView, month: monthView, overall: overallView, habits: habitsView }[ui.view]();
  document.title = ui.view === 'today' ? 'Six Months' : `${VIEWS.find((v) => v[0] === ui.view)[1]}, Six Months`;
  ui.just = null;
  if (key) main.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  if (onReel) $('#reel')?.focus({ preventScroll: true });
  renderStatus();
}

function route() {
  flushNote();
  const v = location.hash.slice(1);
  ui.view = VIEWS.some((x) => x[0] === v) ? v : 'today';
  if (ui.view === 'today' && !route.keep) ui.day = today;
  if (ui.view === 'week' && !route.keep) ui.week = null;
  if (ui.view === 'month' && !route.keep) ui.month = null;
  route.keep = false;
  render();
  scrollTo(0, 0);
}
const go = (view, keep = true) => { route.keep = keep; if (location.hash === `#${view}`) route(); else location.hash = view; };

// ---------------------------------------------------------------- changes
function toggle(id, d) {
  const on = !C.isDone(S(), id, d);
  C.setDone(S(), id, d, on, now());
  ui.just = on ? `${id}|${d}` : null;
  store.commit(); render();
}
let pendingNote = null, noteTimer = 0;
function flushNote() {
  clearTimeout(noteTimer);
  if (!pendingNote || !S()) return;
  const { d, text } = pendingNote;
  pendingNote = null;
  if (text === C.note(S(), d)) return;
  const first = text.trim() && !C.note(S(), d).trim();
  C.setNote(S(), d, text, now());
  const j = S().habits.find((h) => h.journal && C.liveOn(h, d));
  if (first && j && !C.isDone(S(), j.id, d)) { C.setDone(S(), j.id, d, true, now()); ui.just = `${j.id}|${d}`; }
  store.commit(); render();
}
const saveHabits = () => { S().habitsTs = now(); store.commit(); render(); };
function download(name, text, type) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const acts = {
  tick: (b) => toggle(b.dataset.h, ui.day),
  cell: (b) => toggle(b.dataset.h, b.dataset.d),
  day: (b) => { ui.day = b.dataset.to; go('today'); },
  week: (b) => { ui.week = b.dataset.to; render(); },
  month: (b) => { ui.month = b.dataset.to; render(); },
  view: (b) => { $('#main').innerHTML = ''; go(b.dataset.to, false); },
  add: () => editor(null),
  edit: (b) => editor(S().habits.find((h) => h.id === b.dataset.h)),
  close: () => $('#dlg').close(),
  remove: (b) => { const id = b.closest('form').dataset.h, h = S().habits.find((x) => x.id === id); confirmBox(`Remove ${esc(h.name)}?`, 'It leaves your daily list from today. Days you already ticked stay in your history.', 'remove-yes', 'Remove habit', `data-h="${id}"`); },
  'remove-yes': (b) => {
    const s = S(), id = b.dataset.h, h = s.habits.find((x) => x.id === id);
    const yesterday = C.addDays(today, -1);
    if (yesterday < C.maxD(h.from || s.start, s.start)) s.habits = s.habits.filter((x) => x.id !== id); else h.to = yesterday;
    $('#dlg').close(); saveHabits();
  },
  theme: (b) => { try { b.dataset.to ? localStorage.setItem('sixmonths.theme', b.dataset.to) : localStorage.removeItem('sixmonths.theme'); } catch { /* not kept */ } applyTheme(); render(); },
  backup: () => download(`habit-backup-${today}.json`, JSON.stringify(S(), null, 1), 'application/json'),
  csv: () => download(`habits-${today}.csv`, '\ufeff' + C.toCSV(S()), 'text/csv'),
  restore: () => $('#file').click(),
  rekey: () => { ui.view = 'connect'; $('#main').innerHTML = ''; $('#strip').innerHTML = ''; render(); },
  retry: () => store.sync(),
  signout: () => confirmBox('Disconnect this device?', store.unsaved ? 'Some ticks haven\'t reached GitHub yet and would be lost. Reconnect to the internet first, or download a backup.' : 'Your data stays safe on GitHub. You\'ll need an access key to connect here again.', 'signout-yes', 'Disconnect'),
  'signout-yes': () => store.disconnect(),
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) acts[b.dataset.act]?.(b);
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'note') return;
  pendingNote = { d: e.target.dataset.day, text: e.target.value };
  clearTimeout(noteTimer);
  noteTimer = setTimeout(flushNote, 1200);
});
document.addEventListener('focusout', (e) => { if (e.target.id === 'note') flushNote(); });
addEventListener('pagehide', flushNote);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushNote(); else rollover(); }, true);

document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (f.id === 'connect') {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f)), err = $('.err', f), btn = $('#go');
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Connecting';
    try {
      await store.connect({ token: v.token.trim(), owner: v.owner.trim(), repo: v.repo.trim() });
      $('#main').innerHTML = ''; go('today', false);
    } catch (x) {
      err.textContent = x.kind === 'auth' ? 'GitHub doesn\'t recognise that key. Copy the whole key again and paste it here.' : x.kind === 'offline' ? 'No connection. Check your internet and try again.' : x.message;
    } finally { btn.disabled = false; btn.textContent = 'Connect'; }
  }
  if (f.id === 'plan') {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f)), err = $('.err', f);
    if (v.end <= v.start) { err.textContent = 'The last day has to be after the first day.'; return; }
    if (C.diffDays(v.start, v.end) > 731) { err.textContent = 'Pick dates no more than two years apart.'; return; }
    Object.assign(S(), { start: v.start, end: v.end, planTs: now() });
    ui.week = ui.month = null; store.commit(); render();
  }
  if (f.id === 'habit-form') {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f)), s = S(), id = f.dataset.h;
    if (!v.name.trim()) return;
    const freq = /^\d$/.test(v.freq) ? { freq: 'weekly', times: +v.freq } : { freq: v.freq, times: undefined };
    const data = { name: v.name.trim(), detail: v.detail.trim(), group: v.group, ...freq };
    if (id) Object.assign(s.habits.find((h) => h.id === id), data);
    else s.habits.push({ id: `h${Date.now().toString(36)}`, ...data, ...(today > s.start ? { from: today } : {}) });
    $('#dlg').close(); saveHabits();
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  let s = null;
  try { s = JSON.parse(await e.target.files[0].text()); } catch { /* handled below */ }
  if (!C.isState(s)) { $('#file-msg').textContent = 'That file isn\'t a backup from this tracker. Pick the .json file you downloaded here.'; return; }
  store.state = C.merge(S(), s); store.commit(); render();
  $('#file-msg').textContent = 'Backup restored and combined with what was here.';
});

// ---------------------------------------------------------------- reel: drag, click or arrow keys
const reelDay = (x) => {
  const r = $('#reel').getBoundingClientRect(), n = C.diffDays(S().start, S().end) + 1;
  return C.addDays(S().start, Math.max(0, Math.min(n - 1, Math.floor(((x - r.left) / r.width) * n))));
};
let scrub = false;
const scrubTo = (x) => { const d = C.minD(reelDay(x), lastDay()); if (d !== ui.day || ui.view !== 'today') { flushNote(); ui.day = d; if (ui.view !== 'today') { ui.view = 'today'; history.pushState(null, '', '#today'); } render(); } };
$('#strip').addEventListener('pointerdown', (e) => { if (e.button || !started() || !e.target.closest('#reel')) return; scrub = true; $('#strip').setPointerCapture(e.pointerId); scrubTo(e.clientX); });
$('#strip').addEventListener('pointermove', (e) => { if (scrub) scrubTo(e.clientX); });
for (const t of ['pointerup', 'pointercancel']) $('#strip').addEventListener(t, () => { scrub = false; });
$('#strip').addEventListener('keydown', (e) => {
  if (e.target.id !== 'reel') return;
  const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -7, PageUp: 7 }[e.key];
  let d = step ? C.addDays(ui.view === 'today' && C.inPlan(S(), ui.day) ? ui.day : lastDay(), step) : e.key === 'Home' ? S().start : e.key === 'End' ? lastDay() : null;
  if (!d) return;
  e.preventDefault();
  flushNote(); ui.day = C.maxD(S().start, C.minD(d, lastDay()));
  if (ui.view !== 'today') { ui.view = 'today'; history.pushState(null, '', '#today'); }
  render();
});

// ---------------------------------------------------------------- tooltip
const tip = $('#tip');
document.addEventListener('pointermove', (e) => {
  let text = e.target.closest?.('[data-tip]')?.dataset.tip;
  if (!text && started2() && e.target.closest?.('#reel')) { const d = reelDay(e.clientX); if (d <= lastDay()) text = `${C.fmt(d, { weekday: 'short', day: 'numeric', month: 'short' })}: ${pct(C.dayStat(S(), d).rate)}`; }
  tip.hidden = !text;
  if (!text) return;
  tip.textContent = text;
  const w = tip.offsetWidth;
  tip.style.transform = `translate(${Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2))}px, ${Math.max(8, e.clientY - 44)}px)`;
});
const started2 = () => S() && started();

// ---------------------------------------------------------------- start
function rollover() {
  const t = C.localToday();
  if (t === today) return;
  const was = today; today = t;
  if (ui.day === was) { flushNote(); ui.day = t; }
  ui.week = ui.month = null;
  render();
}
setInterval(rollover, 30000);

applyTheme();
store.init();
store.on((data) => (data ? render() : renderStatus()));
addEventListener('hashchange', route);
route();
store.sync();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
