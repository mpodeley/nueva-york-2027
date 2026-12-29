// Offline map: a Leaflet grid layer that paints vector data on canvas tiles. No tile server needed.
import * as L from '../vendor/leaflet/leaflet.js';

const C = {
  land: '#f1f0ec', water: '#c3dbe8', green: '#c9dfb8', road: '#ffffff', casing: '#d3d1ca',
  major: '#ffffff', text: '#4a4a46', halo: '#f7f6f3', ferry: '#5b8fae', nj: '#e2b84d',
};
const NET_FALLBACK = { PATH: '#7a7a7a', AirTrain: '#777777', HBLR: '#3f8f8b', MTA: '#888888' };

function decode(arr, scale) {
  const pts = new Float64Array(arr.length);
  let x = 0, y = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < arr.length; i += 2) {
    x += arr[i]; y += arr[i + 1];
    // Web Mercator, unit square.
    const mx = x / scale / 360 + 0.5;
    const s = Math.sin((y / scale) * Math.PI / 180);
    const my = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
    pts[i] = mx; pts[i + 1] = my;
    if (mx < minX) minX = mx; if (mx > maxX) maxX = mx;
    if (my < minY) minY = my; if (my > maxY) maxY = my;
  }
  return { pts, minX, minY, maxX, maxY };
}

function prepare(raw) {
  const line = (a) => decode(a, raw.scale);
  const area = (rings) => {
    const r = rings.map(line);
    return { rings: r, minX: r[0].minX, minY: r[0].minY, maxX: r[0].maxX, maxY: r[0].maxY };
  };
  const point = (x, y) => { const d = decode([x, y], raw.scale); return [d.pts[0], d.pts[1]]; };
  return {
    water: raw.water.map(area), green: raw.green.map(area),
    roads1: raw.roads1.map(line), roads2: raw.roads2.map(line), roads3: raw.roads3.map(line),
    njRoads: (raw.njRoads || []).map(line), njWater: (raw.njWater || []).map(area),
    njLabels: (raw.njLabels || []).map(([x, y, t]) => ({ p: point(x, y), t })),
    ferry: raw.ferry.map(line),
    rail: raw.rail.map((r) => ({ net: r.net, colour: r.colour || NET_FALLBACK[r.net], paths: r.paths.map(line) })),
    stations: raw.stations.map(([x, y, name, refs]) => ({ p: point(x, y), name, refs })),
    streets: raw.streets.map(([x, y, name, lv, ang]) => ({ p: point(x, y), name: name.replace(/ Street$/, ' St').replace(/ Avenue$/, ' Av'), lv, ang })),
  };
}

const hits = (f, b) => f.maxX >= b.x0 && f.minX <= b.x1 && f.maxY >= b.y0 && f.minY <= b.y1;

