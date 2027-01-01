// 地图样式：卫星影像 / 矢量 / OSM 底图，叠加铁路网、车站、选中车次径路。
/* global maplibregl */

export const THEMES = {
  dark: {
    ocean: '#0a0f1a', land: '#101826', china: '#142033', lake: '#10223a', river: '#15304f',
    province: '#2b3d58', nation: '#46618a', provinceLabel: '#2f4466', city: '#7288aa', cityHalo: '#0a0f1a',
    rail: ['#4fb6ff', '#2f8fdc', '#7d8ca5', '#56647c', '#56647c', '#5b6a82', '#4a5568'],
    station: '#dfe8f5', stationStroke: '#0a0f1a', stationLabel: '#c9d6ea', stationHalo: '#0a0f1a',
    route: '#ffe066', routeCasing: 'rgba(255,224,102,0.25)', routePassed: '#8a7a3a',
    traffic: ['#1d3557', '#2a6f97', '#43aa8b', '#f9c74f', '#f3722c', '#f94144'],
    trainStroke: [8, 12, 20, 230], labelColor: [230, 237, 247, 255], labelHalo: [10, 15, 26, 230],
  },
  light: {
    ocean: '#dfe7ef', land: '#eef0ec', china: '#fbfaf5', lake: '#cddff0', river: '#b9d2ea',
    province: '#c6cbd4', nation: '#8f9bb0', provinceLabel: '#b3bccb', city: '#6f7a8c', cityHalo: '#fbfaf5',
    rail: ['#1d6fd6', '#3d8fe6', '#707a8a', '#9aa3b2', '#9aa3b2', '#9aa3b2', '#b4bac5'],
    station: '#ffffff', stationStroke: '#39424f', stationLabel: '#2d3440', stationHalo: '#ffffff',
    route: '#e8590c', routeCasing: 'rgba(232,89,12,0.18)', routePassed: '#f4b183',
    traffic: ['#c6dbef', '#6baed6', '#41ab5d', '#fdae61', '#f46d43', '#d73027'],
    trainStroke: [255, 255, 255, 235], labelColor: [33, 37, 41, 255], labelHalo: [255, 255, 255, 230],
  },
  // 卫星影像：亮色铁路 + 深色描边，白色文字 + 深色光晕
  satellite: {
    ocean: '#0a0f1a', land: '#0b1220', china: '#0b1220', lake: '#0c2036', river: '#12314e',
    province: '#ffffff', nation: '#ffffff', provinceLabel: '#f1f5f9', city: '#f8fafc', cityHalo: '#0b1220',
    rail: ['#22d3ee', '#60a5fa', '#f1f5f9', '#cbd5e1', '#c084fc', '#94a3b8', '#64748b'],
    railCasing: '#0b1220', railCasingOpacity: 0.62,
    station: '#ffffff', stationStroke: '#0b1220', stationLabel: '#ffffff', stationHalo: '#0b1220',
    route: '#fde047', routeCasing: 'rgba(11,18,32,0.85)', routePassed: '#a89a55',
    traffic: ['#38bdf8', '#22d3ee', '#34d399', '#fde047', '#fb923c', '#f43f5e'],
    trainStroke: [8, 12, 20, 235], labelColor: [255, 255, 255, 255], labelHalo: [10, 15, 26, 235],
  },
  // OSM 标准底图：深色铁路 + 白色描边
  osm: {
    ocean: '#aad3df', land: '#f2efe9', china: '#f2efe9', lake: '#aad3df', river: '#aad3df',
    province: '#c8c8c8', nation: '#a0a0a0', provinceLabel: '#7a7a7a', city: '#333333', cityHalo: '#ffffff',
    rail: ['#1d4ed8', '#2563eb', '#374151', '#6b7280', '#7c3aed', '#4b5563', '#9ca3af'],
    railCasing: '#ffffff', railCasingOpacity: 0.85,
    station: '#ffffff', stationStroke: '#111827', stationLabel: '#111827', stationHalo: '#ffffff',
    route: '#e8590c', routeCasing: 'rgba(232,89,12,0.2)', routePassed: '#f4b183',
    traffic: ['#c6dbef', '#6baed6', '#41ab5d', '#fdae61', '#f46d43', '#d73027'],
    trainStroke: [255, 255, 255, 235], labelColor: [33, 37, 41, 255], labelHalo: [255, 255, 255, 230],
  },
};

