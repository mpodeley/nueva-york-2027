import * as K from './core.js';
import { createMap } from './map.js';

const $ = (s, el = document) => el.querySelector(s);
// Escape for HTML and keep every number on the same line as its unit.
const glue = (s) => String(s ?? '').replace(/\bUSD (?=\d)/g, 'USD\u00a0').replace(/(\d) (?=(min|km|m|cm|h|°C|×)\b|°C)/g, '$1\u00a0');
const esc = (s) => glue(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const STORE = 'ny27-plan', HOME_STORE = 'ny27-casa';
const inline = globalThis.__NY27__; // The single-file build carries its data here.

// --- Icons -----------------------------------------------------------------
const icon = (d, size = 24) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true">${d}</svg>`;
const I = {
  pie: '<circle cx="13" cy="4" r="1.6"/><path d="M13 8l-3 6 4 3v5M10 14l-3 7M12.5 8.5L8 10v3M13 8.5l3 3h3"/>',
  subte: '<rect x="5" y="3" width="14" height="14"/><path d="M5 11h14M8 21l2-4M16 21l-2-4M8.5 14h.01M15.5 14h.01"/>',
  ferry: '<path d="M3 16h18l-2 4H5zM6 16v-5h12v5M9 11V6h6v5M12 6V3"/>',
  auto: '<path d="M3 16v-4l3-6h12l3 6v4zM3 12h18M7 16v3M17 16v3"/>',
  comer: '<path d="M7 3v18M4 3v5q0 3 3 3t3-3V3M17 21V3q-4 2-4 8h4"/>',
  plata: '<path d="M3 6h18v12H3zM12 9.5v5M9 12h6"/>',
  mapa: '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/>',
  hoy: '<path d="M4 5h16v16H4zM4 10h16M8 2v5M16 2v5"/>',
  mas: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>',
  close: '<path d="M5 5l14 14M19 5L5 19"/>',
  reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};
I.path = I.tren = I.bus = I.subte; I.van = I.auto;
const MODE = { pie: 'A pie', subte: 'Subte', path: 'PATH', ferry: 'Ferry', auto: 'Auto', van: 'Vehículo reservado', bus: 'Bus', tren: 'Tren' };
const STATUS = {
  verificado: ['', 'Verificado'], 'a-reconfirmar': ['re', 'A reconfirmar'], estimado: ['es', 'Estimado'],
};
const tag = (s, extra = '') => { const [c, t] = STATUS[s] || STATUS.estimado; return `<span class="tag ${c}">${t}${extra}</span>`; };
const isoText = (iso) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

// --- State -----------------------------------------------------------------
let source, db, st, iso, view = 'hoy', filter = { comer: true, descanso: false, bano: false }, mapApi, basemap;
const params = new URLSearchParams(location.search);
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
// Each phone can use its own nicknames: the texts follow them.
const localize = () => { db = K.renamePeople(source, Object.fromEntries(source.trip.people.map((p) => [p.name, st.people.find((x) => x.id === p.id)?.name]))); };
const persist = () => { localize(); try { localStorage.setItem(STORE, JSON.stringify(st)); } catch { toast('No se pudo guardar en este dispositivo.'); } };
const now = () => K.nowInNewYork(db.trip.tz, params.get('now'));
const day = () => K.resolveDay(db, st, iso);
const home = () => {
  const exact = load(HOME_STORE)?.address || db.trip.stay?.address;
  return exact ? { ...db.places[K.HOME], mapQuery: exact } : db.places[K.HOME];
};
const asPlace = (p) => (p.id === K.HOME ? home() : p);

function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3200);
}
function update(fn, message) {
  const y = scrollY; fn(st); persist(); render(); scrollTo(0, y); if (message) toast(message);
}
const put = (bag, key, value) => { if (value === undefined || value === null || value === false) delete st[bag][key]; else st[bag][key] = value; };

// --- Pieces ----------------------------------------------------------------
const lineStyle = (plan) => `--line:${plan.color};--line-ink:${plan.ink || '#fff'}`;
const gmaps = (a, b, mode, text = 'Google Maps') => `<a class="link" target="_blank" rel="noopener" href="${esc(K.mapsUrl(asPlace(a), asPlace(b), K.GMODE[mode] || 'transit'))}">${text}</a>`;
const itemCost = (d, key) => K.round2(d.lines.filter((l) => l.item === key && l.cat !== 'transporte').reduce((s, l) => s + l.amount, 0));
const legMoney = (d, key) => K.round2(d.lines.filter((l) => l.item === key && l.cat === 'transporte').reduce((s, l) => s + l.amount, 0));
const thumb = (p, wide) => { const ph = db.photos[p.id]?.[0]; return ph ? `<img class="${wide ? 'wide' : 'thumb'}" src="${esc(wide ? ph.src : ph.thumb)}" alt="${esc(p.name)}" loading="lazy" decoding="async" width="480" height="270">` : ''; };
const ROLE = { almuerzo: 'Almuerzo', bocado: 'Para probar', cena: 'Cena', desayuno: 'Desayuno' };

function legBlock(d, leg, key) {
  const a = db.places[leg.from], b = db.places[leg.to], cost = legMoney(d, key);
  const split = leg.mode === 'pie' ? '' : [['caminar', leg.walk], ['esperar', leg.wait], ['viajar', leg.ride]].filter((x) => x[1]).map(([t, m]) => `${t}\u00a0${m}\u00a0min`).join(' · ');
  const opts = leg.options ? `<div class="votes" role="group" aria-label="Forma de viajar">${Object.entries(leg.options).map(([id, o]) => `<button data-act="leg" data-key="${esc(leg.key)}" data-id="${id}" aria-pressed="${leg.picked === id}">${esc(o.label)}</button>`).join('')}</div>` : '';
  return `<li class="leg">
    <b>${MODE[leg.mode]} · ${K.duration(leg.total)}</b>${leg.km ? ` · ${leg.km.toFixed(1)} km a pie` : ''}${cost ? ` · ${K.usd(cost)}` : ''}
    ${leg.text ? `<p>${esc(leg.text)}</p>` : ''}${split ? `<p>${split}</p>` : ''}${leg.estimated ? '<p>Tiempo y distancia calculados en línea recta con un 30% extra.</p>' : ''}
    ${opts}${gmaps(a, b, leg.mode, 'Navegar este tramo')}</li>`;
}

function itemRow(d, it, n, idx, next) {
  const cost = itemCost(d, it.key), gone = it.active && idx < next;
  const role = ROLE[it.role];
  const warn = K.dayWarnings(db, st, d).filter((w) => w.key === it.key);
  return `<li class="stop ${it.active ? '' : 'off'} ${gone ? 'gone' : ''}" id="s-${esc(it.placeId)}">
    <span class="dot num">${it.active ? n : '+'}</span>
    <button class="head" data-act="place" data-id="${esc(it.placeId)}" data-at="${it.at}"><h3>${esc(it.title || it.place.name)}</h3><span class="num">${it.at}</span></button>
    <p class="small soft meta"><span>${[role || (it.opt ? 'Extra' : ''), it.title ? it.place.name : '', K.duration(it.dur || 30)].filter(Boolean).map(esc).join(' · ')}</span>${cost ? `<span class="num"><b>${K.usd(cost)}</b> los cinco</span>` : '<span>Gratis</span>'}</p>
    ${it.role ? '' : thumb(it.place)}
    ${it.note ? `<p>${esc(it.note)}</p>` : ''}
    ${it.active && it.late > 0 ? `<p class="small soft">Estaba a las ${it.planned}; se corre por lo que sumaste.</p>` : ''}
    ${warn.map((w) => `<p class="warn small">${esc(w.text)}</p>`).join('')}
    <div class="meta">
      ${it.opt ? `<button class="link" data-act="opt" data-key="${esc(it.key)}">${it.optOn ? 'Sacar del día' : `Sumar al día${cost ? ` (${K.usd(cost)})` : ''}`}</button>` : ''}
      ${it.choices ? `<button class="link" data-act="alts" data-key="${esc(it.key)}">Cambiar de lugar</button>` : ''}
      ${!it.opt && !it.role && it.active ? `<button class="link" data-act="drop" data-key="${esc(it.key)}">Saltear</button>` : ''}
    </div></li>`;
}

