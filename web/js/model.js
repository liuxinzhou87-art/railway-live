// 核心模型：解码铁路数据，计算任意时刻的列车位置（可选叠加实时晚点）。
// 纯逻辑，不依赖 DOM，可在 Node 中测试。
//
// 数据格式（web/data/*.json）来自公开的中国铁路快照：
//   network.json  线路边： [等级, 线名索引, 日均车流, 差分经度, 差分纬度, …]（q=1e5）
//   stations.json 车站：   [站名, 电报码, 拼音, 简拼, 城市, 经度*1e5, 纬度*1e5, 定位标记, 日均停靠]
//   trains.json   车次：   [train_no, 车次号, 别名, 车种, 开行日索引[], 停站平铺]
//   paths.json    径路：   每条区段为边序列（delta1 压缩）
// 其中 停站 = [车站索引, 到达分钟, 出发分钟, 里程(10m，-1 未知), 径路引用]
// 径路引用指向 paths.segs：正数正向、负数反向；0 表示该站后没有区段。

export const TZ = 8 * 3600e3;
export const DAY = 86400e3;
const R = 6371008.8;
const RAD = Math.PI / 180;

export function haversine(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function bearing(lon1, lat1, lon2, lat2) {
  const y = Math.sin((lon2 - lon1) * RAD) * Math.cos(lat2 * RAD);
  const x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) - Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos((lon2 - lon1) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

// ---------------- 北京时间 ----------------
export const dayNumOf = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
};
export const dateOfDayNum = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const dayStartMs = (n) => n * DAY - TZ;

export function cst(ms) {
  const local = ms + TZ;
  const dayNum = Math.floor(local / DAY);
  const minutes = (local - dayNum * DAY) / 60000;
  return { dayNum, minutes, weekday: new Date(dayNum * DAY).getUTCDay() };
}

export const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function fmtClock(minutes, withSeconds = false) {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = Math.floor(m % 60);
  const s = Math.floor((m * 60) % 60);
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}${withSeconds ? ':' + String(s).padStart(2, '0') : ''}`;
}

export function fmtDateTime(ms, withSeconds = true) {
  const c = cst(ms);
  return `${dateOfDayNum(c.dayNum)} 星期${WEEKDAYS[c.weekday]} ${fmtClock(c.minutes, withSeconds)}`;
}

export function fmtDuration(minutes) {
  if (!Number.isFinite(minutes)) return '—';
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h}小时${mm ? mm + '分' : ''}` : `${mm}分`;
}

export const TRAIN_CLASSES = {
  G: { name: '高速动车组', short: '高铁' },
  C: { name: '城际动车组', short: '城际' },
  D: { name: '动车组', short: '动车' },
  Z: { name: '直达特快', short: '直达' },
  T: { name: '特快', short: '特快' },
  K: { name: '快速', short: '快速' },
  S: { name: '市郊列车', short: '市郊' },
  Y: { name: '旅游列车', short: '旅游' },
  L: { name: '临时客车', short: '临客' },
  O: { name: '普快/普客', short: '普客' },
};

export const CLASS_ORDER = ['G', 'D', 'C', 'Z', 'T', 'K', 'O', 'S', 'Y', 'L'];

const ACCEL_MIN = { G: 4, C: 3, D: 3.5, Z: 3, T: 3, K: 2.5 };

// ---------------- 模型 ----------------
export class Model {
  constructor({ meta, network, stations, trains, paths }) {
    this.meta = meta;
    this.decodeNetwork(network);
    this.decodeStations(stations);
    this.decodeTrains(trains);
    this.segs = paths.enc === 'delta1' ? paths.segs.map(decodePath) : paths.segs;
    this.segCache = new Map();
    this.dates = meta.dates;
    this.dayNums = meta.dates.map(dayNumOf);
    this.dayIndex = new Map(this.dayNums.map((d, i) => [d, i]));
    this.trainsByDay = this.dayNums.map(() => []);
    this.trains.forEach((t, ti) => {
      for (const di of t.days) this.trainsByDay[di]?.push(ti);
    });
    this.maxSpanDays = Math.min(6, Math.ceil(this.trains.reduce((m, t) => Math.max(m, t.t1), 0) / 1440));
    this.buildStationIndex();
    this.buildTrainRegions();
    // 实时晚点（由 live.js 填充）：Map<`${train_no}|${dayNum}` → {arr, dep, delayed, canceled}>
    this.live = new Map();
    this.liveEnabled = false;
    this.useLive = true;
  }

