// 动车组车型解析与资料库（纯数据 + 纯函数，可在 Node 与浏览器中共用）。
// 输入：api.rail.re 返回的车底编号（如 CR400AFAZ2311、CRH380A2835、CR200JC6050）。
// 输出：{ model: 'CR400AF-AZ', set: '2311', family: 'CR400AF' } 以及车型介绍。

/**
 * 已知车型前缀（按长度从长到短匹配），用于把车底编号拆成“车型 + 车组号”。
 * 顺序很重要：CRH380CL 必须在 CRH380C 之前，CR400AF 必须在 CR400A 之前等。
 */
const BASE_PREFIXES = [
  'CR400AF', 'CR400BF', 'CR300AF', 'CR300BF', 'CR220J', 'CR200J',
  'CRH380A', 'CRH380B', 'CRH380C', 'CRH380D',
  'CRH2A', 'CRH2B', 'CRH2C', 'CRH2E', 'CRH1A', 'CRH1B', 'CRH1E',
  'CRH3A', 'CRH3C', 'CRH5A', 'CRH5G', 'CRH6A', 'CRH6F',
  'NDJ3', 'CJ1', 'CJ2',
];

/** 车底编号 → { emu, model, set, family }；无法识别时返回 null */
export function parseEmuNo(raw) {
  if (!raw) return null;
  let s = String(raw).trim().toUpperCase()
    .replace(/[（(].*?[）)]/g, '')
    .replace(/^新/, '')
    .replace(/统型重联|统型|重联|型|@/g, '')
    .replace(/\s+/g, '');
  if (!s) return null;
  const m = s.match(/^(.*?[A-Z])(\d{3,4})$/);
  if (!m) return null;
  const letters = m[1];
  const set = m[2];
  // 找到最长的已知前缀
  let base = null;
  for (const p of BASE_PREFIXES) {
    if (letters.startsWith(p)) { base = p; break; }
  }
  if (!base) {
    // 未知前缀：原样作为车型，去掉末尾数字
    return { emu: String(raw).trim(), model: letters, set, family: letters };
  }
  const suffix = letters.slice(base.length);
  let model;
  if (/^CR400|^CR300|^CR220|^CR200/.test(base)) {
    // 复兴号：变型字母用连字符连接，如 CR400AF-A、CR400AF-AZ、CR400AF-G
    model = suffix ? `${base}-${suffix}` : base;
  } else if (base === 'CRH6F' && suffix) {
    model = `${base}-${suffix}`; // CRH6F-A
  } else {
    // 和谐号：变型字母直接拼在后面，如 CRH380AL、CRH380BG、CRH2A
    model = base + suffix;
  }
  return { emu: String(raw).trim(), model, set, family: base };
}

/**
 * 车型资料：运营速度、编组、定员、制造商、特点与照片。
 * 数据整理自公开资料（中国铁路、中车、维基百科等），仅供参考。
 */