// 车次类型颜色 [深色/卫星, 浅色/OSM]
export const TRAIN_COLORS = {
  G: [[255, 77, 79], [224, 36, 36]],
  C: [[255, 133, 192], [214, 51, 132]],
  D: [[255, 169, 64], [230, 119, 0]],
  Z: [[179, 127, 235], [132, 94, 247]],
  T: [[255, 214, 102], [191, 144, 0]],
  K: [[115, 209, 61], [55, 150, 30]],
  S: [[54, 207, 201], [12, 140, 140]],
  Y: [[149, 222, 100], [80, 160, 40]],
  L: [[211, 173, 247], [150, 100, 200]],
  O: [[191, 191, 191], [110, 110, 110]],
};
export const trainColor = (cls, visualTheme) => (TRAIN_COLORS[cls] || TRAIN_COLORS.O)[visualTheme === 'light' || visualTheme === 'osm' ? 1 : 0];

const pageBase = () => location.origin + location.pathname.replace(/[^/]*$/, '');

// 可在 index.html 中通过 window.RAILWAY_CONFIG 覆盖瓦片地址（换成自己的影像服务 / 天地图等）
const cfg = (typeof window !== 'undefined' && window.RAILWAY_CONFIG) || {};
const SATELLITE_TILES = cfg.satelliteTiles || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const OSM_TILES = cfg.osmTiles || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const SATELLITE_ATTRIBUTION = cfg.satelliteAttribution || 'Imagery © Esri, Vantor, Earthstar Geographics, and the GIS User Community';
const OSM_ATTRIBUTION = cfg.osmAttribution || '© OpenStreetMap contributors';

/** 当前底图对应的配色主题 */
export const visualThemeOf = (basemap, theme) => (basemap === 'vector' ? theme : basemap === 'osm' ? 'osm' : 'satellite');