  decodeNetwork(net) {
    const q = net.q;
    this.lineNames = net.names;
    this.edgeKinds = net.kinds || null;
    const edges = new Array(net.edges.length);
    for (let i = 0; i < net.edges.length; i++) {
      const row = net.edges[i];
      const n = (row.length - 3) / 2;
      const lons = new Float64Array(n);
      const lats = new Float64Array(n);
      const cum = new Float64Array(n);
      let x = 0;
      let y = 0;
      for (let k = 0; k < n; k++) {
        x += row[3 + 2 * k];
        y += row[4 + 2 * k];
        lons[k] = x / q;
        lats[k] = y / q;
        if (k) cum[k] = cum[k - 1] + haversine(lons[k - 1], lats[k - 1], lons[k], lats[k]);
      }
      edges[i] = {
        cls: row[0], name: row[1], traffic: row[2], lons, lats, cum, len: n ? cum[n - 1] : 0,
        region: net.regions ? net.regions[i] : 0,
      };
    }
    this.edges = edges;
  }

  decodeStations(st) {
    const F = Object.fromEntries(st.fields.map((f, i) => [f, i]));
    this.stations = st.rows.map((r, i) => ({
      i,
      name: r[F.name],
      tele: r[F.tele],
      py: r[F.py],
      abbr: r[F.abbr],
      city: r[F.city],
      lon: r[F.x] == null ? null : r[F.x] / 1e5,
      lat: r[F.y] == null ? null : r[F.y] / 1e5,
      flag: r[F.flag],
      rank: r[F.rank],
      region: st.regions ? st.regions[i] : 0,
      province: st.provinces ? st.provinces[i] : null,
    }));
    this.stationByName = new Map(this.stations.map((s) => [s.name, s]));
  }

  decodeTrains(tr) {
    const F = Object.fromEntries(tr.fields.map((f, i) => [f, i]));
    this.trains = tr.rows.map((r, ti) => {
      const flat = r[F.stops];
      const n = flat.length / 5;
      const st = new Int32Array(n);
      const arr = new Int32Array(n);
      const dep = new Int32Array(n);
      const dist = new Float64Array(n);
      const seg = new Int32Array(n);
      for (let k = 0; k < n; k++) {
        st[k] = flat[5 * k];
        arr[k] = flat[5 * k + 1];
        dep[k] = flat[5 * k + 2];
        dist[k] = flat[5 * k + 3] < 0 ? -1 : flat[5 * k + 3] * 10;
        seg[k] = flat[5 * k + 4];
      }
      // 可显示区段：从第一个到最后一个有径路的“锚点”车站
      const anchors = [];
      for (let k = 0; k < n; k++) if (seg[k] !== 0) anchors.push(k);
      if (anchors.length) {
        let last = -1;
        for (let k = n - 1; k >= 0; k--) {
          if (dist[k] >= 0) {
            last = k;
            break;
          }
        }
        if (last > anchors[anchors.length - 1]) anchors.push(last);
        else anchors.length = 0;
      }
      const drawable = anchors.length >= 2;
      return {
        ti,
        no: r[F.no],
        code: r[F.code],
        codes: r[F.codes] || r[F.code],
        cls: r[F.cls],
        days: r[F.days],
        n,
        st,
        arr,
        dep,
        dist,
        seg,
        anchors,
        drawable,
        t0: drawable ? dep[anchors[0]] : dep[0],
        t1: drawable ? arr[anchors[anchors.length - 1]] : arr[n - 1],
        start: dep[0],
        end: arr[n - 1],
      };
    });
    this.trainByCode = new Map();
    this.trainByNo = new Map();
    for (const t of this.trains) {
      this.trainByNo.set(t.no, t);
      for (const c of String(t.codes).split('/')) {
        const key = c.toUpperCase();
        if (!this.trainByCode.has(key)) this.trainByCode.set(key, []);
        this.trainByCode.get(key).push(t);
      }
    }
  }

  buildStationIndex() {
    this.stationStops = this.stations.map(() => []);
    for (const t of this.trains) {
      for (let k = 0; k < t.n; k++) this.stationStops[t.st[k]]?.push([t.ti, k]);
    }
  }

