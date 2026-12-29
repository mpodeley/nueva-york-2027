// Pure logic: no DOM, no network. Shared by the app, the build and the tests.

export const CATS = {
  comida: 'Comida',
  transporte: 'Transporte',
  entradas: 'Entradas',
};
export const VARIANTS = { completa: 'Completa', corta: 'Corta', techo: 'Bajo techo' };
export const HOME = 'casa';
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const ADULT_AGE = 40; // Used when an age is left blank: standard adult rate.

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const usd = (n) => `USD\u00a0${Math.round(n).toLocaleString('en-US')}`;
export const usd2 = (n) => `USD\u00a0${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// --- Dates and hours -------------------------------------------------------

const utc = (iso) => new Date(`${iso}T12:00:00Z`);
export const weekday = (iso) => DAY_KEYS[utc(iso).getUTCDay()];
export const longDate = (iso) => utc(iso).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export const shortDay = (iso) => utc(iso).toLocaleDateString('es-AR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
export const dayNum = (iso) => Number(iso.slice(8, 10));
export const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export const toHHMM = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(Math.round(min) % 60).padStart(2, '0')}`;
export const duration = (min) => {
  const m = Math.round(min);
  if (m < 60) return `${m}\u00a0min`;
  return m % 60 ? `${Math.floor(m / 60)}\u00a0h ${m % 60}\u00a0min` : `${m / 60}\u00a0h`;
};

