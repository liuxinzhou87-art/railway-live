import { parseEmuNo, modelInfo } from './models.js';
let records = {}, credits = {}, generatedAt = '';
export async function loadTrainInfo() {
  const read = async (url) => { try { const r = await fetch(url); return r.ok ? await r.json() : {}; } catch { return {}; } };
  const [data, photos] = await Promise.all([read('data/emu.json'), read('images/models/credits.json')]);
  records = data.trains || {}; generatedAt = data.generatedAt || ''; credits = photos;
}
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function trainInfoHtml(t) {
  if (!['G','D','C','S'].includes(t.cls)) return '';
  const codes = String(t.codes || t.code).split('/').map(c => c.trim().toUpperCase());
  const raw = codes.map(c => records[c]).find(Boolean) || records[t.code];
  if (!raw) return '<div class="p-sub">担当车型：暂无资料</div>'.replace('担当车型','担当车型');
  const parsed = parseEmuNo(raw);
  const typed = String(raw).toUpperCase().replace(/统型|重联|型/g, '').trim();
  const model = parsed?.model || typed || raw;
  const family = parsed?.family || typed;
  const info = modelInfo(model) || modelInfo(family);
  const photo = credits[model] || credits[family];
  const date = /^\d{4}-\d{2}-\d{2}/.test(generatedAt) ? generatedAt.slice(0,10) : '';
  const photoHtml = photo && /^images\/models\/[A-Za-z0-9-]+\.jpg$/.test(photo.file || '') ?
    `<img src="${esc(photo.file)}" alt="${esc(family)} 系列代表照片" style="width:100%;max-height:160px;object-fit:cover;border-radius:6px;margin-top:8px" loading="lazy" onerror="this.hidden=true">
    <div class="p-sub">系列示意图 · ${esc(photo.author)} · ${esc(photo.license)} · <a href="${esc(/^https:\/\/commons\.wikimedia\.org\//.test(photo.source) ? photo.source : 'https://commons.wikimedia.org/') }" target="_blank" rel="noopener">图片来源</a></div>` : '';
  return `<div style="margin:10px 0"><div><b>担当车型 · ${esc(model)}</b></div>
    ${info ? `<div class="p-sub">${esc(info.name)} · 设计资料参考 ${esc(info.speed)} km/h</div>` : ''}
    <div class="p-sub">车底记录：${esc(raw)}</div>${photoHtml}
    <div class="p-sub">来源 api.rail.re ${esc(date)} 快照，实际担当可能调整</div></div>`;
}