  /** 每个车次经过哪些地区（位掩码：1<<region），用于按“范围”过滤列车 */
  buildTrainRegions() {
    for (const t of this.trains) {
      let mask = 0;
      for (let k = 0; k < t.n; k++) {
        const r = this.stations[t.st[k]]?.region ?? 0;
        mask |= 1 << r;
      }
      t.regionMask = mask || 1;
    }
  }

  /**
   * 用省级行政区多边形建立“点 → 地区”索引（0 大陆、1 香港、2 澳门、3 台湾、4 境外）。
   * 供列车、地图过滤使用；只依赖底图 provinces GeoJSON。
   */
  setRegionGeometry(provinces) {
    const features = provinces?.features || [];
    const regions = [];
    for (const f of features) {
      if (!f.geometry) continue;
      const name = f.properties?.name || '';
      const region = name === '香港' ? 1 : name === '澳门' ? 2 : name === '台湾' ? 3 : 0;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      let w = 180; let s = 90; let e = -180; let n = -90;
      for (const poly of polys) {
        for (const [x, y] of poly[0]) {
          if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
        }
      }
      regions.push({ name, region, polys, w, s, e, n });
    }
    this._regions = regions;
  }

  /** 坐标所在地区：0 大陆、1 香港、2 澳门、3 台湾、4 境外 */
  regionOfPoint(lon, lat) {
    const regs = this._regions;
    if (!regs) return 0;
    for (const p of regs) {
      if (lon < p.w || lon > p.e || lat < p.s || lat > p.n) continue;
      for (const poly of p.polys) {
        if (pointInRing(lon, lat, poly[0])) return p.region;
      }
    }
    return 4;
  }

  // ---------- 日期映射：超出快照范围时按“同星期几”映射 ----------
  mapDay(dayNum) {
    const i = this.dayIndex.get(dayNum);
    if (i !== undefined) return { idx: i, exact: true };
    const wd = new Date(dayNum * DAY).getUTCDay();
    let best = -1;
    let bestD = Infinity;
    this.dayNums.forEach((d, j) => {
      const same = new Date(d * DAY).getUTCDay() === wd;
      const score = Math.abs(d - dayNum) + (same ? 0 : 10000);
      if (score < bestD) {
        bestD = score;
        best = j;
      }
    });
    return { idx: best, exact: false };
  }

  runsOnDay(t, dayNum) {
    const m = this.mapDay(dayNum);
    return m.idx >= 0 && t.days.includes(m.idx);
  }

  /** 某车次某始发日的实时晚点（未启用或未匹配时返回 null） */
  liveFor(t, dayNum) {
    if (!this.liveEnabled || !this.useLive || !this.live.size) return null;
    return this.live.get(`${t.no}|${dayNum}`) || null;
  }

  /**
   * 某时刻所有在途（可显示）车次。
   * @param {number} ms 时间戳
   * @param {(t:object)=>boolean} [filter]
   * @param {boolean} [withMargin] 叠加实时晚点时放宽起止时间，由 state() 做最终判断
   */
  activeRuns(ms, filter, withMargin = false) {
    const { dayNum, minutes } = cst(ms);
    const out = [];
    const margin = withMargin && this.liveEnabled && this.useLive ? 180 : 0;
    for (let k = 0; k <= this.maxSpanDays; k++) {
      const day = dayNum - k;
      const m = this.mapDay(day);
      if (m.idx < 0) continue;
      const rel = minutes + k * 1440;
      for (const ti of this.trainsByDay[m.idx]) {
        const t = this.trains[ti];
        if (!t.drawable) continue;
        if (rel < t.t0 - margin || rel > t.t1 + margin) continue;
        if (filter && !filter(t)) continue;
        const live = this.liveFor(t, day);
        if (live?.canceled) continue;
        out.push({ t, day, rel });
      }
    }
    return out;
  }

  // ---------- 几何 ----------
  segPolyline(ref) {
    const i = Math.abs(ref) - 1;
    let pl = this.segCache.get(i);
    if (!pl) {
      pl = this.decodeSeg(this.segs[i]);
      this.segCache.set(i, pl);
    }
    return pl;
  }