const VectorLayer = L.GridLayer.extend({
  initialize(data, opts) { this._d = prepare(data); L.setOptions(this, opts); },
  createTile(coords) {
    const size = 256, ratio = Math.min(3, window.devicePixelRatio || 1);
    const tile = document.createElement('canvas');
    tile.width = tile.height = size * ratio;
    const g = tile.getContext('2d');
    g.scale(ratio, ratio);
    const z = coords.z, n = 2 ** z, k = n * size;
    const ox = coords.x * size, oy = coords.y * size;
    const pad = 60 / k;
    const b = { x0: coords.x / n - pad, x1: (coords.x + 1) / n + pad, y0: coords.y / n - pad, y1: (coords.y + 1) / n + pad };
    const d = this._d;
    g.fillStyle = C.land; g.fillRect(0, 0, size, size);
    g.lineJoin = g.lineCap = 'round';

    const trace = (f) => {
      const p = f.pts;
      g.moveTo(p[0] * k - ox, p[1] * k - oy);
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * k - ox, p[i + 1] * k - oy);
    };
    const fill = (list, colour) => {
      g.fillStyle = colour; g.beginPath();
      for (const f of list) if (hits(f, b)) for (const r of f.rings) { trace(r); g.closePath(); }
      g.fill('evenodd');
    };
    const stroke = (list, colour, w, dash) => {
      g.strokeStyle = colour; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath();
      for (const f of list) if (hits(f, b)) trace(f);
      g.stroke(); g.setLineDash([]);
    };

    fill(d.green, C.green);
    fill(d.water, C.water);
    fill(d.njWater, C.water);
    const w3 = z >= 17 ? 11 : z >= 16 ? 6.5 : z >= 15 ? 3.6 : z >= 14 ? 1.8 : 0;
    const w2 = z >= 17 ? 15 : z >= 16 ? 9 : z >= 15 ? 5.5 : z >= 14 ? 3.2 : z >= 13 ? 1.8 : z >= 12 ? 0.9 : 0;
    const w1 = z >= 17 ? 17 : z >= 16 ? 11 : z >= 15 ? 7 : z >= 14 ? 4.4 : z >= 13 ? 2.8 : z >= 11 ? 1.8 : 1.2;
    if (z >= 15) { stroke(d.roads3, C.casing, w3 + 1.4); stroke(d.roads2, C.casing, w2 + 1.4); }
    if (z >= 13) stroke(d.roads1, C.casing, w1 + 1.4);
    if (w3) stroke(d.roads3, z >= 15 ? C.road : '#e3e1da', w3);
    if (w2) stroke(d.roads2, z >= 14 ? C.road : '#dddbd4', w2);
    stroke(d.roads1, z >= 13 ? C.major : '#cfccc3', w1);
    stroke(d.njRoads, C.nj, z >= 11 ? 4 : 2.4);
    stroke(d.ferry, C.ferry, 1.4, [5, 5]);
    if (z >= 11) {
      g.globalAlpha = z >= 15 ? 0.6 : 0.85;
      for (const r of d.rail) stroke(r.paths, r.colour, z >= 15 ? 4 : z >= 13 ? 3 : 1.8);
      g.globalAlpha = 1;
    }

    const font = (px, wt = 500) => `${wt} ${px}px "Libre Franklin", Arial, sans-serif`;
    const label = (text, x, y, px, colour, ang, wt) => {
      g.save(); g.translate(x, y); if (ang) g.rotate(ang * Math.PI / 180);
      g.font = font(px, wt); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 3.4; g.strokeStyle = C.halo; g.strokeText(text, 0, 0);
      g.fillStyle = colour; g.fillText(text, 0, 0); g.restore();
    };
    const inside = (p) => p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1;
    const minLv = z >= 17 ? 3 : z >= 16 ? 2 : z >= 15 ? 1 : 0;
    for (const s of d.streets) if (s.lv <= minLv && inside(s.p)) label(s.name, s.p[0] * k - ox, s.p[1] * k - oy, z >= 17 ? 12 : 11, C.text, s.ang);
    if (z >= 14) {
      for (const s of d.stations) {
        if (!inside(s.p)) continue;
        const x = s.p[0] * k - ox, y = s.p[1] * k - oy;
        g.beginPath(); g.arc(x, y, z >= 16 ? 5 : 3.4, 0, 7); g.fillStyle = '#fff'; g.fill();
        g.lineWidth = 1.8; g.strokeStyle = '#1a1a1a'; g.stroke();
        if (z >= 16) {
          const refs = s.refs.map((r) => r.split(':')).map(([net, ref]) => (net === 'MTA' ? ref : net)).filter((r) => !/[<>]/.test(r));
          label(`${s.name}${refs.length ? ` (${[...new Set(refs)].join(' ')})` : ''}`, x, y + 14, 11, '#111', 0, 700);
        }
      }
    }
    if (z <= 13) for (const s of d.njLabels) if (inside(s.p)) label(s.t, s.p[0] * k - ox, s.p[1] * k - oy, 12, C.text, 0, 600);
    return tile;
  },
});

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const pin = (label, cls, colour, ink) => L.divIcon({
  className: 'pin-wrap', iconSize: [30, 30], iconAnchor: [15, 15],
  html: `<span class="pin ${cls}"${colour ? ` style="background:${colour};color:${ink}"` : ''}>${esc(label)}</span>`,
});

export function createMap(el, basemap) {
  const map = L.map(el, { zoomControl: false, attributionControl: true, minZoom: 8, maxZoom: 18, zoomSnap: 0.5, tap: false });
  map.attributionControl.setPrefix('');
  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map);
  new VectorLayer(basemap, { attribution: 'Datos del mapa © colaboradores de OpenStreetMap (ODbL)', minZoom: 8, maxZoom: 18, updateWhenZooming: false, keepBuffer: 1 }).addTo(map);
  const group = L.layerGroup().addTo(map);
  let me = null;

  return {
    map,
    draw({ stops, legs, extras, colour, ink, onPick }) {
      group.clearLayers();
      const all = [];
      for (const l of legs) {
        const pts = l.line?.length ? l.line : [[l.a.lat, l.a.lng], [l.b.lat, l.b.lng]];
        const walk = l.mode === 'pie';
        L.polyline(pts, { color: '#111', weight: walk ? 5 : 3, opacity: walk ? 0.9 : 0.55, dashArray: walk ? '1 8' : '10 8', lineCap: 'round', interactive: false }).addTo(group);
      }
      for (const e of extras) {
        L.marker([e.place.lat, e.place.lng], { icon: pin(e.glyph, `pin-extra pin-${e.type}`), title: e.place.name, alt: e.place.name })
          .on('click', () => onPick(e.place.id)).addTo(group);
      }
      for (const s of stops) {
        all.push([s.place.lat, s.place.lng]);
        L.marker([s.place.lat, s.place.lng], { icon: pin(s.n, 'pin-stop', colour, ink), title: s.place.name, alt: `Parada ${s.n}: ${s.place.name}`, zIndexOffset: 500 })
          .on('click', () => onPick(s.place.id)).addTo(group);
      }
      return all;
    },
    fit(points, opts = {}) {
      if (!points.length) return;
      if (points.length === 1) map.setView(points[0], 16);
      else map.fitBounds(L.latLngBounds(points), { padding: [34, 34], maxZoom: 16, animate: false, ...opts });
    },
    focus(p, z = 16) { map.setView([p.lat, p.lng], z); },
    showMe(p) {
      if (me) me.remove();
      me = L.circleMarker([p.lat, p.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#0062cf', fillOpacity: 1 }).addTo(map);
    },
    resize() { map.invalidateSize(); },
  };
}