export const MODELS = {
  // ---------------- 复兴号 350 km/h ----------------
  'CR400AF': { name: '复兴号 CR400AF', speed: 350, cars: 8, seats: 576, maker: '中车青岛四方', family: 'CR400AF', note: '标准动车组，8 辆编组，4M4T。' },
  'CR400AF-A': { name: '复兴号 CR400AF-A', speed: 350, cars: 16, seats: 1193, maker: '中车青岛四方', family: 'CR400AF', note: '16 辆长编组，8M8T。' },
  'CR400AF-B': { name: '复兴号 CR400AF-B', speed: 350, cars: 17, seats: 1283, maker: '中车青岛四方', family: 'CR400AF', note: '17 辆超长编组，8M9T。' },
  'CR400AF-C': { name: '复兴号 CR400AF-C', speed: 350, cars: 8, seats: 576, maker: '中车青岛四方', family: 'CR400AF', note: '智能动车组（京雄城际等）。' },
  'CR400AF-G': { name: '复兴号 CR400AF-G', speed: 350, cars: 8, seats: 576, maker: '中车青岛四方', family: 'CR400AF', note: '高寒型，适应 -40℃ 环境。' },
  'CR400AF-Z': { name: '复兴号 CR400AF-Z', speed: 350, cars: 8, seats: 578, maker: '中车青岛四方', family: 'CR400AF', note: '智能动车组，8 辆编组。' },
  'CR400AF-AZ': { name: '复兴号 CR400AF-AZ', speed: 350, cars: 16, seats: 1195, maker: '中车青岛四方', family: 'CR400AF', note: '智能动车组，16 辆长编组。' },
  'CR400AF-BZ': { name: '复兴号 CR400AF-BZ', speed: 350, cars: 17, seats: 1285, maker: '中车青岛四方', family: 'CR400AF', note: '智能动车组，17 辆超长编组。' },
  'CR400AF-S': { name: '复兴号 CR400AF-S', speed: 350, cars: 8, seats: 619, maker: '中车青岛四方', family: 'CR400AF', note: '智能动车组技术提升型，8 辆编组。' },
  'CR400AF-BS': { name: '复兴号 CR400AF-BS', speed: 350, cars: 17, seats: 1347, maker: '中车青岛四方', family: 'CR400AF', note: '智能动车组技术提升型，17 辆编组。' },
  'CR400AF-AE': { name: '复兴号 CR400AF-AE', speed: 350, cars: 16, seats: 1178, maker: '中车青岛四方', family: 'CR400AF', note: '智能动车组，16 辆编组，含商务座等。' },
  'CR400AF-X': { name: '复兴号 CR400AF-X', speed: 350, cars: 8, seats: 619, maker: '中车青岛四方', family: 'CR400AF', note: '智能动车组智能 3.0 版本。' },
  'CR400BF': { name: '复兴号 CR400BF', speed: 350, cars: 8, seats: 576, maker: '中车长春客车/唐山', family: 'CR400BF', note: '标准动车组，8 辆编组，4M4T。' },
  'CR400BF-A': { name: '复兴号 CR400BF-A', speed: 350, cars: 16, seats: 1193, maker: '中车长春客车/唐山', family: 'CR400BF', note: '16 辆长编组，8M8T。' },
  'CR400BF-B': { name: '复兴号 CR400BF-B', speed: 350, cars: 17, seats: 1283, maker: '中车长春客车/唐山', family: 'CR400BF', note: '17 辆超长编组，8M9T。' },
  'CR400BF-C': { name: '复兴号 CR400BF-C', speed: 350, cars: 8, seats: 576, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组（京张高铁等）。' },
  'CR400BF-G': { name: '复兴号 CR400BF-G', speed: 350, cars: 8, seats: 576, maker: '中车长春客车/唐山', family: 'CR400BF', note: '高寒型，适应 -40℃ 环境。' },
  'CR400BF-Z': { name: '复兴号 CR400BF-Z', speed: 350, cars: 8, seats: 578, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组，8 辆编组。' },
  'CR400BF-AZ': { name: '复兴号 CR400BF-AZ', speed: 350, cars: 16, seats: 1195, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组，16 辆长编组。' },
  'CR400BF-BZ': { name: '复兴号 CR400BF-BZ', speed: 350, cars: 17, seats: 1285, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组，17 辆超长编组。' },
  'CR400BF-GZ': { name: '复兴号 CR400BF-GZ', speed: 350, cars: 8, seats: 578, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能高寒型，8 辆编组。' },
  'CR400BF-S': { name: '复兴号 CR400BF-S', speed: 350, cars: 8, seats: 619, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组技术提升型，8 辆编组。' },
  'CR400BF-GS': { name: '复兴号 CR400BF-GS', speed: 350, cars: 8, seats: 619, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组技术提升型，高寒型。' },
  'CR400BF-BS': { name: '复兴号 CR400BF-BS', speed: 350, cars: 17, seats: 1347, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组技术提升型，17 辆编组。' },
  'CR400BF-AS': { name: '复兴号 CR400BF-AS', speed: 350, cars: 16, seats: 1248, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组技术提升型，16 辆编组。' },
  'CR400BF-X': { name: '复兴号 CR400BF-X', speed: 350, cars: 8, seats: 619, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组智能 3.0 版本。' },
  'CR400BF-GX': { name: '复兴号 CR400BF-GX', speed: 350, cars: 8, seats: 619, maker: '中车长春客车/唐山', family: 'CR400BF', note: '智能动车组智能 3.0 版本，高寒型。' },
  // ---------------- 复兴号 250 km/h ----------------
  'CR300AF': { name: '复兴号 CR300AF', speed: 250, cars: 8, seats: 613, maker: '中车青岛四方', family: 'CR300AF', note: '250 km/h 级复兴号，8 辆编组。' },
  'CR300BF': { name: '复兴号 CR300BF', speed: 250, cars: 8, seats: 613, maker: '中车长春客车/唐山', family: 'CR300BF', note: '250 km/h 级复兴号，8 辆编组。' },
  // ---------------- 复兴号 160 km/h 动力集中 ----------------
  'CR200J': { name: '复兴号 CR200J', speed: 160, cars: 8, seats: 720, maker: '中车大连/株洲等', family: 'CR200J', note: '动力集中动车组（“绿巨人”），可 8/16 辆编组。' },
  'CR200J-C': { name: '复兴号 CR200J-C', speed: 160, cars: 16, seats: 1080, maker: '中车大连/株洲等', family: 'CR200J', note: '动力集中动车组长编组。' },
  'CR200J-D': { name: '复兴号 CR200J-D', speed: 160, cars: 8, seats: 720, maker: '中车大连/株洲等', family: 'CR200J', note: '动力集中动车组高寒型。' },
  'CR200J-B': { name: '复兴号 CR200J-B', speed: 160, cars: 8, seats: 720, maker: '中车大连/株洲等', family: 'CR200J', note: '动力集中动车组。' },
  'CR200J-SG': { name: '复兴号 CR200J-SG', speed: 160, cars: 8, seats: 720, maker: '中车大连/株洲等', family: 'CR200J', note: '动力集中动车组，高寒型。' },
  // ---------------- 和谐号 ----------------
  'CRH380A': { name: '和谐号 CRH380A', speed: 350, cars: 8, seats: 556, maker: '中车青岛四方', family: 'CRH380A', note: '8 辆编组，最高运营 350 km/h。' },
  'CRH380AL': { name: '和谐号 CRH380AL', speed: 350, cars: 16, seats: 1061, maker: '中车青岛四方', family: 'CRH380A', note: '16 辆长编组。' },
  'CRH380A统型': { name: '和谐号 CRH380A（统型）', speed: 350, cars: 8, seats: 556, maker: '中车青岛四方', family: 'CRH380A', note: '统型 8 辆编组。' },
  'CRH380B': { name: '和谐号 CRH380B', speed: 350, cars: 8, seats: 556, maker: '中车长春客车/唐山', family: 'CRH380B', note: '8 辆编组。' },
  'CRH380BL': { name: '和谐号 CRH380BL', speed: 350, cars: 16, seats: 1015, maker: '中车长春客车/唐山', family: 'CRH380B', note: '16 辆长编组。' },
  'CRH380BG': { name: '和谐号 CRH380BG', speed: 350, cars: 8, seats: 556, maker: '中车长春客车/唐山', family: 'CRH380B', note: '高寒型，8 辆编组。' },
  'CRH380B统型': { name: '和谐号 CRH380B（统型）', speed: 350, cars: 8, seats: 556, maker: '中车长春客车/唐山', family: 'CRH380B', note: '统型 8 辆编组。' },
  'CRH380C': { name: '和谐号 CRH380C', speed: 350, cars: 8, seats: 556, maker: '中车长春客车', family: 'CRH380C', note: '8 辆编组。' },
  'CRH380CL': { name: '和谐号 CRH380CL', speed: 350, cars: 16, seats: 1015, maker: '中车长春客车', family: 'CRH380C', note: '16 辆长编组。' },
  'CRH380D': { name: '和谐号 CRH380D', speed: 350, cars: 8, seats: 556, maker: '中车青岛四方庞巴迪', family: 'CRH380D', note: '8 辆编组。' },
  'CRH2A': { name: '和谐号 CRH2A', speed: 250, cars: 8, seats: 610, maker: '中车青岛四方', family: 'CRH2A', note: '8 辆编组。' },
  'CRH2A统型': { name: '和谐号 CRH2A（统型）', speed: 250, cars: 8, seats: 613, maker: '中车青岛四方', family: 'CRH2A', note: '统型 8 辆编组。' },
  'CRH2B': { name: '和谐号 CRH2B', speed: 250, cars: 16, seats: 1230, maker: '中车青岛四方', family: 'CRH2B', note: '16 辆长编组。' },
  'CRH2C': { name: '和谐号 CRH2C', speed: 350, cars: 8, seats: 610, maker: '中车青岛四方', family: 'CRH2C', note: '8 辆编组。' },
  'CRH2E': { name: '和谐号 CRH2E', speed: 250, cars: 16, seats: 880, maker: '中车青岛四方', family: 'CRH2E', note: '动卧，16 辆编组。' },
  'CRH1A': { name: '和谐号 CRH1A', speed: 250, cars: 8, seats: 670, maker: '中车青岛四方庞巴迪', family: 'CRH1A', note: '8 辆编组。' },
  'CRH1AA': { name: '和谐号 CRH1A-A', speed: 250, cars: 8, seats: 613, maker: '中车青岛四方庞巴迪', family: 'CRH1A', note: '8 辆编组。' },
  'CRH1B': { name: '和谐号 CRH1B', speed: 250, cars: 16, seats: 1299, maker: '中车青岛四方庞巴迪', family: 'CRH1B', note: '16 辆长编组。' },
  'CRH1E': { name: '和谐号 CRH1E', speed: 250, cars: 16, seats: 880, maker: '中车青岛四方庞巴迪', family: 'CRH1E', note: '动卧，16 辆编组。' },
  'CRH3A': { name: '和谐号 CRH3A', speed: 250, cars: 8, seats: 613, maker: '中车长春客车/唐山', family: 'CRH3A', note: '8 辆编组。' },
  'CRH3C': { name: '和谐号 CRH3C', speed: 350, cars: 8, seats: 556, maker: '中车唐山', family: 'CRH3C', note: '8 辆编组。' },
  'CRH5A': { name: '和谐号 CRH5A', speed: 250, cars: 8, seats: 586, maker: '中车长春客车', family: 'CRH5A', note: '8 辆编组。' },
  'CRH5G': { name: '和谐号 CRH5G', speed: 250, cars: 8, seats: 613, maker: '中车长春客车', family: 'CRH5G', note: '高寒型，8 辆编组。' },
  'CRH6A': { name: '和谐号 CRH6A', speed: 200, cars: 8, seats: 557, maker: '中车青岛四方', family: 'CRH6A', note: '城际动车组，8 辆编组。' },
  'CRH6F-A': { name: '和谐号 CRH6F-A', speed: 160, cars: 4, seats: 254, maker: '中车青岛四方', family: 'CRH6F', note: '城际动车组，4 辆编组。' },
  'NDJ3': { name: '长城号 NDJ3', speed: 160, cars: 7, seats: 588, maker: '中车青岛四方', family: 'NDJ3', note: '内燃动车组（S2 线等）。' },
};

/** 取车型资料；找不到时返回 null（前端只显示车型代号） */
export function modelInfo(model) {
  if (!model) return null;
  return MODELS[model] || null;
}
