// 实时晚点数据：从本站 /api/live 获取逐站到发晚点（由 scripts/server.mjs 解析 GTFS-Realtime 得到），
// 叠加到模型的车次时刻上。位置仍按时刻表沿铁路线推算，晚点来自车站大屏观测。
//
// /api/live 返回：
// {
//   ok: true, feedTimestamp: <unix 秒>, fetchedAt: <ISO>, trips: 4254, delayed: 2577, canceled: 3, maxDelayMin: 212,
//   tripsMap: { "<train_no>|<dayNum>": [canceled(0|1), arrDelay0…arrDelayN-1, depDelay0…depDelayN-1] }
// }
// 数组顺序与车次停站顺序一致；null 表示该站没有观测。

export const LIVE_URL = '/api/live';
export const LIVE_INTERVAL = 60_000;

export class LiveData {
  constructor(model, { url = LIVE_URL, interval = LIVE_INTERVAL, onUpdate } = {}) {
    this.model = model;
    this.url = url;
    this.interval = interval;
    this.onUpdate = onUpdate;
    this.timer = 0;
    this.loading = false;
    this.status = 'idle'; // idle | loading | ok | error
    this.error = null;
    this.feedTimestamp = 0;
    this.fetchedAt = null;
    this.trips = 0;
    this.delayed = 0;
    this.canceled = 0;
    this.maxDelay = 0;
    this.lastUpdate = 0;
  }

  start() {
    this.refresh();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.refresh(), this.interval);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = 0;
  }

  async refresh() {
    if (this.loading) return;
    this.loading = true;
    if (this.status !== 'ok') this.status = 'loading';
    try {
      const res = await fetch(this.url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json || json.ok === false) throw new Error(json?.error || '实时数据不可用');
      this.apply(json);
      this.status = 'ok';
      this.error = null;
    } catch (e) {
      this.error = e.message || String(e);
      // 保留上一次成功的数据，继续按旧晚点推算
      if (this.status !== 'ok') this.status = 'error';
    } finally {
      this.loading = false;
      this.onUpdate?.();
    }
  }

  apply(json) {
    const model = this.model;
    const map = new Map();
    for (const [key, rec] of Object.entries(json.tripsMap || {})) {
      const sep = key.lastIndexOf('|');
      if (sep < 0) continue;
      const no = key.slice(0, sep);
      const day = Number(key.slice(sep + 1));
      const t = model.trainByNo.get(no);
      if (!t || !Number.isFinite(day) || !Array.isArray(rec)) continue;
      const n = t.n;
      const arrDel = rec.slice(1, 1 + n);
      const depDel = rec.slice(1 + n, 1 + 2 * n);
      if (arrDel.length !== n || depDel.length !== n) continue;
      const canceled = !!rec[0];
      const arr = Float64Array.from(t.arr);
      const dep = Float64Array.from(t.dep);
      fillDelays(arr, arrDel, n);
      fillDelays(dep, depDel, n);
      let tMax = 0;
      for (let k = 0; k < n; k++) {
        if (Number.isFinite(arrDel[k])) tMax = Math.max(tMax, arrDel[k]);
        if (Number.isFinite(depDel[k])) tMax = Math.max(tMax, depDel[k]);
      }
      map.set(key, { arr, dep, canceled, maxDelay: tMax });
    }
    model.live = map;
    model.liveEnabled = map.size > 0;
    this.trips = map.size;
    this.delayed = json.delayed ?? 0;
    this.canceled = json.canceled ?? 0;
    this.maxDelay = json.maxDelayMin ?? 0;
    this.feedTimestamp = json.feedTimestamp || 0;
    this.fetchedAt = json.fetchedAt || null;
    this.lastUpdate = Date.now();
  }
}

/** 把逐站晚点（分钟，null 表示未知）加到 base 上；未知的站按前后已知值线性插值，两端沿用最近已知值 */
export function fillDelays(base, delays, n) {
  const known = [];
  for (let k = 0; k < n; k++) if (Number.isFinite(delays[k])) known.push(k);
  if (!known.length) return; // 完全未知：保持图定时刻
  for (let k = 0; k < n; k++) {
    let d;
    if (Number.isFinite(delays[k])) d = delays[k];
    else {
      let lo = -1; let hi = -1;
      for (const idx of known) { if (idx < k) lo = idx; else { hi = idx; break; } }
      if (lo < 0) d = delays[hi];
      else if (hi < 0) d = delays[lo];
      else d = delays[lo] + ((k - lo) / (hi - lo)) * (delays[hi] - delays[lo]);
    }
    base[k] += d;
  }
}