// --- Views -----------------------------------------------------------------
function renderSign(d) {
  const all = K.dates(db), i = all.indexOf(iso);
  $('#sign').style = lineStyle(d.plan);
  $('#sign').innerHTML = `<div class="sign-in"><span class="bullet">${K.dayNum(iso)}</span>
    <div><h1>${K.longDate(iso).replace(',', '')}</h1><p>${esc(d.plan.area)}</p></div>
    <div class="steps"><button data-act="day" data-iso="${all[i - 1] || ''}" ${i ? '' : 'disabled'} aria-label="Día anterior">${icon(I.prev)}</button><button data-act="day" data-iso="${all[i + 1] || ''}" ${i < all.length - 1 ? '' : 'disabled'} aria-label="Día siguiente">${icon(I.next)}</button></div></div>`;
}

const tripLine = () => `<nav class="trip" aria-label="Elegir fecha">${K.dates(db).map((x) => {
  const p = db.plans[K.planIdFor(db, st, x)];
  return `<button data-act="day" data-iso="${x}" ${x === iso ? 'aria-current="date"' : ''} aria-label="${K.longDate(x)}: ${esc(p.title)}"><span class="bullet" style="${lineStyle(p)}">${K.dayNum(x)}</span>${K.shortDay(x)}</button>`;
}).join('')}</nav>`;

function nextCard(d) {
  const n = K.nextIndex(d, now(), st.pos[iso]);
  const cur = n > 0 ? d.active[n - 1] : null;
  const it = d.active[n];
  if (!it) {
    const h = cur && K.homeRoute(db, st, cur.place);
    return `<section class="next"><h2 class="title">${d.plan.end ? 'Buen viaje' : 'A casa'}</h2>
      ${d.back ? `<ul class="facts">${legFact(d, d.back, 'vuelta')}</ul>` : h ? `<p>${esc(h.text)}</p>` : ''}
      <p class="note">${esc(d.plan.night || '')}</p>
      <div class="row"><button class="btn" data-act="pos" data-n="${n - 1}">Volver a la parada anterior</button></div></section>`;
  }
  const food = it.role ? it : d.active.slice(n).find((x) => x.role && x.place.kind === 'food');
  const cost = itemCost(d, it.key) + legMoney(d, it.key);
  const foodText = food ? (food === it ? `Pedimos: ${food.place.order.slice(0, 2).map((o) => `${o.qty} × ${o.item.replace(/ \([^)]*\)/g, '')}`).join(', ')}` : `${ROLE[food.role] || 'Comemos'} ${food.at} en ${food.place.name} (${K.usd(K.foodTotal(food.place).total)})`) : 'Ya no quedan comidas planeadas para hoy';
  return `<section class="next" aria-label="Próxima parada">
    <p class="when"><span>Próxima parada${cur || !it.leg ? '' : ' desde casa'}</span><span class="num">${it.at}</span></p>
    <h2 class="title">${esc(it.title || it.place.name)}</h2>
    <ul class="facts">
      ${it.leg ? legFact(d, it.leg, it.key) : ''}
      <li>${icon(I.comer)}<span>${esc(foodText)}</span></li>
      <li>${icon(I.plata)}<span>${cost ? `<b>${K.usd(cost)}</b> los cinco, ${[itemCost(d, it.key) ? (it.role ? 'comida' : 'entrada') : '', legMoney(d, it.key) ? 'viaje' : ''].filter(Boolean).join(' y ')}` : 'Gratis'}</span></li>
    </ul>
    <div class="row"><a class="btn solid" target="_blank" rel="noopener" href="${esc(it.leg ? K.mapsUrl(cur ? asPlace(cur.place) : home(), asPlace(it.place), K.GMODE[it.leg.mode]) : K.searchUrl(it.place))}">${it.leg ? 'Cómo llegar' : 'Ver en Google Maps'}</a>
    <button class="btn" data-act="pos" data-n="${n + 1}">Ya llegamos</button></div>
    ${n > 0 ? `<button class="link" data-act="pos" data-n="${n - 1}">Volver una parada atrás</button>` : ''}
  </section>`;
}
const legFact = (d, leg, key) => `<li>${icon(I[leg.mode])}<span><b>${K.duration(leg.total)}</b>${leg.text ? `, ${esc(leg.short || leg.text)}` : ` ${MODE[leg.mode].toLowerCase()}${leg.km ? `, ${leg.km.toFixed(1)} km` : ''}`}</span></li>`;

const variantSeg = (d) => `<div class="seg" role="group" aria-label="Versión del día">${Object.entries(K.VARIANTS).filter(([id]) => d.plan.variants[id]).map(([id, t]) => `<button data-act="variant" data-id="${id}" aria-pressed="${d.variant === id}">${t}</button>`).join('')}</div>`;