  decodeSeg(p) {
    const lons = [];
    const lats = [];
    const push = (x, y) => {
      const n = lons.length;
      if (n && Math.abs(lons[n - 1] - x) < 1e-9 && Math.abs(lats[n - 1] - y) < 1e-9) return;
      lons.push(x);
      lats.push(y);
    };
    if (p[0] === -1) {
      const a = this.stations[p[1]];
      const b = this.stations[p[2]];
      push(a.lon, a.lat);
      push(b.lon, b.lat);
    } else {
      const [oA, oB, ...es] = p;
      const piece = (e, from, to) => {
        const E = this.edges[e];
        const [x0, y0] = pointAt(E, from);
        push(x0, y0);
        const { cum } = E;
        if (to > from) {
          for (let k = 0; k < cum.length; k++) if (cum[k] > from && cum[k] < to) push(E.lons[k], E.lats[k]);
        } else {
          for (let k = cum.length - 1; k >= 0; k--) if (cum[k] < from && cum[k] > to) push(E.lons[k], E.lats[k]);
        }
        const [x1, y1] = pointAt(E, to);
        push(x1, y1);
      };
      if (es.length === 1) piece(Math.abs(es[0]) - 1, oA, oB);
      else {
        es.forEach((se, i) => {
          const e = Math.abs(se) - 1;
          const E = this.edges[e];
          if (i === 0) piece(e, oA, se > 0 ? E.len : 0);
          else if (i === es.length - 1) piece(e, se > 0 ? 0 : E.len, oB);
          else piece(e, se > 0 ? 0 : E.len, se > 0 ? E.len : 0);
        });
      }
    }
    const n = lons.length;
    const L = Float64Array.from(lons);
    const T = Float64Array.from(lats);
    const cum = new Float64Array(n);
    for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + haversine(L[k - 1], T[k - 1], L[k], T[k]);
    return { lons: L, lats: T, cum, len: n ? cum[n - 1] : 0 };
  }

  /** 列车全程（可显示部分）在距离 d（米）处的位置与方向 */
  locate(t, d) {
    const A = t.anchors;
    let k = 0;
    while (k < A.length - 2 && t.dist[A[k + 1]] <= d) k++;
    const ref = t.seg[A[k]];
    const pl = this.segPolyline(ref);
    const segStart = t.dist[A[k]];
    const segEnd = t.dist[A[k + 1]];
    const span = segEnd - segStart;
    let off = span > 0 ? ((d - segStart) / span) * pl.len : 0;
    off = Math.max(0, Math.min(pl.len, off));
    if (ref < 0) off = pl.len - off;
    const i = seek(pl.cum, off);
    const j = Math.min(i + 1, pl.lons.length - 1);
    const s = pl.cum[j] - pl.cum[i];
    const f = s > 0 ? (off - pl.cum[i]) / s : 0;
    const lon = pl.lons[i] + f * (pl.lons[j] - pl.lons[i]);
    const lat = pl.lats[i] + f * (pl.lats[j] - pl.lats[i]);
    let b = j > i ? bearing(pl.lons[i], pl.lats[i], pl.lons[j], pl.lats[j]) : 0;
    if (ref < 0) b = (b + 180) % 360;
    return { lon, lat, bearing: b };
  }

  /**
   * 列车在相对始发日 0 点 rel 分钟时的状态。
   * @param {object} t
   * @param {number} rel
   * @param {{arr: Float64Array, dep: Float64Array}} [live] 叠加晚点后的到发时刻（分钟）
   */
  state(t, rel, live) {
    if (!t.drawable) return null;
    const arr = live ? live.arr : t.arr;
    const dep = live ? live.dep : t.dep;
    const A = t.anchors;
    if (rel < dep[A[0]] || rel > arr[A[A.length - 1]]) return null;

    let lo = 0;
    let hi = t.n - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (arr[m] <= rel) lo = m;
      else hi = m - 1;
    }
    let i = lo;
    if (arr[i] > rel) i = 0;

    let d;
    let moving = false;
    let speed = 0;
    let j = i;
    let status = 'stop';