export function buildStyle(theme, basemap, mode = 'vector') {
  const C = THEMES[mode === 'vector' ? theme : mode];
  const V = THEMES[mode === 'vector' ? theme : mode];
  const src = (data) => ({ type: 'geojson', data });
  const sources = {
    land: src(basemap.land), provinces: src(basemap.provinces), provLines: src(basemap['province-lines']),
    nation: src(basemap['nation-line']), dash: src(basemap.dashline), rivers: src(basemap.rivers), lakes: src(basemap.lakes),
    cities: src(basemap.cities), provLabels: src(basemap['province-labels']),
    rail: src({ type: 'FeatureCollection', features: [] }),
    stations: src({ type: 'FeatureCollection', features: [] }),
    route: src({ type: 'FeatureCollection', features: [] }),
    routeStops: src({ type: 'FeatureCollection', features: [] }),
    boardHi: src({ type: 'FeatureCollection', features: [] }),
  };
  const layers = [];
  if (mode === 'satellite') {
    sources.sat = {
      type: 'raster', tiles: [SATELLITE_TILES], tileSize: 256, minzoom: 0, maxzoom: 19,
      attribution: SATELLITE_ATTRIBUTION,
    };
    layers.push({ id: 'bg', type: 'background', paint: { 'background-color': '#0a0f1a' } });
    layers.push({ id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-opacity': 1, 'raster-fade-duration': 180 } });
  } else if (mode === 'osm') {
    sources.osm = {
      type: 'raster', tiles: [OSM_TILES], tileSize: 256, minzoom: 0, maxzoom: 19,
      attribution: OSM_ATTRIBUTION,
    };
    layers.push({ id: 'bg', type: 'background', paint: { 'background-color': C.ocean } });
    layers.push({ id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-opacity': 1, 'raster-fade-duration': 180 } });
  } else {
    layers.push({ id: 'bg', type: 'background', paint: { 'background-color': C.ocean } });
    layers.push({ id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': C.land } });
    layers.push({ id: 'china', type: 'fill', source: 'provinces', paint: { 'fill-color': C.china } });
    layers.push({ id: 'lakes', type: 'fill', source: 'lakes', paint: { 'fill-color': C.lake } });
    layers.push({ id: 'rivers', type: 'line', source: 'rivers', paint: { 'line-color': C.river, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 8, 1.4] } });
  }
  if (mode !== 'vector') {
    // 卫星 / OSM 底图上叠加较淡的国界、省界与南海断续线
    layers.push({ id: 'prov-lines', type: 'line', source: 'provLines', paint: { 'line-color': C.province, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.4, 8, 1.0], 'line-opacity': mode === 'osm' ? 0.35 : 0.28, 'line-dasharray': [3, 2] } });
    layers.push({ id: 'nation', type: 'line', source: 'nation', paint: { 'line-color': C.nation, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 8, 1.6], 'line-opacity': mode === 'osm' ? 0.45 : 0.38 } });
    layers.push({ id: 'dash', type: 'line', source: 'dash', paint: { 'line-color': C.nation, 'line-width': 1.2, 'line-opacity': 0.6 } });
  } else {
    layers.push({ id: 'prov-lines', type: 'line', source: 'provLines', paint: { 'line-color': C.province, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.5, 8, 1.2], 'line-dasharray': [3, 2] } });
    layers.push({ id: 'nation', type: 'line', source: 'nation', paint: { 'line-color': C.nation, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 8, 2] } });
    layers.push({ id: 'dash', type: 'line', source: 'dash', paint: { 'line-color': C.nation, 'line-width': 1.4 } });
  }
  layers.push(...railLayers(mode, theme, false));
  layers.push({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': C.routeCasing, 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 7, 10, 13] } });
  layers.push({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['case', ['==', ['get', 'part'], 'passed'], C.routePassed, C.route], 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.6, 10, 4.8] } });
  layers.push(...stationLayers(mode, theme));
  if (mode === 'vector') {
    layers.push({ id: 'prov-labels', type: 'symbol', source: 'provLabels', maxzoom: 5.5, layout: { 'text-field': ['get', 'name'], 'text-font': ['noto'], 'text-size': 13, 'text-letter-spacing': 0.3 }, paint: { 'text-color': C.provinceLabel } });
  } else {
    layers.push({ id: 'prov-labels', type: 'symbol', source: 'provLabels', maxzoom: 5.5, layout: { 'text-field': ['get', 'name'], 'text-font': ['noto'], 'text-size': 13, 'text-letter-spacing': 0.3 }, paint: { 'text-color': C.provinceLabel, 'text-halo-color': C.cityHalo, 'text-halo-width': 1.4 } });
  }
  layers.push(...[[1, 3.6], [2, 5], [3, 6.5], [4, 7]].map(([rank, minzoom]) => ({
    id: `city-labels-${rank}`, type: 'symbol', source: 'cities', minzoom, maxzoom: mode === 'vector' ? 9 : 11, filter: ['==', ['get', 'rank'], rank],
    layout: { 'text-field': ['get', 'name'], 'text-font': ['noto'], 'text-size': rank === 1 ? 13 : rank === 2 ? 12 : 11, 'text-padding': 6 },
    paint: { 'text-color': C.city, 'text-halo-color': C.cityHalo, 'text-halo-width': mode === 'vector' ? 1.2 : 1.6, 'text-opacity': mode === 'vector' ? ['interpolate', ['linear'], ['zoom'], 7, 1, 9, 0.35] : 0.92 },
  })));
  layers.push({ id: 'board-hi', type: 'circle', source: 'boardHi', paint: { 'circle-radius': 9, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': C.route, 'circle-stroke-width': 2.5 } });
  layers.push({
    id: 'route-stops', type: 'circle', source: 'routeStops', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2.5, 10, 5],
      'circle-color': ['case', ['get', 'passed'], C.routePassed, C.route], 'circle-stroke-color': C.stationStroke, 'circle-stroke-width': 1.2,
    },
  });
  layers.push({
    id: 'route-stop-labels', type: 'symbol', source: 'routeStops', layout: {
      'text-field': ['get', 'label'], 'text-font': ['noto'], 'text-size': 11.5, 'text-offset': [0.8, 0], 'text-anchor': 'left',
      'text-allow-overlap': false, 'symbol-sort-key': ['get', 'order'], 'text-padding': 2,
    },
    paint: { 'text-color': C.stationLabel, 'text-halo-color': C.stationHalo, 'text-halo-width': 1.5 },
  });
  return {
    version: 8,
    glyphs: pageBase() + 'fonts/{fontstack}/{range}.pbf',
    sources,
    layers,
  };
}

// 各等级线路随缩放级别的线宽 [缩放级别, 线宽]...
const RAIL_WIDTH_STOPS = [
  [3, 0.9, 6, 1.7, 10, 3.2, 14, 5],
  [3, 0.7, 6, 1.4, 10, 2.6, 14, 4.2],
  [3, 0.6, 6, 1.2, 10, 2.2, 14, 3.6],
  [3, 0.3, 6, 0.7, 10, 1.5, 14, 2.6],
  [3, 0.3, 6, 0.7, 10, 1.5, 14, 2.6],
  [3, 0.3, 6, 0.6, 10, 1.3, 14, 2.2],
  [3, 0.25, 6, 0.55, 10, 1.2, 14, 2.2],
];
function railWidth(cls, factor, extra = 0) {
  const stops = RAIL_WIDTH_STOPS[cls];
  const out = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i += 2) out.push(stops[i], factor ? ['+', ['*', stops[i + 1], factor], extra] : stops[i + 1] + extra);
  return out;
}
const DRAW_ORDER = [6, 3, 4, 5, 2, 1, 0];

export function railLayers(mode, theme, traffic) {
  const C = THEMES[mode === 'vector' ? theme : mode];
  const out = [];
  for (const cls of DRAW_ORDER) {
    if (C.railCasing) {
      out.push({
        id: `rail-casing-${cls}`, type: 'line', source: 'rail', filter: ['==', ['get', 'c'], cls],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': C.railCasing, 'line-opacity': C.railCasingOpacity, 'line-width': railWidth(cls, traffic ? ['interpolate', ['linear'], ['get', 't'], 0, 0.6, 50, 1.2, 200, 2, 400, 2.8] : null, 2.4) },
      });
    }
  }
  for (const cls of DRAW_ORDER) {
    const paint = traffic ? {
      'line-color': ['interpolate', ['linear'], ['get', 't'], 0, C.traffic[0], 10, C.traffic[1], 40, C.traffic[2], 100, C.traffic[3], 200, C.traffic[4], 400, C.traffic[5]],
      'line-width': railWidth(cls, ['interpolate', ['linear'], ['get', 't'], 0, 0.6, 50, 1.2, 200, 2, 400, 2.8]),
      'line-opacity': ['interpolate', ['linear'], ['get', 't'], 0, 0.45, 5, 0.9],
    } : {
      'line-color': C.rail[cls],
      'line-width': railWidth(cls),
      ...(cls === 4 ? { 'line-dasharray': [2, 1.5] } : {}),
    };
    out.push({ id: `rail-${cls}`, type: 'line', source: 'rail', filter: ['==', ['get', 'c'], cls], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint });
  }
  return out;
}

function stationLayers(mode, theme) {
  const C = THEMES[mode === 'vector' ? theme : mode];
  const tiers = [[1, 4.2, 5.2], [2, 5.8, 7], [3, 7.3, 8.6], [4, 8.8, 10]];
  const layers = [];
  for (const [tier, cz] of tiers) {
    layers.push({
      id: `st-dot-${tier}`, type: 'circle', source: 'stations', minzoom: cz, filter: ['==', ['get', 'tier'], tier],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, tier === 1 ? 2.8 : 2, 10, tier === 1 ? 6 : tier === 2 ? 5 : 4],
        'circle-color': ['case', ['==', ['get', 'flag'], 2], 'rgba(0,0,0,0)', C.station],
        'circle-stroke-color': ['case', ['==', ['get', 'flag'], 2], C.station, C.stationStroke],
        'circle-stroke-width': ['case', ['==', ['get', 'flag'], 2], 1.2, 1],
      },
    });
  }
  for (const [tier, , lz] of tiers) {
    layers.push({
      id: `st-label-${tier}`, type: 'symbol', source: 'stations', minzoom: lz, filter: ['==', ['get', 'tier'], tier],
      layout: {
        'text-field': ['get', 'name'], 'text-font': ['noto'], 'text-size': tier === 1 ? 13 : tier === 2 ? 12 : 11,
        'symbol-sort-key': ['-', 0, ['get', 'rank']], 'text-padding': 3,
        'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.75,
      },
      paint: { 'text-color': C.stationLabel, 'text-halo-color': C.stationHalo, 'text-halo-width': 1.4 },
    });
  }
  return layers;
}