export function nowInNewYork(tz, override) {
  if (override) return { date: override.slice(0, 10), time: override.slice(11, 16) || '09:00' };
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

// "10:00-17:30", "11:00-15:00,17:00-22:00", "closed", "24h". Unknown → null.
export function parseHours(text) {
  if (!text) return null;
  if (/^(closed|cerrado)$/i.test(text)) return [];
  if (/^24\s?h$/i.test(text)) return [[0, 1440]];
  const spans = text.split(',').map((s) => s.trim().match(/^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/));
  if (spans.some((m) => !m)) return null;
  return spans.map(([, a, b]) => { const x = toMin(a); let y = toMin(b); if (y <= x) y += 1440; return [x, y]; });
}

export function openStatus(place, iso, at) {
  const spans = parseHours(place.hours?.[weekday(iso)]);
  if (!spans) return 'sin-dato';
  if (!spans.length) return 'cerrado';
  if (!at) return 'abierto';
  const t = toMin(at);
  return spans.some(([a, b]) => t >= a && t < b) ? 'abierto' : 'fuera-de-hora';
}

// --- Geography -------------------------------------------------------------

export function meters(a, b) {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}
// Family pace, 4 km/h, over a street grid (straight line x 1.3).
export const walkMin = (m) => Math.max(1, Math.round((m * 1.3) / 1000 / 4 * 60));
export const kmToMin = (km) => Math.max(1, Math.round((km / 4) * 60));

export function mapsUrl(from, to, mode = 'walking') {
  const q = new URLSearchParams({ api: '1', destination: placeQuery(to), travelmode: mode });
  if (from) q.set('origin', placeQuery(from));
  return `https://www.google.com/maps/dir/?${q}`;
}
export const placeQuery = (p) => p.mapQuery || (p.address ? `${p.name}, ${p.address}` : `${p.lat},${p.lng}`);
export const searchUrl = (p) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: placeQuery(p) })}`;
export const GMODE = { pie: 'walking', subte: 'transit', path: 'transit', ferry: 'transit', bus: 'transit', tren: 'transit', auto: 'driving', van: 'driving' };

// --- Prices ----------------------------------------------------------------

export function tierPrice(tiers, age) {
  const a = age ?? ADULT_AGE;
  const hit = tiers.find((t) => a >= (t.min ?? 0) && a <= (t.max ?? 200));
  return hit ? hit.price : null;
}

export function groupPrice(tiers, people) {
  let total = 0;
  const lines = new Map();
  for (const p of people) {
    const price = tierPrice(tiers, p.age);
    if (price === null) throw new Error(`Sin tarifa para ${p.name} (${p.age})`);
    total += price;
    lines.set(price, [...(lines.get(price) || []), p.name]);
  }
  return { total: round2(total), lines: [...lines].map(([price, who]) => ({ price, who })) };
}

export function foodTotal(place) {
  const sub = round2(place.order.reduce((s, o) => s + o.qty * o.price, 0));
  const tax = round2(place.order.reduce((s, o) => s + (o.untaxed ? 0 : o.qty * o.price), 0) * (place.tax ?? 0));
  const tip = round2(sub * (place.tip ?? 0));
  return { sub, tax, tip, total: round2(sub + tax + tip) };
}

// --- Plan resolution -------------------------------------------------------

export const defaultState = (trip) => ({
  v: 1,
  people: trip.people.map(({ id, name, age }) => ({ id, name, age })),
  schedule: {}, variant: {}, optional: {}, pick: {}, removed: {}, legPick: {},
  assumptions: {}, votes: {}, challenge: {}, booked: {}, seen: {}, pos: {}, spent: {},
});

// Rewrites nicknames inside every text. Links, file paths and photo credits stay as they are.
export function renamePeople(db, names) {
  const from = Object.keys(names).filter((k) => names[k] && names[k] !== k);
  if (!from.length) return db;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${from.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  const walk = (v, k) => {
    if (typeof v === 'string') return /^(https?:|assets\/)/.test(v) ? v : v.replace(re, (m) => names[m]);
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === 'object' && k !== 'photos') return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, walk(b, a)]));
    return v;
  };
  return walk(db);
}

export const peopleOf = (db, st) => (st.people?.length ? st.people : db.trip.people);
export const planIdFor = (db, st, iso) => st.schedule?.[iso] || db.trip.schedule[iso];
export const assumption = (db, st, id) => {
  const a = db.assumptions[id];
  if (!a) throw new Error(`Supuesto inexistente: ${id}`);
  const v = st.assumptions?.[id];
  return Number.isFinite(v) ? v : a.value;
};
export const dates = (db) => Object.keys(db.trip.schedule).sort();

const legCost = (db, st, people, leg) => {
  const out = [];
  for (const f of leg.fares || []) {
    const fare = db.fares[f];
    if (!fare) throw new Error(`Tarifa inexistente: ${f}`);
    out.push({ cat: 'transporte', label: fare.label, amount: groupPrice(fare.tiers, people).total, status: fare.status, ref: f });
  }
  for (const c of leg.costs || []) {
    out.push({ cat: c.cat || 'transporte', label: db.assumptions[c.ref].label, amount: round2(assumption(db, st, c.ref) * (c.qty ?? 1)), status: db.assumptions[c.ref].status, ref: c.ref });
  }
  return out;
};

// Between home and a zone, the written route of that zone is better than a straight-line guess.
const WALKABLE = ['casa', 'paulus'];
function zoneLeg(db, a, b) {
  const z = (p) => { const r = db.homeRoutes?.[p.zone]; return r && r.mode !== 'pie' && !WALKABLE.includes(p.zone) ? r : null; };
  const use = (r, side) => { const { steps, note, out, grove, ...base } = r; return { ...base, ...side, generic: true }; };
  if (WALKABLE.includes(a.zone) || a.zone === 'grove') return z(b)?.out ? use(z(b), z(b).out) : null;
  if (WALKABLE.includes(b.zone)) return z(a) ? use(z(a)) : null;
  if (b.zone === 'grove') return z(a)?.grove ? use(z(a), z(a).grove) : null;
  return null;
}

export function resolveLeg(db, st, plan, fromId, toId) {
  const key = `${fromId}>${toId}`;
  const base = plan.legs?.[key] || db.legs?.[key];
  const a = db.places[fromId], b = db.places[toId];
  let leg;
  if (base) {
    leg = { ...base };
    if (base.options) {
      const pickId = st.legPick?.[key] && base.options[st.legPick[key]] ? st.legPick[key] : base.default;
      leg = { ...base, ...base.options[pickId], picked: pickId };
    }
  } else if ((leg = zoneLeg(db, a, b))) {
    // Written per zone in home-routes.json.
  } else {
    // No authored leg: measured walking route when there is one, otherwise an estimate that says so.
    const m = meters(a, b);
    leg = m <= 2200
      ? { mode: 'pie', estimated: !db.routes?.[key] }
      : { mode: 'subte', wait: 6, walk: 12, ride: Math.round(m / 1000 * 2.6), km: 0.9, fares: ['mta'], estimated: true, text: 'Tramo sin planificar: abrí Google Maps para ver la combinación.' };
  }
  const r = db.routes?.[key];
  if (leg.mode === 'pie') {
    leg.km = leg.km ?? r?.km ?? round2((meters(a, b) * 1.3) / 1000);
    leg.walk = leg.walk ?? kmToMin(leg.km);
  }
  if (r?.line) leg.line = r.line;
  leg.total = (leg.walk || 0) + (leg.wait || 0) + (leg.ride || 0);
  return { key, from: fromId, to: toId, ...leg };
}

export function resolveDay(db, st, iso, over = {}) {
  const planId = over.planId || planIdFor(db, st, iso);
  const plan = db.plans[planId];
  if (!plan) throw new Error(`Plan inexistente: ${planId}`);
  const wanted = over.variant || st.variant?.[iso] || 'completa';
  const variant = plan.variants[wanted] ? wanted : 'completa';
  const people = peopleOf(db, st);
  const removed = new Set(st.removed?.[iso] || []);
  const items = [];
  for (const raw of plan.variants[variant].items) {
    const key = `${planId}/${raw.p}`;
    const optOn = !!st.optional?.[key];
    if (removed.has(key)) continue;
    const choices = raw.alt?.length ? [raw.p, ...raw.alt] : null;
    const picked = choices?.includes(st.pick?.[key]) ? st.pick[key] : raw.p;
    const place = db.places[picked];
    if (!place) throw new Error(`Lugar inexistente: ${picked} (${planId})`);
    items.push({ ...raw, key, placeId: picked, place, choices, optOn, active: !raw.opt || optOn });
  }
  // Optional stops do not shape the route unless they were switched on.
  const active = items.filter((i) => i.active);
  const start = plan.start || HOME, end = plan.end || HOME;
  let prev = start;
  for (const it of active) {
    it.leg = it.placeId === prev ? null : resolveLeg(db, st, plan, prev, it.placeId);
    prev = it.placeId;
  }
  const back = prev === end ? null : resolveLeg(db, st, plan, prev, end);
  // Planned time, or later when an added stop pushes the rest of the day.
  let ready = 0;
  for (const it of active) {
    const at = toMin(it.at), arrive = ready + (it.leg?.total || 0);
    it.planned = it.at;
    const eta = ready && arrive > at + 5 ? Math.ceil(arrive / 5) * 5 : at;
    it.at = toHHMM(eta);
    it.late = eta - at;
    ready = eta + (it.dur || 30);
  }

  const lines = [];
  for (const it of items) {
    const optional = !!it.opt;
    const add = (l) => lines.push({ ...l, item: it.key, optional, counted: it.active });
    if (it.place.kind === 'food' && it.place.order) {
      add({ cat: 'comida', label: it.place.name, amount: foodTotal(it.place).total, status: it.place.price_status });
    }
    if (it.tickets !== false && it.place.tickets?.length) {
      const g = groupPrice(it.place.tickets, people);
      const fee = round2((it.place.ticket_fee || 0) * people.length + (it.place.order_fee || 0));
      if (g.total + fee > 0) add({ cat: 'entradas', label: it.place.name, amount: round2(g.total + fee), status: it.place.price_status || it.place.status, breakdown: g.lines, fee });
    }
    for (const c of it.costs || []) {
      const as = db.assumptions[c.ref];
      add({ cat: c.cat, label: as.label, amount: round2(assumption(db, st, c.ref) * (c.qty ?? 1)), status: as.status, ref: c.ref });
    }
    if (it.leg) for (const l of legCost(db, st, people, it.leg)) lines.push({ ...l, item: it.key, optional, counted: true });
  }
  if (back) for (const l of legCost(db, st, people, back)) lines.push({ ...l, item: 'vuelta', optional: false, counted: true });
  for (const c of plan.variants[variant].costs || plan.costs || []) {
    const as = db.assumptions[c.ref];
    lines.push({ cat: c.cat, label: as.label, amount: round2(assumption(db, st, c.ref) * (c.qty ?? 1)), status: as.status, ref: c.ref, optional: false, counted: true });
  }

  const legs = [...active.map((i) => i.leg), back].filter(Boolean);
  const km = round2(legs.reduce((s, l) => s + (l.km || 0), 0) + active.reduce((s, i) => s + (i.inner_km || 0), 0));
  const travel = legs.reduce((s, l) => s + l.total, 0);
  return { iso, planId, plan, variant, items, active, back, legs, lines, km, travel, totals: sumLines(lines) };
}

export function sumLines(lines) {
  const t = { comida: 0, transporte: 0, entradas: 0, total: 0, optional: 0 };
  for (const l of lines) {
    if (l.counted) { t[l.cat] += l.amount; t.total += l.amount; }
    else t.optional += l.amount;
  }
  for (const k of Object.keys(t)) t[k] = round2(t[k]);
  return t;
}

export function tripTotals(db, st) {
  const days = dates(db).map((iso) => resolveDay(db, st, iso));
  const t = { comida: 0, transporte: 0, entradas: 0, total: 0, optional: 0, km: 0 };
  for (const d of days) {
    for (const k of ['comida', 'transporte', 'entradas', 'total', 'optional']) t[k] = round2(t[k] + d.totals[k]);
    t.km = round2(t.km + d.km);
  }
  return { days, totals: t };
}

// Problems worth showing for a resolved day: closed places, wrong weekday, repeated plans.
export function dayWarnings(db, st, day) {
  const out = [];
  for (const it of day.active) {
    const s = openStatus(it.place, day.iso, it.at);
    if (s === 'cerrado') out.push({ key: it.key, text: `${it.place.name} cierra los ${weekdayName(day.iso)}.` });
    if (s === 'fuera-de-hora') out.push({ key: it.key, text: `${it.place.name} está fuera de horario a las ${it.at}.` });
  }
  const twice = dates(db).filter((d) => d !== day.iso && planIdFor(db, st, d) === day.planId);
  if (twice.length) out.push({ text: `Este plan también está puesto el ${twice.map(dayNum).join(' y el ')}.` });
  if (day.plan.long) {
    const all = dates(db), i = all.indexOf(day.iso);
    for (const j of [i - 1, i + 1]) {
      const other = all[j] && db.plans[planIdFor(db, st, all[j])];
      if (other?.long) out.push({ text: `Queda pegado a otra excursión larga (${longDate(all[j])}).` });
    }
  }
  return out;
}
const WEEKDAY_NAMES = { sun: 'domingos', mon: 'lunes', tue: 'martes', wed: 'miércoles', thu: 'jueves', fri: 'viernes', sat: 'sábados' };
export const weekdayName = (iso) => WEEKDAY_NAMES[weekday(iso)];

// Swap: put `planId` on `iso`; if it was on another date, that date receives the displaced plan.
export function assignPlan(db, st, iso, planId) {
  const current = planIdFor(db, st, iso);
  const schedule = { ...st.schedule };
  const other = dates(db).find((d) => d !== iso && planIdFor(db, st, d) === planId);
  schedule[iso] = planId;
  if (other) schedule[other] = current;
  for (const d of Object.keys(schedule)) if (schedule[d] === db.trip.schedule[d]) delete schedule[d];
  return { ...st, schedule };
}

// Index of the next stop: the pointer the family moved by hand, or the clock on the day itself.
export function nextIndex(day, now, pos) {
  if (Number.isInteger(pos)) return Math.max(0, Math.min(pos, day.active.length));
  if (now.date !== day.iso) return 0;
  const t = toMin(now.time);
  let i = 0;
  while (i < day.active.length && toMin(day.active[i].at) <= t) i++;
  return i;
}

// --- Pause and return ------------------------------------------------------

export function nearest(db, origin, test, n = 3) {
  return Object.values(db.places)
    .filter((p) => p.lat && p.id !== origin.id && test(p))
    .map((p) => ({ place: p, m: meters(origin, p) }))
    .sort((a, b) => a.m - b.m)
    .slice(0, n)
    .map((x) => ({ ...x, min: walkMin(x.m) }));
}

export function homeRoute(db, st, place) {
  if (place.id === HOME) return null;
  const z = db.homeRoutes[place.zone];
  if (!z) return null;
  const cost = legCost(db, st, peopleOf(db, st), z).reduce((s, l) => s + l.amount, 0);
  return { ...z, total: (z.walk || 0) + (z.wait || 0) + (z.ride || 0), cost: round2(cost) };
}

// --- Votes, export and import ----------------------------------------------

export function ranking(db, st) {
  const score = new Map();
  for (const [placeId, who] of Object.entries(st.votes || {})) {
    if (db.places[placeId] && who.length) score.set(placeId, who.length);
  }
  return [...score].map(([id, n]) => ({ place: db.places[id], n, who: st.votes[id] }))
    .sort((a, b) => b.n - a.n || a.place.name.localeCompare(b.place.name));
}

export function exportPlan(st) {
  // The exact door never leaves the device: it lives under another storage key and is dropped here too.
  const { home, ...rest } = st;
  return JSON.stringify({ app: 'ny-entre-cinco', exported: new Date().toISOString().slice(0, 10), state: rest });
}

export function importPlan(db, current, text, mode = 'reemplazar') {
  const data = JSON.parse(text);
  if (data?.app !== 'ny-entre-cinco' || typeof data.state !== 'object') throw new Error('El archivo no es un plan de esta guía.');
  const base = defaultState(db.trip), inc = data.state, clean = structuredClone(base);
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  if (Array.isArray(inc.people)) {
    clean.people = base.people.map((p) => {
      const q = inc.people.find((x) => x?.id === p.id) || p;
      return { id: p.id, name: String(q.name || p.name).slice(0, 24), age: Number.isFinite(q.age) ? q.age : null };
    });
  }
  const ids = new Set(clean.people.map((p) => p.id));
  for (const [d, id] of Object.entries(obj(inc.schedule))) if (db.trip.schedule[d] && db.plans[id]) clean.schedule[d] = id;
  for (const [d, v] of Object.entries(obj(inc.variant))) if (db.trip.schedule[d] && VARIANTS[v]) clean.variant[d] = v;
  for (const [k, v] of Object.entries(obj(inc.assumptions))) if (db.assumptions[k] && Number.isFinite(v) && v >= 0) clean.assumptions[k] = v;
  for (const [k, v] of Object.entries(obj(inc.votes))) if (db.places[k] && Array.isArray(v)) clean.votes[k] = v.filter((x) => ids.has(x));
  for (const [k, v] of Object.entries(obj(inc.challenge))) if (ids.has(k) && db.places[v]) clean.challenge[k] = v;
  for (const [k, v] of Object.entries(obj(inc.pick))) if (db.places[v]) clean.pick[k] = v;
  for (const k of ['optional', 'booked', 'seen']) for (const [a, v] of Object.entries(obj(inc[k]))) clean[k][a] = !!v;
  for (const [k, v] of Object.entries(obj(inc.legPick))) clean.legPick[k] = String(v);
  for (const [d, v] of Object.entries(obj(inc.removed))) if (db.trip.schedule[d] && Array.isArray(v)) clean.removed[d] = v.map(String);
  for (const [d, v] of Object.entries(obj(inc.spent))) {
    if (db.trip.schedule[d] && Array.isArray(v)) clean.spent[d] = v.filter((x) => Number.isFinite(x?.amount) && CATS[x.cat]).map((x) => ({ cat: x.cat, amount: x.amount }));
  }
  if (mode === 'votos') {
    const out = structuredClone(current);
    for (const [k, v] of Object.entries(clean.votes)) out.votes[k] = [...new Set([...(out.votes[k] || []), ...v])];
    out.challenge = { ...out.challenge, ...clean.challenge };
    return out;
  }
  return clean;
}