    if (rel <= dep[i] || i === t.n - 1) {
      d = this.distanceAt(t, i, rel, arr, dep);
      status = i === t.n - 1 ? 'done' : 'stop';
    } else {
      j = i + 1;
      while (j < t.n - 1 && t.dist[j] < 0) j++;
      let a = i;
      while (a > 0 && t.dist[a] < 0) a--;
      const T = arr[j] - dep[i];
      const D = t.dist[j] - t.dist[a];
      const f = T > 0 ? (rel - dep[i]) / T : 1;
      const acc = Math.min(0.3, (ACCEL_MIN[t.cls] || 2) / Math.max(T, 1));
      const vmax = 1 / (1 - acc);
      let s;
      let v;
      if (f < acc) {
        s = (0.5 * vmax * f * f) / acc;
        v = (vmax * f) / acc;
      } else if (f <= 1 - acc) {
        s = 0.5 * vmax * acc + vmax * (f - acc);
        v = vmax;
      } else {
        s = 1 - (0.5 * vmax * (1 - f) ** 2) / acc;
        v = (vmax * (1 - f)) / acc;
      }
      d = t.dist[a] + s * D;
      moving = true;
      status = 'moving';
      speed = T > 0 ? (v * D) / 1000 / (T / 60) : 0;
    }
    if (d < 0) return null;
    const p = this.locate(t, d);
    return { ...p, moving, i, j, speed, d, status, arr: arr[i], dep: dep[i] };
  }

  /** 停靠时若该站没有里程（-1），按前后已知里程的站与时刻插值 */
  distanceAt(t, i, rel, arr, dep) {
    if (t.dist[i] >= 0) return t.dist[i];
    let a = i;
    while (a > 0 && t.dist[a] < 0) a--;
    let b = i + 1;
    while (b < t.n && t.dist[b] < 0) b++;
    if (b >= t.n || t.dist[a] < 0) return -1;
    const T = arr[b] - dep[a];
    const f = T > 0 ? (rel - dep[a]) / T : 0;
    const k = Math.max(0, Math.min(1, f));
    return t.dist[a] + k * (t.dist[b] - t.dist[a]);
  }

  /** 列车全程折线（可显示部分），用于高亮 */
  routeCoords(t) {
    const coords = [];
    if (!t.drawable) return coords;
    const A = t.anchors;
    for (let k = 0; k < A.length - 1; k++) {
      const ref = t.seg[A[k]];
      const pl = this.segPolyline(ref);
      const n = pl.lons.length;
      for (let q = 0; q < n; q++) {
        const idx = ref > 0 ? q : n - 1 - q;
        if (coords.length && q === 0) continue;
        coords.push([pl.lons[idx], pl.lats[idx]]);
      }
    }
    return coords;
  }

  stopTimes(t, dayNum, k) {
    const base = dayStartMs(dayNum);
    return { arr: base + t.arr[k] * 60000, dep: base + t.dep[k] * 60000 };
  }

  // ---------------- 查询 ----------------
  get cityStations() {
    if (!this._cities) {
      this._cities = new Map();
      for (const s of this.stations) {
        if (!s.city) continue;
        if (!this._cities.has(s.city)) this._cities.set(s.city, []);
        this._cities.get(s.city).push(s.i);
      }
      for (const a of this._cities.values()) a.sort((x, y) => (this.stations[y].rank || 0) - (this.stations[x].rank || 0));
    }
    return this._cities;
  }

  stopsAt(set) {
    const m = new Map();
    for (const si of set) {
      for (const [ti, k] of this.stationStops[si] || []) {
        let a = m.get(ti);
        if (!a) m.set(ti, (a = []));
        a.push(k);
      }
    }
    for (const a of m.values()) a.sort((x, y) => x - y);
    return m;
  }

  leg(t, day, ka, kb) {
    const base = dayStartMs(day);
    const dep = base + t.dep[ka] * 60000;
    const arr = base + t.arr[kb] * 60000;
    const km = t.dist[ka] >= 0 && t.dist[kb] >= 0 ? (t.dist[kb] - t.dist[ka]) / 1000 : null;
    return { t, day, ka, kb, dep, arr, dur: (arr - dep) / 60000, km };
  }

  /** 直达车次：dayNum 当天从 fromSet 任一站上车、之后在 toSet 任一站下车 */
  queryDirect(fromSet, toSet, dayNum) {
    const toIdx = this.stopsAt(toSet);
    const best = new Map();
    for (const si of fromSet) {
      for (const [ti, ka] of this.stationStops[si] || []) {
        const ks = toIdx.get(ti);
        if (!ks) continue;
        const t = this.trains[ti];
        if (ka >= t.n - 1) continue;
        const kb = ks.find((k) => k > ka);
        if (kb === undefined) continue;
        const day = dayNum - Math.floor(t.dep[ka] / 1440);
        if (!this.runsOnDay(t, day)) continue;
        const r = this.leg(t, day, ka, kb);
        const key = `${ti}|${day}`;
        const cur = best.get(key);
        if (!cur || r.dur < cur.dur) best.set(key, r);
      }
    }
    return [...best.values()].sort((a, b) => a.dep - b.dep || a.arr - b.arr);
  }

  /**
   * 一次中转：第一程 dayNum 当天从出发站上车，在日均停靠不少于 minRank 趟的车站换乘。
   * 同站换乘等候 minWait–maxWait 分钟；同城换站（如昆明→昆明南）至少等 minWaitCity 分钟。
   * 返回 [{ a, b, x（下车站）, y（换乘上车站）, wait, dep, arr, dur }]，按出发时间排序。
   */
  queryTransfer(fromSet, toSet, dayNum, { minWait = 20, minWaitCity = 90, maxWait = 360, minRank = 20, limit = 20 } = {}) {
    const toIdx = this.stopsAt(toSet);
    const fromIdx = this.stopsAt(fromSet);
    const cities = this.cityStations;
    const rankOf = (i) => this.stations[i].rank || 0;
    const byFirst = new Map();
    for (const si of fromSet) {
      for (const [ti1, ka] of this.stationStops[si] || []) {
        const t1 = this.trains[ti1];
        if (ka >= t1.n - 1) continue;
        const ks1 = toIdx.get(ti1);
        if (ks1 && ks1.some((k) => k > ka)) continue; // 能直达的车不算中转
        const d1 = dayNum - Math.floor(t1.dep[ka] / 1440);
        if (!this.runsOnDay(t1, d1)) continue;
        const base1 = dayStartMs(d1);
        const key1 = `${ti1}|${d1}`;
        let best = byFirst.get(key1) || null;
        for (let kx = ka + 1; kx < t1.n; kx++) {
          const x = t1.st[kx];
          if (fromSet.has(x) || toSet.has(x) || rankOf(x) < minRank) continue;
          const arrX = base1 + t1.arr[kx] * 60000;
          const city = this.stations[x].city;
          const ys = city && cities.has(city) ? cities.get(city).filter((y) => y === x || (rankOf(y) >= minRank && !fromSet.has(y) && !toSet.has(y))) : [x];
          for (const y of ys) {
            const lo = arrX + (y === x ? minWait : minWaitCity) * 60000; const hi = arrX + maxWait * 60000;
            for (const [ti2, k2] of this.stationStops[y]) {
              if (ti2 === ti1) continue;
              const ks = toIdx.get(ti2);
              if (!ks) continue;
              const t2 = this.trains[ti2];
              if (k2 >= t2.n - 1) continue;
              const kb = ks.find((k) => k > k2);
              if (kb === undefined) continue;
              if (fromIdx.get(ti2)?.some((k) => k < k2)) continue;
              const off = t2.dep[k2] * 60000;
              const dA = Math.ceil((lo - off + TZ) / DAY); const dB = Math.floor((hi - off + TZ) / DAY);
              for (let d2 = dA; d2 <= dB; d2++) {
                if (!this.runsOnDay(t2, d2)) continue;
                const arrB = dayStartMs(d2) + t2.arr[kb] * 60000;
                const score = (y === x ? 1e6 : 0) + rankOf(y);
                if (!best || arrB < best.arr || (arrB === best.arr && score > best.score)) {
                  best = { a: [ti1, d1, ka, kx], b: [ti2, d2, k2, kb], x, y, arr: arrB, score };
                }
                break;
              }
            }
          }
        }
        if (best) byFirst.set(key1, best);
      }
    }
    const opts = [...byFirst.values()].map((o) => {
      const a = this.leg(this.trains[o.a[0]], o.a[1], o.a[2], o.a[3]);
      const b = this.leg(this.trains[o.b[0]], o.b[1], o.b[2], o.b[3]);
      return { a, b, x: o.x, y: o.y, wait: (b.dep - a.arr) / 60000, dep: a.dep, arr: b.arr, dur: (b.arr - a.dep) / 60000 };
    });
    // 非劣方案：按出发从晚到早扫描，只保留比所有更晚出发的方案到得更早的
    opts.sort((p, q) => q.dep - p.dep || p.arr - q.arr);
    let kept = []; let minArr = Infinity;
    for (const o of opts) if (o.arr < minArr) { kept.push(o); minArr = o.arr; }
    const fastest = Math.min(...kept.map((o) => o.dur));
    kept = kept.filter((o) => o.dur <= fastest * 1.3 + 120);
    if (kept.length > limit) kept = kept.sort((p, q) => p.dur - q.dur).slice(0, limit);
    return kept.sort((p, q) => p.dep - q.dep);
  }

  /** 中转方案：先找 6 小时内能接续的；太少时放宽到 20 小时（长途常需隔夜换乘） */
  transferOptions(fromSet, toSet, dayNum) {
    const r = this.queryTransfer(fromSet, toSet, dayNum);
    return r.length >= 3 ? r : this.queryTransfer(fromSet, toSet, dayNum, { maxWait: 1200 });
  }

  findStations(q, limit = 10) {
    const s = String(q || '').trim();
    if (!s) return [];
    const low = s.toLowerCase();
    const scored = [];
    for (const st of this.stations) {
      let score = 0;
      if (st.name === s) score = 100;
      else if (st.name.startsWith(s)) score = 80;
      else if (st.name.includes(s)) score = 60;
      else if (st.abbr && st.abbr === low) score = 70;
      else if (st.py && st.py.startsWith(low)) score = 50;
      else if (st.py && st.py.includes(low)) score = 30;
      else if (st.tele && st.tele.toLowerCase() === low) score = 90;
      if (score) scored.push([score, st]);
    }
    scored.sort((a, b) => b[0] - a[0] || (b[1].rank || 0) - (a[1].rank || 0));
    return scored.slice(0, limit).map((x) => x[1]);
  }

  /** 解析站到站查询中的地名：城市（多站）或单个车站 */
  resolvePlace(q, preferCity = false) {
    const raw = String(q || '').trim();
    if (!raw) return null;
    const stripped = raw.replace(/(火车站|高铁站|站)$/, '');
    const explicitStation = /(火车站|高铁站|站)$/.test(raw);
    if (preferCity && !explicitStation) {
      const city = this.cityStations.get(stripped);
      if (city && city.length) return { label: stripped, set: new Set(city), kind: 'city' };
    }
    const st = this.stationByName.get(stripped);
    if (st) return { label: st.name, set: new Set([st.i]), kind: 'station' };
    const city = this.cityStations.get(stripped);
    if (city && city.length) return { label: stripped, set: new Set(city), kind: 'city' };
    return null;
  }
}

