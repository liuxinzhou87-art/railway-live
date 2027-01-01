#!/usr/bin/env node
/**
 * 本地服务器：静态站点（web/）+ 实时晚点接口 /api/live。
 *
 *   node scripts/server.mjs [--port 8080] [--dir web]
 *
 * /api/live 的晚点来自 yupiao.info 的公开 GTFS-Realtime TripUpdate（每 5 分钟一版，
 * 逐站到发晚点来自全国客运站大屏观测）。服务器每分钟最多拉取一次并缓存，
 * 避免客户端直接高频访问。拉取失败时返回上一次成功的数据并带 stale 标记。
 *
 * 也支持通过环境变量 LIVE_FEED 换成其他兼容 GTFS-RT 的地址（或本地文件 file://）。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { parseTripUpdates } from './gtfsrt.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const PORT = Number(arg('port', process.env.PORT || '8080'));
const DIR = path.resolve(ROOT, arg('dir', 'web'));
const FEED_URL = process.env.LIVE_FEED || 'https://yupiao.info/gtfs-rt/trip-updates.pb';
const FEED_MIN_INTERVAL = 55_000; // 两次上游请求的最小间隔
const FEED_MAX_AGE = 6 * 60_000;  // 超过这个时间没有新数据就重试
const UA = 'railway-live/1.0 (local map server; fetches public GTFS-RT once a minute)';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.pbf': 'application/x-protobuf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.webp': 'image/webp',
};
const gzCache = new Map();

// ---------- 车次停站数（用于把 GTFS-RT 的 stop_sequence 对齐到快照） ----------
let trainStopCount = new Map();
let trainFileMtime = 0;
function loadTrainIndex() {
  try {
    const file = path.join(DIR, 'data', 'trains.json');
    const st = fs.statSync(file);
    if (st.mtimeMs === trainFileMtime && trainStopCount.size) return;
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const F = Object.fromEntries(j.fields.map((f, i) => [f, i]));
    const m = new Map();
    for (const r of j.rows) m.set(r[F.no], r[F.stops].length / 5);
    trainStopCount = m;
    trainFileMtime = st.mtimeMs;
  } catch (e) {
    console.error('[live] 读取 trains.json 失败：' + e.message);
  }
}

// ---------- 实时晚点 ----------
const live = {
  lastAttempt: 0,
  lastSuccess: 0,
  fetching: null,
  tripsMap: null,
  meta: { feedTimestamp: 0, fetchedAt: null, trips: 0, delayed: 0, canceled: 0, maxDelayMin: 0 },
  error: null,
};

function dayNumOfYmd(s) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(s || ''));
  if (!m) return NaN;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400e3);
}

function buildTripsMap(feed) {
  loadTrainIndex();
  const out = {};
  let delayed = 0;
  let canceled = 0;
  let maxDelay = 0;
  let matched = 0;
  for (const ent of feed.entities) {
    const tu = ent.tripUpdate;
    const trip = tu?.trip || {};
    const no = trip.trip_id;
    const n = trainStopCount.get(no);
    if (!n) continue;
    const day = dayNumOfYmd(trip.start_date);
    if (!Number.isFinite(day)) continue;
    const arr = new Array(n).fill(null);
    const dep = new Array(n).fill(null);
    let tMax = 0;
    for (const s of tu.stop_time_update || []) {
      const k = (s.stop_sequence | 0) - 1;
      if (k < 0 || k >= n) continue;
      if (s.schedule_relationship === 1 || s.schedule_relationship === 2) continue; // SKIPPED / NO_DATA：不取晚点
      if (s.arrival && Number.isFinite(s.arrival.delay)) arr[k] = Math.round(s.arrival.delay / 60);
      if (s.departure && Number.isFinite(s.departure.delay)) dep[k] = Math.round(s.departure.delay / 60);
      if (Number.isFinite(arr[k])) tMax = Math.max(tMax, arr[k]);
      if (Number.isFinite(dep[k])) tMax = Math.max(tMax, dep[k]);
    }
    // TripDescriptor.schedule_relationship：3 = CANCELED（整趟停运）
    const isCanceled = trip.schedule_relationship === 3;
    if (isCanceled) canceled++;
    else if (tMax > 0) delayed++;
    if (tMax > maxDelay) maxDelay = tMax;
    out[`${no}|${day}`] = [isCanceled ? 1 : 0, ...arr, ...dep];
    matched++;
  }
  return {
    tripsMap: out,
    meta: {
      feedTimestamp: feed.timestamp || 0,
      fetchedAt: new Date().toISOString(),
      trips: matched,
      delayed,
      canceled,
      maxDelayMin: maxDelay,
      feedEntities: feed.entities.length,
    },
  };
}

async function fetchFeed() {
  let buf;
  if (FEED_URL.startsWith('file:')) {
    buf = fs.readFileSync(fileURLToPath(FEED_URL));
  } else {
    const res = await fetch(FEED_URL, {
      headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`上游 HTTP ${res.status}`);
    const ab = await res.arrayBuffer();
    buf = Buffer.from(ab);
  }
  // 上游可能返回 gzip（某些代理会忽略 Accept-Encoding 自动解压）
  if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
  return parseTripUpdates(new Uint8Array(buf));
}

function refreshLive(force = false) {
  const now = Date.now();
  if (live.fetching) return live.fetching;
  if (!force && now - live.lastAttempt < FEED_MIN_INTERVAL) return null;
  if (!force && live.lastSuccess && now - live.lastSuccess < FEED_MAX_AGE) return null;
  live.lastAttempt = now;
  live.fetching = (async () => {
    try {
      const feed = await fetchFeed();
      const { tripsMap, meta } = buildTripsMap(feed);
      if (!Object.keys(tripsMap).length) throw new Error('上游数据为空或车次编码不匹配');
      live.tripsMap = tripsMap;
      live.meta = meta;
      live.lastSuccess = Date.now();
      live.error = null;
      console.log(`[live] 已更新：${meta.trips} 趟车，晚点 ${meta.delayed} 趟，停运 ${meta.canceled} 趟，数据时刻 ${new Date(meta.feedTimestamp * 1000).toISOString()}`);
    } catch (e) {
      live.error = e.message || String(e);
      console.error('[live] 拉取失败：' + live.error);
    } finally {
      live.fetching = null;
    }
  })();
  return live.fetching;
}

function liveJSON() {
  if (!live.tripsMap) {
    return { ok: false, error: live.error || '实时数据尚未就绪', loading: !!live.fetching };
  }
  const age = Date.now() - live.lastSuccess;
  return {
    ok: true,
    ...live.meta,
    stale: age > 15 * 60_000,
    staleSec: Math.round(age / 1000),
    error: live.error,
    tripsMap: live.tripsMap,
  };
}

// 启动后立即拉一次，之后每次请求按需刷新
refreshLive(true);

// ---------- 静态文件 ----------
function serveStatic(req, res) {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p === '/') p = '/index.html';
  const file = path.join(DIR, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(DIR)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const cache = p.startsWith('/vendor/') || p.startsWith('/data/basemap/') || p.startsWith('/fonts/')
      ? 'public, max-age=86400' : 'no-cache';
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const headers = { 'Content-Type': type, 'Cache-Control': cache, ETag: etag };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    const compressible = /json|javascript|css|html|svg|text|protobuf/.test(type);
    if (compressible && /\bgzip\b/.test(req.headers['accept-encoding'] || '') && st.size > 1024) {
      const key = file + ':' + st.mtimeMs;
      let buf = gzCache.get(key);
      if (!buf) { buf = zlib.gzipSync(fs.readFileSync(file), { level: 6 }); gzCache.set(key, buf); }
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': buf.length, Vary: 'Accept-Encoding' });
      return res.end(req.method === 'HEAD' ? undefined : buf);
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/live') {
    // 访问时按需刷新（受最小间隔约束）
    refreshLive(false);
    const body = JSON.stringify(liveJSON());
    const acceptGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (acceptGzip) {
      const buf = zlib.gzipSync(Buffer.from(body), { level: 6 });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip',
        'Content-Length': buf.length, 'Cache-Control': 'no-store', Vary: 'Accept-Encoding',
      });
      return res.end(req.method === 'HEAD' ? undefined : buf);
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  if (url.pathname === '/api/health') {
    const body = JSON.stringify({ ok: true, live: liveJSON().ok, lastSuccess: live.lastSuccess || null, error: live.error });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(body);
  }
  serveStatic(req, res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  铁路实时地图 已启动： http://localhost:${PORT}`);
  console.log(`  实时晚点：${FEED_URL}`);
  console.log('  （Ctrl+C 退出）\n');
});