/** 铁路网 GeoJSON：按（等级, 线名, 车流桶）合并为 MultiLineString，减少要素数 */
export function railGeoJSON(model, { regions = null, kinds = null } = {}) {
  const groups = new Map();
  model.edges.forEach((e, idx) => {
    if (regions && !regions.has(e.region)) return;
    const kind = model.edgeKinds ? model.edgeKinds[idx] : 0;
    if (kinds && !kinds.has(kind)) return;
    const bucket = Math.min(8, Math.round(Math.log2(1 + e.traffic)));
    const key = `${e.cls}|${e.name}|${bucket}`;
    let g = groups.get(key);
    if (!g) {
      g = { c: e.cls, n: model.lineNames[e.name] || '', t: e.traffic, lines: [] };
      groups.set(key, g);
    }
    g.t = Math.max(g.t, e.traffic);
    const coords = new Array(e.lons.length);
    for (let k = 0; k < e.lons.length; k++) coords[k] = [e.lons[k], e.lats[k]];
    g.lines.push(coords);
  });
  return {
    type: 'FeatureCollection',
    features: [...groups.values()].map((g) => ({ type: 'Feature', properties: { c: g.c, n: g.n, t: g.t }, geometry: { type: 'MultiLineString', coordinates: g.lines } })),
  };
}

export function stationsGeoJSON(model, { regions = null } = {}) {
  const located = model.stations.filter((s) => s.lon != null && s.flag && (!regions || regions.has(s.region)));
  const sorted = [...located].sort((a, b) => b.rank - a.rank);
  const tier = new Map();
  sorted.forEach((s, i) => tier.set(s.i, i < 40 ? 1 : i < 220 ? 2 : i < 900 ? 3 : 4));
  return {
    type: 'FeatureCollection',
    features: located.map((s) => ({
      type: 'Feature', id: s.i,
      properties: { i: s.i, name: s.name, rank: s.rank, flag: s.flag, tier: tier.get(s.i) },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
    })),
  };
}

export function setRailMode(map, theme, traffic, mode = 'vector') {
  for (const l of railLayers(mode, theme, traffic)) {
    if (!map.getLayer(l.id)) continue;
    for (const [k, v] of Object.entries(l.paint)) map.setPaintProperty(l.id, k, v);
    if (!traffic && !l.paint['line-dasharray']) {
      try { map.setPaintProperty(l.id, 'line-opacity', 1); } catch { /* ignore */ }
    }
  }
}