/** 解码 build.mjs 中 encodePath 的压缩径路 */
export function decodePath(p) {
  if (p[0] === -1) return p;
  const out = [p[0], p[1], p[2]];
  let prev = Math.abs(p[2]);
  for (let i = 3; i < p.length; i++) {
    const v = p[i];
    const neg = v & 1;
    const z = v >>> 1;
    const d = z & 1 ? -(z + 1) / 2 : z / 2;
    prev += d;
    out.push(neg ? -prev : prev);
  }
  return out;
}

function seek(cum, off) {
  let lo = 0;
  let hi = cum.length - 1;
  if (off <= 0) return 0;
  if (off >= cum[hi]) return Math.max(0, hi - 1);
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (cum[m] <= off) lo = m;
    else hi = m - 1;
  }
  return lo;
}

export function pointAt(E, off) {
  const { lons, lats, cum } = E;
  const n = lons.length;
  if (off <= 0) return [lons[0], lats[0]];
  if (off >= cum[n - 1]) return [lons[n - 1], lats[n - 1]];
  const i = seek(cum, off);
  const s = cum[i + 1] - cum[i];
  const f = s > 0 ? (off - cum[i]) / s : 0;
  return [lons[i] + f * (lons[i + 1] - lons[i]), lats[i] + f * (lats[i + 1] - lats[i])];
}

export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0]; const yi = ring[i][1];
    const xj = ring[j][0]; const yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
