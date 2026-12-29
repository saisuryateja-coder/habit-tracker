// Dates, scoring, streaks and merging. No DOM and no network in here.

export const GROUPS = [
  { id: 'body', name: 'Body' },
  { id: 'food', name: 'Food' },
  { id: 'craft', name: 'Work and craft' },
  { id: 'mind', name: 'Mind' },
  { id: 'off', name: 'Staying off' },
];

// ---------- dates (ISO strings, always the person's local calendar day) ----------
const DAY = 86400000;
const toMs = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => fromMs(toMs(iso) + n * DAY);
export const diffDays = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);
export const weekday = (iso) => (new Date(toMs(iso)).getUTCDay() + 6) % 7; // Monday = 0
export const weekStart = (iso) => addDays(iso, -weekday(iso));
export const monthStart = (iso) => iso.slice(0, 8) + '01';
export const monthEnd = (iso) => addDays(addMonths(iso, 1), -1);
export const addMonths = (iso, n) => {
  const m = +iso.slice(0, 4) * 12 + (+iso.slice(5, 7) - 1) + n;
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`;
};
export const minD = (a, b) => (a < b ? a : b);
export const maxD = (a, b) => (a > b ? a : b);
export const eachDay = (a, b) => {
  const out = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
};
export const localToday = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
export const fmt = (iso, opts) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...opts }).format(new Date(toMs(iso)));

// ---------- state ----------
// habit: { id, name, detail, group, freq: 'daily' | 'weekly' | 'optional', times, from, to, journal }
// days:  { '2027-01-01': { h: { habitId: [0|1, seconds] }, n: [text, seconds] } }
export const emptyState = (today) => ({
  version: 1, start: today, end: addDays(addMonths(today, 6).slice(0, 8) + '01', -1),
  planTs: 0, habits: [], habitsTs: 0, days: {},
});

export function isState(s) {
  return !!s && typeof s === 'object' && Array.isArray(s.habits) && !!s.days && typeof s.days === 'object'
    && !Array.isArray(s.days) && /^\d{4}-\d\d-\d\d$/.test(s.start) && /^\d{4}-\d\d-\d\d$/.test(s.end);
}

const newer = (a, b) => (!a ? b : !b ? a : b[1] > a[1] ? b : a);

/** Combine two copies. For every single tick, the most recent change wins. */
export function merge(a, b) {
  const plan = (b.planTs || 0) > (a.planTs || 0) ? b : a;
  const hab = (b.habitsTs || 0) > (a.habitsTs || 0) ? b : a;
  const days = {};
  for (const d of [...new Set([...Object.keys(a.days), ...Object.keys(b.days)])].sort()) {
    const x = a.days[d] || {}, y = b.days[d] || {}, h = {};
    for (const id of new Set([...Object.keys(x.h || {}), ...Object.keys(y.h || {})])) h[id] = newer((x.h || {})[id], (y.h || {})[id]);
    days[d] = { h };
    const n = newer(x.n, y.n);
    if (n) days[d].n = n;
  }
  return { version: 1, start: plan.start, end: plan.end, planTs: plan.planTs || 0, habits: hab.habits, habitsTs: hab.habitsTs || 0, days };
}

/** Key order can differ between copies, so compare a canonical form. */
export const canon = (s) => JSON.stringify(s, (k, v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((q) => [q, v[q]])) : v);

export const isDone = (s, id, d) => !!s.days[d]?.h?.[id]?.[0];
export const setDone = (s, id, d, on, ts) => {
  const day = (s.days[d] ||= { h: {} });
  (day.h ||= {})[id] = [on ? 1 : 0, ts];
};
export const setNote = (s, d, text, ts) => {
  const day = (s.days[d] ||= { h: {} });
  day.n = [text, ts];
};
export const note = (s, d) => s.days[d]?.n?.[0] || '';

export const liveOn = (h, d) => (!h.from || d >= h.from) && (!h.to || d <= h.to);
export const inPlan = (s, d) => d >= s.start && d <= s.end;
export const habitsOn = (s, d) => s.habits.filter((h) => liveOn(h, d));

// ---------- scoring ----------
/** One day: daily habits only. Weekly and optional ones never lower a day. */
export function dayStat(s, d) {
  const req = habitsOn(s, d).filter((h) => h.freq === 'daily');
  const done = req.filter((h) => isDone(s, h.id, d)).length;
  return { done, total: req.length, rate: req.length ? done / req.length : null };
}

/** The part of [a, b] that is inside the plan and not in the future. */
export function elapsed(s, a, b, today) {
  const from = maxD(a, s.start), to = minD(minD(b, s.end), today);
  return from <= to ? [from, to] : null;
}

/**
 * One habit over a period. Today only counts once it is ticked, so an
 * unfinished day never drags a score down. Weekly habits are judged week by
 * week, and the current week isn't held against you while the target is still
 * within reach.
 */
export function habitStat(s, h, a, b, today) {
  const span = elapsed(s, a, b, today);
  let days = 0, done = 0, expected = 0, earned = 0;
  const counts = (d) => liveOn(h, d) && (d !== today || isDone(s, h.id, d));
  if (span) for (const d of eachDay(...span)) {
    if (isDone(s, h.id, d) && liveOn(h, d)) done++;
    if (counts(d)) days++;
  }
  if (h.freq === 'optional') return { done, days, expected, earned, rate: null };
  if (h.freq === 'weekly') {
    if (span) for (let w = weekStart(span[0]); w <= span[1]; w = addDays(w, 7)) {
      const whole = eachDay(maxD(w, s.start), minD(minD(addDays(w, 6), s.end), today)).filter(counts);
      const mine = whole.filter((d) => d >= span[0] && d <= span[1]).length;
      if (!mine) continue;
      const hits = whole.filter((d) => isDone(s, h.id, d)).length;
      let want = (whole.length * h.times) / 7;
      if (weekStart(today) === w && today <= s.end) {
        const left = eachDay(today, minD(addDays(w, 6), s.end)).filter((d) => liveOn(h, d) && !isDone(s, h.id, d)).length;
        if (hits + left >= weekTarget(s, h, w)) want = Math.min(want, hits);
      }
      const share = mine / whole.length;
      expected += want * share;
      earned += Math.min(hits, want) * share;
    }
  } else { expected = days; earned = done; }
  return { done, days, expected, earned, rate: expected ? earned / expected : null };
}

export function rangeStat(s, a, b, today, filter = () => true) {
  let earned = 0, expected = 0;
  for (const h of s.habits) {
    if (!filter(h)) continue;
    const r = habitStat(s, h, a, b, today);
    earned += r.earned; expected += r.expected;
  }
  return { earned, expected, rate: expected ? earned / expected : null };
}

/** Finished days in the range (plus today if anything was ticked), with their score. */
export function dayRates(s, a, b, today) {
  const span = elapsed(s, a, b, today);
  if (!span) return [];
  return eachDay(...span).map((d) => ({ d, ...dayStat(s, d) })).filter((x) => x.total && (x.d !== today || x.done));
}

export const weekTarget = (s, h, ws) => {
  let n = 0;
  for (let i = 0; i < 7; i++) { const d = addDays(ws, i); if (inPlan(s, d) && liveOn(h, d)) n++; }
  return n ? Math.max(1, Math.round((h.times * n) / 7)) : 0;
};
export const weekCount = (s, h, d) => {
  const ws = weekStart(d);
  let n = 0;
  for (let i = 0; i < 7; i++) if (isDone(s, h.id, addDays(ws, i))) n++;
  return n;
};

/** Current and best run. Days for daily habits, weeks for weekly ones. */
export function streaks(s, h, today) {
  const span = elapsed(s, h.from || s.start, h.to || s.end, today);
  if (!span) return { now: 0, best: 0, unit: h.freq === 'weekly' ? 'week' : 'day' };
  let run = 0, best = 0;
  if (h.freq === 'weekly') {
    const thisWeek = weekStart(today);
    for (let w = weekStart(span[0]); w <= span[1]; w = addDays(w, 7)) {
      const hit = eachDay(maxD(w, s.start), minD(addDays(w, 6), s.end)).filter((d) => isDone(s, h.id, d)).length >= weekTarget(s, h, w);
      if (hit) best = Math.max(best, ++run); else if (w !== thisWeek) run = 0;
    }
    return { now: run, best, unit: 'week' };
  }
  for (const d of eachDay(...span)) {
    if (isDone(s, h.id, d)) best = Math.max(best, ++run); else if (d !== today) run = 0;
  }
  return { now: run, best, unit: 'day' };
}

export function weeksOf(s) {
  const out = [];
  for (let w = weekStart(s.start); w <= s.end; w = addDays(w, 7)) out.push([maxD(w, s.start), minD(addDays(w, 6), s.end), w]);
  return out;
}
export function monthsOf(s) {
  const out = [];
  for (let m = monthStart(s.start); m <= s.end; m = addMonths(m, 1)) out.push([maxD(m, s.start), minD(monthEnd(m), s.end), m]);
  return out;
}

export function toCSV(s) {
  const q = (v) => {
    let t = String(v ?? '');
    if (/^[=+\-@]/.test(t)) t = "'" + t; // a spreadsheet must not read a note as a formula
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const rows = [['Date', ...s.habits.map((h) => h.name), 'Score %', 'Note']];
  for (const d of Object.keys(s.days).sort()) {
    const r = dayStat(s, d).rate;
    rows.push([d, ...s.habits.map((h) => (isDone(s, h.id, d) ? 1 : 0)), r === null ? '' : Math.round(r * 100), note(s, d)]);
  }
  return rows.map((r) => r.map(q).join(',')).join('\n');
}