function viewHoy() {
  const d = day(), n = K.nextIndex(d, now(), st.pos[iso]);
  const general = K.dayWarnings(db, st, d).filter((w) => !w.key);
  let k = 0, a = -1;
  const rows = d.items.map((it) => {
    if (it.active) { k++; a++; }
    return (it.active && it.leg ? legBlock(d, it.leg, it.key) : '') + itemRow(d, it, k, a, n);
  }).join('');
  const spent = (st.spent[iso] || []).reduce((s, x) => s + x.amount, 0);
  const v = d.plan.variants[d.variant];
  return `${tripLine()}${nextCard(d)}
    <div class="stats"><div><b>${d.km.toFixed(1)} km</b>a pie</div><div><b>${K.duration(d.travel)}</b>en traslados</div><button data-act="tab" data-id="plata"><b>${K.usd(d.totals.total)}</b>los cinco</button></div>
    <section><h2 class="title">${esc(d.plan.title)}</h2><p>${esc(v.summary || d.plan.summary)}</p>${variantSeg(d)}
      ${general.map((w) => `<p class="warn">${esc(w.text)}</p>`).join('')}
      <button class="link" data-act="swap">Cambiar por otro plan</button></section>
    ${flightsOf(iso).map((f) => `<section><h2>El vuelo</h2>${flightText(f)}</section>`).join('')}
    <section><h2>El recorrido</h2><ol class="strip">${rows}${d.back ? legBlock(d, d.back, 'vuelta') + `<li class="stop"><span class="dot">${icon(I.next, 18)}</span><div class="head"><h3>${esc(d.plan.end ? db.places[d.plan.end].name : 'Casa')}</h3><span class="num">${endTime(d)}</span></div></li>` : ''}</ol>
      ${(st.removed[iso] || []).length ? '<button class="link" data-act="restore">Recuperar lo que salteamos</button>' : ''}</section>
    ${(d.plan.compare || []).map(compareBlock).join('')}
    ${d.plan.missions?.length ? `<section><h2>Consignas</h2><ul class="list">${d.plan.missions.map((m) => `<li><h3>${esc(m.who.map((w) => name(w)).join(' y '))}: ${esc(m.title)}</h3><p>${esc(m.text)}</p></li>`).join('')}</ul></section>` : ''}
    ${watchOf(d.planId).length ? `<section><h2>Para ver antes del viaje</h2><ul class="list">${watchOf(d.planId).map(watchItem).join('')}</ul><button class="link" data-act="previa">Ver la lista completa</button></section>` : ''}
    ${d.plan.night ? `<section><h2>Para comentar a la noche</h2><p>${esc(d.plan.night)}</p></section>` : ''}
    ${d.plan.tips?.length ? `<section><h2>Antes de salir</h2><ul class="bul">${d.plan.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>` : ''}
    <section><h2>Gasto real</h2><p>${spent ? `Anotamos ${K.usd2(spent)} de ${K.usd2(d.totals.total)} previstos.` : `Hay ${K.usd2(d.totals.total)} previstos. Todavía no anotamos nada.`}</p>
      <div class="row"><button class="btn" data-act="spend">Anotar un gasto</button>${spent ? '<button class="btn" data-act="unspend">Borrar el último</button>' : ''}</div></section>`;
}
const endTime = (d) => { const l = d.active.at(-1); return l && d.back ? K.toHHMM(K.toMin(l.at) + (l.dur || 30) + d.back.total) : ''; };
const name = (id) => K.peopleOf(db, st).find((p) => p.id === id)?.name || id;

// Films and series to watch at home before the trip, one or two per day.
const watchOf = (planId) => db.watch.filter((w) => w.plan === planId);
const watchItem = (w) => `<li><label class="check"><input type="checkbox" data-act="seen" data-id="${esc(w.id)}" ${st.seen[w.id] ? 'checked' : ''}><span><b>${esc(w.title)}</b><br><span class="small soft">${[w.original === w.title ? '' : w.original, w.year, w.kind, w.min ? `${w.kind?.startsWith('Serie') ? 'hasta ' : ''}${w.min} min` : '', w.age ? `desde ${w.age} años` : ''].filter(Boolean).map(esc).join(' · ')}</span></span></label><p>${esc(w.text)}</p><div class="meta"><a class="link" target="_blank" rel="noopener" href="https://www.justwatch.com/ar/buscar?q=${encodeURIComponent(w.title)}">Dónde verla</a><a class="link" target="_blank" rel="noopener" href="${esc(w.source)}">Fuente</a></div></li>`;
const flightsOf = (date) => db.trip.flights.filter((f) => f.date === date);
const flightText = (f) => `<p><b>${esc(f.what)}</b> a las <span class="num">${esc(f.at)}</span>${f.number ? `, vuelo ${esc(f.number)}` : ''}.</p>${f.note ? `<p>${esc(f.note)}</p>` : ''}`;

function compareBlock(c) {
  return `<section><h2>${esc(c.title)}</h2>${c.text ? `<p>${esc(c.text)}</p>` : ''}<ul class="cmp">${c.options.map((o) => `<li class="${o.chosen ? 'on' : ''}"><h3>${esc(o.name)}${o.chosen ? ' (elegido)' : ''}</h3><dl class="kv small">${o.rows.map(([k, v]) => `<dt class="soft">${esc(k)}</dt><dd><b>${esc(v)}</b></dd>`).join('')}</dl>${o.text ? `<p class="small">${esc(o.text)}</p>` : ''}${o.source ? `<a class="link small" target="_blank" rel="noopener" href="${esc(o.source)}">Fuente</a>` : ''}</li>`).join('')}</ul></section>`;
}

function viewMapa() {
  const d = day();
  const legs = [...d.active.map((i) => i.leg), d.back].filter(Boolean);
  const toggles = { comer: 'Comer', descanso: 'Sentarse', bano: 'Baños' };
  const near = extras(d, { comer: true, descanso: true, bano: true });
  const list = (type) => near.filter((x) => x.type === type);
  return `${tripLine()}<div id="map" class="mapbox" role="region" aria-label="Mapa del día"></div>
    <div class="chips"><button class="chip" data-act="locate">Dónde estoy</button>${Object.entries(toggles).map(([id, t]) => `<button class="chip" data-act="filter" data-id="${id}" aria-pressed="${filter[id]}">${t}</button>`).join('')}</div>
    <section><h2>Tramo por tramo</h2><ol class="list">${legs.map((l, i) => {
    const b = asPlace(db.places[l.to]);
    return `<li><h3>${i + 1 <= d.active.length && l.to !== K.HOME ? `${d.active.findIndex((x) => x.placeId === l.to) + 1}. ` : ''}${esc(b.name)}</h3><p class="small soft">${esc(b.address)}</p><p class="small">${MODE[l.mode]}, ${K.duration(l.total)}</p>${gmaps(db.places[l.from], db.places[l.to], l.mode, 'Abrir en Google Maps')}</li>`;
  }).join('')}</ol></section>
    ${[['bano', 'Baños cerca del recorrido'], ['descanso', 'Dónde sentarse'], ['comer', 'Dónde comer']].map(([t, h]) => (list(t).length ? `<section><h2>${h}</h2><ul class="list">${list(t).map((x) => `<li><button class="link" data-act="place" data-id="${esc(x.place.id)}">${esc(x.place.name)}</button><p class="small soft">${esc(x.place.address)}${x.place.hours_text ? ` · ${esc(x.place.hours_text)}` : ''}</p></li>`).join('')}</ul></section>` : '')).join('')}`;
}

const isBath = (p) => p.kind === 'amenity' && p.type !== 'descanso';
const isRest = (p) => p.kind === 'amenity' && p.type !== 'bano';
function extras(d, on) {
  const inPlan = new Set(d.active.map((i) => i.placeId));
  const near = (p, max) => d.active.some((i) => i.place.lat && K.meters(i.place, p) < max);
  const out = [];
  for (const p of Object.values(db.places)) {
    if (!p.lat || inPlan.has(p.id)) continue;
    if (on.comer && p.kind === 'food' && near(p, 700)) out.push({ place: p, type: 'comer', glyph: 'C' });
    else if (on.bano && isBath(p) && near(p, 700)) out.push({ place: p, type: 'bano', glyph: 'B' });
    else if (on.descanso && isRest(p) && near(p, 700)) out.push({ place: p, type: 'descanso', glyph: 'S' });
  }
  return out;
}

async function mountMap() {
  const el = $('#map'); if (!el) return;
  try {
    basemap ??= inline?.basemap || await (await fetch('data/basemap.json')).json();
    if (!$('#map') || $('#map') !== el) return;
    await document.fonts?.ready;
    mapApi = createMap(el, basemap);
    drawMap(true);
  } catch (e) {
    console.error(e);
    el.outerHTML = '<p class="pad note">El mapa no cargó. La lista de abajo tiene todas las direcciones y los enlaces para navegar.</p>';
  }
}
function drawMap(fit) {
  if (!mapApi) return;
  const d = day();
  const stops = d.active.map((it, i) => ({ place: it.place, n: i + 1 }));
  const legs = [...d.active.map((i) => i.leg), d.back].filter((l) => l && l.mode === 'pie' || l && l.from !== K.HOME && l.to !== K.HOME)
    .map((l) => ({ ...l, a: db.places[l.from], b: db.places[l.to] }));
  const pts = mapApi.draw({ stops, legs, extras: extras(d, filter), colour: d.plan.color, ink: d.plan.ink || '#fff', onPick: (id) => openPlace(id) });
  if (fit) mapApi.fit(pts);
}

// The branch is only worth a line when it adds something to the address.
const where = (p) => (p.branch && !p.branch.includes(p.address.split(' ')[0]) ? `${p.branch} · ${p.address}` : p.address);

// Food tab
function dishCard(p, slot, it, inSheet) {
  const f = K.foodTotal(p), people = K.peopleOf(db, st), voters = st.votes[p.id] || [];
  const backup = p.fixed_backup && db.places[p.fixed_backup];
  const hours = p.hours?.[K.weekday(iso)];
  return `<li class="dish"><p class="slot">${slot}${it?.at ? ` · ${it.at}` : ''}</p>
    ${inSheet ? '' : `<h2>${esc(p.name)}</h2><p class="small soft">${esc(where(p))}</p>`}
    <ul class="bul">${p.order.map((o) => `<li>${o.qty} × ${esc(o.item)} <span class="soft num">USD ${o.price.toFixed(2)}</span></li>`).join('')}</ul>
    <p><b class="num">${K.usd2(f.total)}</b> los cinco${f.tax || f.tip ? `, con ${[f.tax ? `impuesto (${f.tax.toFixed(2)})` : '', f.tip ? `propina (${f.tip.toFixed(2)})` : ''].filter(Boolean).join(' y ')}` : ''}. Son ${K.usd2(f.total / people.length)} por persona.</p>
    <p class="small">${[p.walk_min != null ? `Desvío: ${p.walk_min} min a pie` : '', hours ? (hours === 'closed' ? 'Cierra este día' : `Hoy ${hours.replace(/-/g, '–')}`) : 'Horario sin confirmar', p.queue ? `Cola ${p.queue}` : ''].filter(Boolean).join(' · ')}</p>
    ${db.tasting.stops.filter((t) => t.place === p.id).map((t) => `<p class="small"><b>${esc(t.who)}:</b> ${esc(t.text)} <a target="_blank" rel="noopener" href="${esc(t.url)}">Ver</a></p>`).join('')}
    ${p.sit ? `<p class="small">${esc(p.sit)}</p>` : ''}${backup ? `<p class="small">Si hay cola o no está: <button class="link" data-act="place" data-id="${esc(backup.id)}">${esc(backup.name)}</button></p>` : ''}
    <p>${tag(p.price_status, ' (precios)')}</p>
    <p class="small soft">¿A quién le gustó?</p><div class="votes" role="group" aria-label="Votos para ${esc(p.name)}">${people.map((x) => `<button data-act="vote" data-id="${esc(p.id)}" data-who="${x.id}" aria-pressed="${voters.includes(x.id)}">${esc(x.name)}</button>`).join('')}</div>
    <div class="meta">${it?.choices ? `<button class="link" data-act="alts" data-key="${esc(it.key)}">Cambiar de lugar</button>` : ''}${inSheet ? '' : `<a class="link" target="_blank" rel="noopener" href="${esc(K.searchUrl(p))}">Ver en Google Maps</a><button class="link" data-act="place" data-id="${esc(p.id)}">Más datos</button>`}</div></li>`;
}

function challengeBlock() {
  const c = db.challenge, people = K.peopleOf(db, st);
  const rows = c.stops.map((s) => ({ ...s, place: db.places[s.place] }));
  const sum = K.round2(rows.reduce((t, r) => t + K.foodTotal(r.place).total, 0));
  const tally = rows.map((r) => ({ r, who: people.filter((p) => st.challenge[p.id] === r.place.id) })).sort((a, b) => b.who.length - a.who.length);
  return `<section><h2 class="title">Desafío Chinatown: ${K.usd(c.budget)} para cinco</h2><p>${esc(c.intro)}</p>
    <ol class="ordered">${rows.map((r) => `<li><h3>${esc(r.role)}: ${esc(r.place.name)}</h3><p>${r.place.order.map((o) => `${o.qty} × ${esc(o.item)} (USD ${o.price.toFixed(2)})`).join(', ')}.</p><p class="small soft">${esc(r.text)}</p></li>`).join('')}</ol>
    <dl class="kv num">${rows.map((r) => `<dt>${esc(r.place.name)}</dt><dd>${K.usd2(K.foodTotal(r.place).total)}</dd>`).join('')}<dt class="sum">Total con impuestos</dt><dd class="sum">${K.usd2(sum)}</dd><dt>Queda del presupuesto</dt><dd>${K.usd2(c.budget - sum)}</dd></dl>
    <p class="small">${esc(c.note)}</p>
    <h3>¿Cuál fue tu bocado favorito?</h3>
    ${people.map((p) => `<div><p class="small">${esc(p.name)}</p><div class="votes">${rows.map((r) => `<button data-act="fav" data-who="${p.id}" data-id="${esc(r.place.id)}" aria-pressed="${st.challenge[p.id] === r.place.id}">${esc(r.short)}</button>`).join('')}</div></div>`).join('')}
    ${Object.keys(st.challenge).length ? `<h3>Resultado</h3><ol class="ordered">${tally.map((x) => `<li>${esc(x.r.place.name)}: ${x.who.length} ${x.who.length === 1 ? 'voto' : 'votos'}${x.who.length ? ` (${x.who.map((p) => esc(p.name)).join(', ')})` : ''}</li>`).join('')}</ol>` : ''}
  </section>`;
}

function tastingBlock() {
  const T = db.tasting, dateOf = (plan) => K.dates(db).find((x) => K.planIdFor(db, st, x) === plan);
  return `<section id="youtubers"><h2>${esc(T.title)}</h2><p>${esc(T.intro)}</p><ul class="list">${T.stops.map((t) => { const x = dateOf(t.plan); return `<li><h3>${esc(db.places[t.place].name)}</h3><p class="small soft">${x ? `${K.shortDay(x)} ${K.dayNum(x)} · ` : ''}${esc(t.who)}</p><p>${esc(t.text)}</p><p class="small">${esc(t.video)}</p><div class="meta"><a class="link" target="_blank" rel="noopener" href="${esc(t.url)}">${t.url.includes('youtube') ? 'Ver el fragmento' : 'Ver sus paradas'}</a><button class="link" data-act="place" data-id="${esc(t.place)}">Más datos</button></div></li>`; }).join('')}</ul><p class="small">${esc(T.note)} <a target="_blank" rel="noopener" href="${esc(T.noteSource)}">Fuente</a></p></section>`;
}

function viewComer() {
  const d = day(), rank = K.ranking(db, st);
  const food = d.items.filter((i) => i.place.kind === 'food');
  const plan = d.plan.practical && db.places[d.plan.practical];
  return `${tripLine()}
    <section class="next"><h2 class="title">Qué comemos el ${K.longDate(iso).split(',')[0]}</h2><p>${d.totals.comida ? `${K.usd2(d.totals.comida)} de comida los cinco, desayuno incluido.` : ''} ${esc(d.plan.foodNote || '')}</p>
    <ul class="list">${food.map((i) => dishCard(i.place, `${ROLE[i.role] || 'Comida'}${i.opt && !i.optOn ? ' (opcional)' : ''}`, i)).join('')}${plan && !food.some((i) => i.placeId === plan.id) ? dishCard(plan, 'Alternativa práctica') : ''}</ul></section>
    ${d.planId === db.challenge.plan ? challengeBlock() : ''}
    ${tastingBlock()}
    <section><h2>Ranking familiar</h2>${rank.length ? `<ol class="ordered">${rank.map((r) => `<li><b>${esc(r.place.name)}</b>: ${r.n} ${r.n === 1 ? 'voto' : 'votos'} (${r.who.map((w) => esc(name(w))).join(', ')})</li>`).join('')}</ol>` : '<p>Tocá tu apodo en lo que te haya gustado y se arma el ranking del viaje.</p>'}
    ${d.planId === db.challenge.plan ? '' : `<button class="link" data-act="day" data-iso="${K.dates(db).find((x) => K.planIdFor(db, st, x) === db.challenge.plan) || iso}">Ir al desafío Chinatown</button>`}</section>`;
}

// Money tab
function viewPlata() {
  const t = K.tripTotals(db, st), T = t.totals, d = day(), max = Math.max(...t.days.map((x) => x.totals.total));
  const cont = K.round2(T.total * (K.assumption(db, st, 'colchon') / 100));
  const lines = (list) => `<dl class="kv small num">${list.map((l) => `<dt>${esc(l.label)}${l.status && l.status !== 'verificado' ? ` <span class="soft">(${STATUS[l.status]?.[1].toLowerCase() || 'estimado'})</span>` : ''}</dt><dd>${K.usd2(l.amount)}</dd>`).join('')}</dl>`;
  const planned = new Set(K.dates(db).map((x) => K.planIdFor(db, st, x)));
  const res = db.reservations.map((r) => ({ ...r, on: !r.plan || planned.has(r.plan) })).sort((a, b) => a.when.localeCompare(b.when));
  const resItem = (r) => `<li><label class="check"><input type="checkbox" data-act="booked" data-id="${esc(r.id)}" ${st.booked[r.id] ? 'checked' : ''}><span><b>${esc(r.what)}</b><br><span class="small">${isoText(r.when)}${r.whenNote ? `, ${esc(r.whenNote)}` : ''}. ${esc(r.note || '')}</span></span></label>${r.url ? `<a class="link" target="_blank" rel="noopener" href="${esc(r.url)}">${esc(r.where || 'Sitio oficial')}</a>` : ''}</li>`;
  return `<section class="next"><p class="when"><span>Los cinco, once días</span></p><p class="big num" id="trip-total">${K.usd(T.total)}</p>
    <p>Sin vuelos ni alojamiento. Con un margen de ${K.assumption(db, st, 'colchon')}% para imprevistos son <b class="num">${K.usd(T.total + cont)}</b>.</p>
    <dl class="kv num">${Object.entries(K.CATS).map(([k, n]) => `<dt><i class="key c-${k}"></i>${n}</dt><dd>${K.usd(T[k])}</dd>`).join('')}<dt class="sum">Total previsto</dt><dd class="sum">${K.usd(T.total)}</dd><dt class="soft">Extras opcionales sin sumar</dt><dd class="soft">${K.usd(T.optional)}</dd></dl></section>
    <section><h2>Día por día</h2><ul class="list">${t.days.map((x) => `<li><button data-act="day" data-iso="${x.iso}" style="width:100%"><span class="when" style="display:flex;justify-content:space-between;gap:10px"><span><b>${K.shortDay(x.iso)} ${K.dayNum(x.iso)}</b> · ${esc(x.plan.short)}</span><b class="num nowrap">${K.usd(x.totals.total)}</b></span><span class="bar" style="width:${Math.max(4, x.totals.total / max * 100)}%">${Object.keys(K.CATS).map((k) => `<i class="c-${k}" style="flex:${x.totals[k]}"></i>`).join('')}</span></button></li>`).join('')}</ul></section>
    <section><h2>Detalle del ${K.longDate(iso).replace(',', '')}</h2>${lines(d.lines.filter((l) => l.counted))}<dl class="kv num"><dt class="sum">Total del día</dt><dd class="sum" id="day-total">${K.usd2(d.totals.total)}</dd></dl>
      ${d.lines.some((l) => !l.counted) ? `<h3>Opcionales sin sumar</h3>${lines(d.lines.filter((l) => !l.counted))}` : ''}
      ${d.lines.filter((l) => l.breakdown).map((l) => `<p class="small">${esc(l.label)}: ${l.breakdown.map((b) => `${b.who.map(esc).join(', ')} ${K.usd2(b.price)}`).join('; ')}${l.fee ? `; cargos ${K.usd2(l.fee)}` : ''}.</p>`).join('')}</section>
    <section><h2>Reservas</h2><ul class="list">${res.filter((r) => r.on).map(resItem).join('')}</ul>
      ${res.some((r) => !r.on) ? `<details><summary>Solo si cambiamos de plan</summary><div class="in"><ul class="list">${res.filter((r) => !r.on).map(resItem).join('')}</ul></div></details>` : ''}</section>`;
}

// More tab
function viewMas() {
  const people = K.peopleOf(db, st), addr = load(HOME_STORE)?.address || '';
  const groups = {};
  for (const [id, a] of Object.entries(db.assumptions)) (groups[a.group] ||= []).push({ id, ...a });
  const pend = db.findings.filter((f) => f.status !== 'verificado').sort((a, b) => (a.recheck_on || '9').localeCompare(b.recheck_on || '9'));
  const seen = new Map();
  for (const p of Object.values(db.places)) for (const s of p.sources || []) if (s.url && !seen.has(s.url)) seen.set(s.url, { what: p.name, checked: s.checked });
  for (const f of db.findings) if (f.source && !seen.has(f.source)) seen.set(f.source, { what: f.topic, checked: f.checked });
  const D = (id, t, body) => `<details id="${id}"><summary>${t}</summary><div class="in">${body}</div></details>`;
  return `<section class="next"><h2 class="title">Ajustes del viaje</h2><p class="soft">Todo queda guardado en este celular.</p></section><section>
    ${D('previa', `Pelis y series para antes del viaje (${db.watch.filter((w) => st.seen[w.id]).length} de ${db.watch.length})`, `<p>${esc(db.watchIntro)}</p>${K.dates(db).map((x) => [x, watchOf(K.planIdFor(db, st, x))]).filter(([, l]) => l.length).map(([x, l]) => `<h3>${K.shortDay(x)} ${K.dayNum(x)} · ${esc(db.plans[K.planIdFor(db, st, x)].short)}</h3><ul class="list">${l.map(watchItem).join('')}</ul>`).join('')}`)}
    ${D('datos', 'Casa y vuelos', `${db.trip.flights.map((f) => `<h3>${K.longDate(f.date)}</h3>${flightText(f)}`).join('')}<h3>Casa</h3><p>${esc(db.trip.stay.address || db.places[K.HOME].address)}</p><p class="small">Entrada desde las ${esc(db.trip.stay.checkin)}, salida hasta las ${esc(db.trip.stay.checkout)}. El código de la puerta está en la app de Airbnb.</p><a class="link" target="_blank" rel="noopener" href="${esc(K.searchUrl(home()))}">Ver en Google Maps</a>`)}
    ${D('planes', 'Cambiar los planes de lugar', `<ul class="list">${K.dates(db).map((x) => { const p = db.plans[K.planIdFor(db, st, x)]; return `<li><b>${K.shortDay(x)} ${K.dayNum(x)}</b> · ${esc(p.title)}${p.fixed ? '' : `<br><button class="link" data-act="swap" data-iso="${x}">Cambiar</button>`}</li>`; }).join('')}</ul>${Object.keys(st.schedule).length ? '<button class="btn" data-act="reset-plan">Volver al orden original</button>' : ''}`)}
    ${D('alternativas', 'Alternativas de excursión', `<ul class="list">${Object.values(db.plans).filter((p) => p.alternative).map((p) => `<li><h3>${esc(p.title)}</h3><p>${esc(p.summary)}</p><p><b>Reemplaza:</b> ${esc(p.alternative.replaces)}</p><p><b>Qué perdemos:</b> ${esc(p.alternative.lose)}</p><p class="num"><b>${K.usd(K.resolveDay(db, st, p.alternative.date, { planId: p.id, variant: 'completa' }).totals.total)}</b> los cinco, contra ${K.usd(K.resolveDay(db, st, p.alternative.date, { planId: db.trip.schedule[p.alternative.date], variant: 'completa' }).totals.total)} del plan actual.</p><button class="btn" data-act="assign" data-iso="${p.alternative.date}" data-id="${p.id}">Ponerla el ${K.longDate(p.alternative.date).replace(',', '')}</button></li>`).join('')}</ul>`)}
    ${D('quienes', 'Quiénes viajamos', `<p class="small">La edad define qué tarifa cobra cada lugar. En blanco se calcula tarifa adulta.</p>${people.map((p) => `<div class="field"><input type="text" maxlength="24" value="${esc(p.name)}" data-act="pname" data-id="${p.id}" aria-label="Apodo"><input type="number" inputmode="numeric" min="0" max="110" value="${p.age ?? ''}" placeholder="Edad" data-act="page" data-id="${p.id}" aria-label="Edad de ${esc(p.name)}"></div>`).join('')}`)}
    ${D('casa', 'Usar otra dirección de casa', `<p class="small">La guía sale y vuelve a ${esc(db.trip.stay.address)}. Si hace falta otra, cargala acá: queda solo en este celular.</p><input type="text" autocomplete="off" value="${esc(addr)}" placeholder="Calle, número y piso, Jersey City" data-act="home" aria-label="Dirección exacta">${addr ? '<button class="btn" data-act="home-clear">Borrar la dirección</button>' : ''}`)}
    ${D('supuestos', 'Supuestos de precio', Object.entries(groups).map(([g, list]) => `<h3>${esc(g)}</h3>${list.map((a) => `<div class="field"><span>${esc(a.label)}</span><input type="number" inputmode="decimal" step="any" min="0" value="${K.assumption(db, st, a.id)}" data-act="assume" data-id="${a.id}" aria-label="${esc(a.label)} (${esc(a.unit)})"><small class="soft">${esc(a.unit)}. ${esc(a.note || '')} ${tag(a.status, a.recheck_on ? `, revisar el ${isoText(a.recheck_on)}` : '')}${a.source ? ` <a target="_blank" rel="noopener" href="${esc(a.source)}">Fuente</a>` : ''}</small></div>`).join('')}`).join('') + (Object.keys(st.assumptions).length ? '<button class="btn" data-act="reset-assume">Volver a los valores originales</button>' : ''))}
    ${D('compartir', 'Exportar e importar el plan', `<p class="small">Incluye fechas, cambios, votos y gastos. La dirección exacta queda afuera.</p><div class="row"><button class="btn solid" data-act="export">Compartir el plan</button><button class="btn" data-act="copy">Copiar como texto</button></div><label class="small" for="imp">Pegá acá un plan que te mandaron, o elegí el archivo.</label><textarea id="imp" spellcheck="false"></textarea><input type="file" accept="application/json,.json" data-act="file" aria-label="Archivo del plan"><div class="row"><button class="btn" data-act="import" data-id="votos">Sumar solo los votos</button><button class="btn" data-act="import" data-id="reemplazar">Reemplazar mi plan</button></div>`)}
    ${D('pendientes', `Falta reconfirmar (${pend.length})`, `<ul class="list">${pend.map((f) => `<li><h3>${esc(f.topic)}</h3><p>${esc(f.detail)}</p><p class="small">${tag(f.status === 'riesgo' ? 'a-reconfirmar' : f.status, f.recheck_on ? `, revisar el ${isoText(f.recheck_on)}` : '')}${f.source ? ` · <a target="_blank" rel="noopener" href="${esc(f.source)}">Fuente</a>, consultada el ${isoText(f.checked)}` : ''}</p></li>`).join('')}</ul>`)}
    ${D('broadway', 'Obras de Broadway', `<p>${esc(db.showsIntro || '')}</p><ul class="cmp">${db.shows.map((s) => `<li class="${s.chosen ? 'on' : ''}"><h3>${esc(s.name)}${s.chosen ? ' (elegida)' : ''}</h3><p class="small soft">${esc(s.theatre)}</p><p class="small">${esc(s.schedule)}</p><p>${esc(s.why)}</p><p class="small">${esc(s.cons)}</p><p class="small">${esc(s.price)}</p>${tag(s.status)}<a class="link" target="_blank" rel="noopener" href="${esc(s.url)}">Sitio oficial</a></li>`).join('')}</ul>`)}
    ${D('cine', 'El diablo viste a la moda, desde la calle', `<ul class="list">${db.film.map((f) => `<li><h3>${esc(f.name)}</h3><p>${esc(f.scene)}</p><p class="small soft">${esc(f.address)}</p><p class="small">${esc(f.visible)}</p><div class="meta"><a class="link" target="_blank" rel="noopener" href="${esc(K.searchUrl(f))}">Google Maps</a><a class="link" target="_blank" rel="noopener" href="${esc(f.source)}">Fuente</a></div></li>`).join('')}</ul>`)}
    ${D('fuentes', `Fuentes (${seen.size})`, `<ul class="list small">${[...seen].map(([u, s]) => `<li>${esc(s.what)}, ${isoText(s.checked)}<br><a target="_blank" rel="noopener" href="${esc(u)}" style="overflow-wrap:anywhere">${esc(u)}</a></li>`).join('')}</ul>`)}
    ${D('fotos', 'Créditos de las fotos', `<ul class="list small">${Object.entries(db.photos).flatMap(([id, l]) => l.map((p) => `<li>${esc(db.places[id]?.name || id)}: ${esc(p.author || 'autor sin dato')}, ${esc(p.license)}. <a target="_blank" rel="noopener" href="${esc(p.source)}">Wikimedia Commons</a></li>`)).join('')}</ul>`)}
    ${D('borrar', 'Empezar de cero', '<p>Borra cambios, votos, gastos y la dirección guardados en este dispositivo.</p><button class="btn" data-act="wipe">Borrar todo</button>')}
  </section>`;
}

// --- Sheets ----------------------------------------------------------------
function openSheet(title, body) {
  const s = $('#sheet');
  s.style = lineStyle(day().plan);
  s.innerHTML = `<div class="top"><h2 class="title" id="sheet-title">${title}</h2><button class="close" data-act="close" aria-label="Cerrar">${icon(I.close)}</button></div><div class="body">${body}</div>`;
  if (!s.open) s.showModal();
  s.scrollTop = 0;
}
const closeSheet = () => $('#sheet').open && $('#sheet').close();
const DAYS_ES = { mon: 'lun', tue: 'mar', wed: 'mié', thu: 'jue', fri: 'vie', sat: 'sáb', sun: 'dom' };

const shortUrl = (u) => { const x = new URL(u), t = (x.hostname.replace('www.', '') + x.pathname).replace(/\/$/, ''); return t.length > 48 ? `${t.slice(0, 46)}…` : t; };

function openPlace(id) {
  const p = db.places[id]; if (!p) return;
  const people = K.peopleOf(db, st), today = K.weekday(iso);
  const g = p.tickets?.length ? K.groupPrice(p.tickets, people) : null;
  const ul = (t, l) => (l?.length ? `<h3>${t}</h3><ul class="bul">${l.map((x) => `<li>${x}</li>`).join('')}</ul>` : '');
  openSheet(esc(p.name), `${thumb(p, true)}
    <p class="soft">${esc(p.address || '')}</p>${p.why || p.note ? `<p>${esc(p.why || p.note)}</p>` : ''}
    ${p.kind === 'food' && p.order ? `<ul class="list">${dishCard(p, esc(p.cuisine || 'Comida'), null, true)}</ul>` : ''}
    ${ul(p.kind === 'food' ? 'Datos' : 'Para mirar', p.look_for?.map(esc))}
    ${p.history ? `<h3>Historia</h3><p>${esc(p.history)}</p>` : ''}
    ${ul('Curiosidades', p.facts?.map((f) => `${esc(f.text)} <a target="_blank" rel="noopener" href="${esc(f.source)}">Fuente</a>`))}
    ${p.warnings?.length ? `<div class="warn">${p.warnings.map((w) => `<p>${esc(w)}</p>`).join('')}</div>` : ''}
    ${p.hours ? `<h3>Horarios</h3><dl class="kv small num">${Object.entries(DAYS_ES).map(([k, n]) => `<dt>${k === today ? `<b>${n}</b>` : n}</dt><dd>${p.hours[k] === 'closed' ? 'Cerrado' : esc((p.hours[k] || 'Sin confirmar').replace(/-/g, '–'))}</dd>`).join('')}</dl>` : p.hours_text ? `<p>${esc(p.hours_text)}</p>` : ''}
    ${p.hours_note ? `<p class="small">${esc(p.hours_note)}</p>` : ''}
    ${g ? `<h3>Entradas</h3><dl class="kv small num">${p.tickets.map((t) => `<dt>${esc(t.label)}</dt><dd>${t.price ? K.usd2(t.price) : 'Gratis'}</dd>`).join('')}<dt class="sum">Los cinco</dt><dd class="sum">${K.usd2(g.total + (p.ticket_fee || 0) * people.length + (p.order_fee || 0))}</dd></dl>` : ''}
    ${p.ticket_notes ? `<p class="small">${esc(p.ticket_notes)}</p>` : ''}
    <div class="row"><a class="btn solid" target="_blank" rel="noopener" href="${esc(K.searchUrl(p))}">Abrir en Google Maps</a>${p.url ? `<a class="btn" target="_blank" rel="noopener" href="${esc(p.url)}">Sitio oficial</a>` : ''}</div>
    ${p.kind !== 'food' && (p.status || p.price_status) ? `<p class="small">${tag(p.status || p.price_status)}</p>` : ''}
    ${ul('Fuentes', p.sources?.map((s) => `<a target="_blank" rel="noopener" href="${esc(s.url)}" style="overflow-wrap:anywhere">${esc(shortUrl(s.url))}</a>, ${isoText(s.checked)}`))}
    ${db.photos[id]?.[0] ? `<p class="credit">Foto: ${esc(db.photos[id][0].author)}, ${esc(db.photos[id][0].license)}</p>` : ''}`);
}

function here() {
  const d = day(), n = K.nextIndex(d, now(), st.pos[iso]);
  return { d, n, cur: n > 0 ? d.active[n - 1].place : db.places[d.plan.start || K.HOME], next: d.active[n] };
}

function sheetGo() {
  const { d, n, cur, next } = here();
  if (!next) {
    const l = d.back;
    return openSheet('No quedan paradas', `<p>El plan de hoy está completo.</p>${l ? `<p><b>${K.duration(l.total)}</b> hasta ${esc(db.places[l.to].name)}. ${esc(l.text || '')}</p>${gmaps(cur, db.places[l.to], l.mode, 'Abrir el camino')}` : ''}`);
  }
  const l = next.leg, cost = itemCost(d, next.key), after = d.active[n + 1];
  openSheet(`Seguimos: ${esc(next.title || next.place.name)}`, `<ul class="facts">
    <li>${icon(I.reloj)}<span>${next.at}, ${K.duration(next.dur || 30)} en el lugar</span></li>
    ${l ? `<li>${icon(I[l.mode])}<span><b>${K.duration(l.total)}</b> desde ${cur.id === K.HOME ? 'casa' : esc(cur.name)}. ${esc(l.text || `${l.km?.toFixed(1)} km a pie.`)}</span></li>` : ''}
    <li>${icon(I.plata)}<span>${cost + legMoney(d, next.key) ? `${K.usd(cost + legMoney(d, next.key))} los cinco` : 'Gratis'}</span></li></ul>
    ${next.note ? `<p>${esc(next.note)}</p>` : ''}
    <a class="btn solid" target="_blank" rel="noopener" href="${esc(K.mapsUrl(asPlace(cur), next.place, l ? K.GMODE[l.mode] : 'walking'))}">Navegar con Google Maps</a>
    <button class="btn" data-act="pos" data-n="${n + 1}">Ya llegamos</button>
    ${after ? `<p class="small soft">Después: ${esc(after.title || after.place.name)}, ${after.at}.</p>` : ''}
    ${d.plan.variants.corta && d.variant !== 'corta' ? '<button class="link" data-act="variant" data-id="corta">Estamos cansados: pasar a la versión corta</button>' : ''}`);
}

function sheetPause(origin) {
  const { cur } = here();
  const from = origin || cur, base = origin ? 'tu ubicación' : cur.id === K.HOME ? 'casa' : cur.name;
  const block = (t, list, empty) => `<h3>${t}</h3>${list.length ? `<ul class="list">${list.map((x) => `<li><b>${esc(x.place.name)}</b> · ${x.min} min a pie<p class="small soft">${esc(x.place.address || '')}${x.place.hours_text ? `. ${esc(x.place.hours_text)}` : ''}</p>${x.place.note ? `<p class="small">${esc(x.place.note)}</p>` : ''}${gmapsFrom(origin, cur, x.place)}</li>`).join('')}</ul>` : `<p>${empty}</p>`}`;
  const near = (test, n) => K.nearest(db, from, test, n).filter((x) => x.m < 1600);
  const open = (p) => K.openStatus(p, iso) !== 'cerrado';
  openSheet('Una pausa cerca', `<p>Distancias desde ${esc(base)}, calculadas en línea recta con un 30% extra.</p>
    ${block('Sentarse un rato', near(isRest, 3), 'No tengo un lugar anotado a menos de 1.6 km.')}
    ${block('Baño', near(isBath, 3), 'No tengo un baño anotado a menos de 1.6 km. Los museos y las librerías grandes suelen prestar el suyo.')}
    ${block('Algo para comer', near((p) => p.kind === 'food' && open(p), 3), 'No tengo comida anotada a menos de 1.6 km.')}
    <button class="btn" data-act="pause-here">Buscar desde donde estoy</button>`);
}
const gmapsFrom = (origin, cur, p) => `<a class="link" target="_blank" rel="noopener" href="${esc(K.mapsUrl(origin ? { lat: origin.lat, lng: origin.lng } : asPlace(cur), p, 'walking'))}">Ir a pie</a>`;

function sheetHome() {
  const { d, cur } = here();
  if (cur.id === K.HOME) return openSheet('Ya estamos en casa', '<p>Todavía no salimos hoy. Cuando marques una parada, acá aparece la vuelta desde ese lugar.</p>');
  const h = K.homeRoute(db, st, cur);
  openSheet('Volvamos a casa', `${h ? `<ul class="facts"><li>${icon(I[h.mode])}<span><b>${K.duration(h.total)}</b> desde ${esc(cur.name)}${h.cost ? `, ${K.usd(h.cost)} los cinco` : ''}</span></li></ul>
    <ol class="ordered">${h.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><p class="small">Caminar ${h.walk || 0} min, esperar ${h.wait || 0} min, viajar ${h.ride || 0} min. ${esc(h.note || '')}</p>` : '<p>No tengo una vuelta escrita para esta parada. Google Maps calcula la combinación.</p>'}
    <a class="btn solid" target="_blank" rel="noopener" href="${esc(K.mapsUrl(cur, home(), h ? K.GMODE[h.mode] : 'transit'))}">Abrir la ruta en Google Maps</a>
    ${d.plan.night ? `<p class="note">Para charlar en el viaje: ${esc(d.plan.night)}</p>` : ''}`);
}

function sheetAlts(key) {
  const it = day().items.find((i) => i.key === key); if (!it) return;
  openSheet('Cambiar de lugar', `<ul class="cmp">${it.choices.map((id) => {
    const p = db.places[id], cost = p.order ? K.foodTotal(p).total : p.tickets?.length ? K.groupPrice(p.tickets, K.peopleOf(db, st)).total : 0;
    return `<li class="${id === it.placeId ? 'on' : ''}"><h3>${esc(p.name)}</h3><p class="small soft">${esc(p.address)}</p><p>${esc(p.note || p.why || '')}</p><p class="num"><b>${cost ? K.usd(cost) : 'Gratis'}</b> los cinco</p>${id === it.placeId ? '<p class="small">Es el que está en el plan.</p>' : `<button class="btn" data-act="pick" data-key="${esc(key)}" data-id="${esc(id)}">Elegir este</button>`}</li>`;
  }).join('')}</ul>`);
}

function sheetSwap(target = iso) {
  const cur = K.planIdFor(db, st, target);
  if (db.plans[cur].fixed) return openSheet('Este día no se mueve', '<p>Está atado al vuelo. Los otros nueve días se pueden intercambiar.</p>');
  const other = Object.values(db.plans).filter((p) => !p.fixed && p.id !== cur);
  openSheet(`Cambiar el ${K.longDate(target).replace(',', '')}`, `<p>El plan que elijas pasa a esta fecha. Si estaba en otro día, los dos se intercambian y el presupuesto se recalcula.</p><ul class="cmp">${other.map((p) => {
    const trial = K.assignPlan(db, st, target, p.id), d = K.resolveDay(db, trial, target), w = K.dayWarnings(db, trial, d);
    const was = K.dates(db).find((x) => K.planIdFor(db, st, x) === p.id);
    return `<li><h3>${esc(p.title)}</h3><p class="small soft">${was ? `Hoy está el ${K.longDate(was).replace(',', '')}` : 'Alternativa, sin fecha'} · ${K.usd(d.totals.total)}</p>${w.length ? `<p class="warn small">${w.map((x) => esc(x.text)).join(' ')}</p>` : ''}<button class="btn" data-act="assign" data-iso="${target}" data-id="${p.id}">Poner este plan</button></li>`;
  }).join('')}</ul>`);
}

const sheetSpend = () => openSheet('Anotar un gasto', `<div class="field"><label for="amount">Monto en USD</label><input id="amount" type="number" inputmode="decimal" min="0" step="0.01"></div><div class="row">${Object.entries(K.CATS).map(([k, n]) => `<button class="btn" data-act="spend-ok" data-id="${k}">${n}</button>`).join('')}</div>`);

// --- Actions ---------------------------------------------------------------
function download(text, file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const locate = () => new Promise((ok, no) => (navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), no, { timeout: 9000, maximumAge: 60000 }) : no()));

const ACT = {
  day: (e) => { if (e.iso) go(view === 'plata' && e.iso === iso ? 'hoy' : view === 'mas' ? 'hoy' : view, e.iso); },
  tab: (e) => go(e.id),
  close: closeSheet,
  go: sheetGo, pause: () => sheetPause(), home: sheetHome,
  'pause-here': () => locate().then((p) => sheetPause({ ...p, id: '' }), () => toast('No pude leer la ubicación. Uso la última parada.')),
  locate: () => locate().then((p) => { mapApi?.showMe(p); mapApi?.focus(p); }, () => toast('No pude leer la ubicación.')),
  place: (e) => openPlace(e.id),
  pos: (e) => { closeSheet(); st.pos[iso] = Math.max(0, Number(e.n)); persist(); render(); scrollTo(0, 0); },
  variant: (e) => { closeSheet(); update(() => { put('variant', iso, e.id === 'completa' ? null : e.id); delete st.pos[iso]; }, `Versión ${K.VARIANTS[e.id].toLowerCase()}. Presupuesto actualizado.`); },
  opt: (e) => update(() => put('optional', e.key, !st.optional[e.key]), 'Presupuesto actualizado.'),
  drop: (e) => update(() => { st.removed[iso] = [...(st.removed[iso] || []), e.key]; }, 'Parada salteada. Presupuesto actualizado.'),
  restore: () => update(() => { delete st.removed[iso]; }),
  leg: (e) => update(() => put('legPick', e.key, e.id), 'Presupuesto actualizado.'),
  alts: (e) => sheetAlts(e.key),
  pick: (e) => { closeSheet(); update(() => put('pick', e.key, e.id), 'Cambio hecho. Presupuesto actualizado.'); },
  swap: (e) => sheetSwap(e.iso || iso),
  previa: () => { go('mas'); setTimeout(() => { const el = $('#previa'); if (el) { el.open = true; el.scrollIntoView(); } }, 60); },
  assign: (e) => { closeSheet(); st = K.assignPlan(db, st, e.iso, e.id); delete st.variant[e.iso]; delete st.pos[e.iso]; persist(); go('hoy', e.iso); toast('Plan cambiado. Presupuesto actualizado.'); },
  'reset-plan': () => update(() => { st.schedule = {}; st.variant = {}; st.removed = {}; }, 'Volvimos al orden original.'),
  'reset-assume': () => update(() => { st.assumptions = {}; }),
  filter: (e, el) => { filter[e.id] = !filter[e.id]; el.setAttribute('aria-pressed', filter[e.id]); drawMap(); },
  vote: (e) => { const v = new Set(st.votes[e.id] || []); if (v.has(e.who)) v.delete(e.who); else v.add(e.who); update(() => { if (v.size) st.votes[e.id] = [...v]; else delete st.votes[e.id]; }); if ($('#sheet').open) openPlace(e.id); },
  fav: (e) => update(() => { if (st.challenge[e.who] === e.id) delete st.challenge[e.who]; else st.challenge[e.who] = e.id; }),
  spend: sheetSpend,
  'spend-ok': (e) => { const n = Number($('#amount').value); if (!(n > 0)) return toast('Escribí un monto.'); closeSheet(); update(() => { st.spent[iso] = [...(st.spent[iso] || []), { cat: e.id, amount: K.round2(n) }]; }, 'Gasto anotado.'); },
  unspend: () => update(() => { st.spent[iso] = st.spent[iso].slice(0, -1); if (!st.spent[iso].length) delete st.spent[iso]; }),
  'home-clear': () => { localStorage.removeItem(HOME_STORE); render(); },
  export: async () => {
    const text = K.exportPlan(st), file = new File([text], 'nueva-york-plan.json', { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Plan de Nueva York' }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    download(text, 'nueva-york-plan.json'); toast('Archivo descargado.');
  },
  copy: async () => { try { await navigator.clipboard.writeText(K.exportPlan(st)); toast('Plan copiado.'); } catch { $('#imp').value = K.exportPlan(st); $('#imp').select(); toast('Copialo del recuadro.'); } },
  import: (e) => { try { st = K.importPlan(db, st, $('#imp').value.trim(), e.id); persist(); render(); toast(e.id === 'votos' ? 'Votos sumados.' : 'Plan importado.'); } catch (err) { toast(err instanceof SyntaxError ? 'El texto está incompleto o no es un plan.' : err.message); } },
  wipe: () => { if (confirm('¿Borrar cambios, votos, gastos y dirección de este dispositivo?')) { localStorage.removeItem(STORE); localStorage.removeItem(HOME_STORE); st = K.defaultState(source.trip); localize(); render(); toast('Listo, empezamos de cero.'); } },
};
const CHANGE = {
  booked: (el) => { put('booked', el.dataset.id, el.checked); persist(); },
  seen: (el) => { put('seen', el.dataset.id, el.checked); persist(); },
  pname: (el) => { st.people.find((p) => p.id === el.dataset.id).name = el.value.trim() || source.trip.people.find((p) => p.id === el.dataset.id).name; persist(); toast('Apodo guardado.'); },
  page: (el) => { const n = parseInt(el.value, 10); st.people.find((p) => p.id === el.dataset.id).age = Number.isFinite(n) ? n : null; persist(); toast(`Total del viaje: ${K.usd(K.tripTotals(db, st).totals.total)}`); },
  assume: (el) => { const n = parseFloat(el.value); if (!Number.isFinite(n) || n < 0) return; put('assumptions', el.dataset.id, n === db.assumptions[el.dataset.id].value ? null : n); persist(); toast(`Total del viaje: ${K.usd(K.tripTotals(db, st).totals.total)}`); },
  home: (el) => { const v = el.value.trim(); if (v) localStorage.setItem(HOME_STORE, JSON.stringify({ address: v })); else localStorage.removeItem(HOME_STORE); toast('Guardada solo en este dispositivo.'); },
  file: async (el) => { const f = el.files[0]; if (f) { $('#imp').value = await f.text(); toast('Archivo leído. Elegí qué importar.'); } },
};

document.addEventListener('click', (e) => {
  if (e.target.id === 'sheet') return closeSheet();
  const el = e.target.closest('[data-act]');
  if (!el || el.matches('input,textarea,select')) return;
  ACT[el.dataset.act]?.(el.dataset, el);
});
document.addEventListener('change', (e) => CHANGE[e.target.dataset?.act]?.(e.target));

// --- Router ----------------------------------------------------------------
const VIEWS = { hoy: viewHoy, mapa: viewMapa, comer: viewComer, plata: viewPlata, mas: viewMas };
const TABS = { hoy: 'Hoy', mapa: 'Mapa', comer: 'Comer', plata: 'Plata', mas: 'Más' };
function go(v, date = iso) { const h = `#${v}/${date}`; if (location.hash === h) { render(); scrollTo(0, 0); } else location.hash = h; }

function render() {
  const open = [...document.querySelectorAll('details[open]')].map((x) => x.id).filter(Boolean);
  mapApi?.map.remove(); mapApi = null;
  renderSign(day());
  $('#view').style = lineStyle(day().plan);
  $('#view').innerHTML = VIEWS[view]();
  for (const id of open) document.getElementById(id)?.setAttribute('open', '');
  $('#dock').innerHTML = `<div class="actions"><button class="a-go" data-act="go">Seguimos</button><button class="a-pause" data-act="pause">Pausa</button><button class="a-home" data-act="home">Volvamos</button></div>
    <div class="tabs">${Object.entries(TABS).map(([id, t]) => `<a href="#${id}/${iso}" ${id === view ? 'aria-current="page"' : ''}>${icon(I[id])}${t}</a>`).join('')}</div>`;
  const cur = $('.trip [aria-current]'); if (cur) cur.parentElement.scrollLeft = cur.offsetLeft - cur.parentElement.clientWidth / 2 + 26;
  if (view === 'mapa') mountMap();
}
function route() {
  const [v, date] = location.hash.slice(1).split('/');
  view = VIEWS[v] ? v : 'hoy';
  if (db.trip.schedule[date]) iso = date;
  closeSheet(); render(); scrollTo(0, 0);
}

async function boot() {
  db = source = inline?.bundle || await (await fetch('data/bundle.json')).json();
  const saved = load(STORE), base = K.defaultState(source.trip);
  st = saved?.v === base.v ? { ...base, ...saved } : base;
  st.people = base.people.map((b) => st.people.find((p) => p.id === b.id) || b);
  localize();
  const all = K.dates(db), n = now();
  iso = n.date < all[0] ? all[0] : n.date > all.at(-1) ? all.at(-1) : n.date;
  addEventListener('hashchange', route);
  route();
  // Move the clock forward while the app stays open during the trip.
  setInterval(() => { if (view === 'hoy' && now().date === iso && !$('#sheet').open && document.visibilityState === 'visible') { const y = scrollY; render(); scrollTo(0, y); } }, 60000);
  if (!inline && 'serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(console.error);
}
boot().catch((e) => { console.error(e); $('#view').innerHTML = '<p class="pad warn">No pude abrir los datos. Si es la primera vez, hace falta conexión.</p>'; });
