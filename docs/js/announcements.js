// 浏览器语音合成的示范播报，文案为本站原创。
const stations = new Set(['北京南', '上海虹桥', '广州南', '深圳北', '武汉', '南京南', '杭州东', '北京', '上海']);
const trains = new Set(['G1', 'G2', 'G101', 'G102', 'G1312', 'G1331']);
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function audioKey(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}

function controls(items) {
  return `<details class="announcement" open>
    <summary>🔊 播报试听</summary>
    <div class="announcement-buttons">${items.map(([label, text]) =>
      `<button type="button" class="btn" data-announce="${escapeHtml(text)}" data-audio="${audioKey(text)}">▶ ${escapeHtml(label)}</button>`).join('')}
      <button type="button" class="btn" data-stop-announce>停止</button></div>
    <div class="p-sub" data-announce-status role="status">中文语音 · 示范文案</div>
  </details>`;
}

export function stationAnnouncements(name) {
  if (!stations.has(name)) return '';
  return controls([
    ['候车提醒', `各位旅客，欢迎来到${name}站。请留意候车大厅的检票信息，提前准备好乘车证件，有序排队检票。`],
    ['安全提示', `各位旅客，请照看好随身行李，带好同行儿童。通过站台时请注意脚下安全，站在安全线以内。感谢您的配合。`],
    ['检票提醒', `旅客您好，${name}站提醒您，请按照车站显示屏上的信息前往对应检票口。乘车途中如需帮助，请联系工作人员。`],
  ]);
}

export function trainAnnouncements(t, stationsModel) {
  const code = String(t.code);
  if (!trains.has(code)) return '';
  const spokenCode = code.split('').join(' ');
  return controls([
    ['列车介绍', `各位旅客，欢迎乘坐 ${spokenCode} 次列车。祝您旅途愉快。`],
    ['到站示范', '各位旅客，列车即将到站。请提前整理好行李物品，做好下车准备。下车时请注意列车与站台之间的空隙。'],
    ['温馨提示', '各位旅客，请妥善保管随身物品，保持车厢整洁。需要帮助时，请联系列车工作人员。感谢您的理解与配合。'],
  ]);
}

let player = null;
function stop() {
  if (player) { player.pause(); player = null; }
}

document.addEventListener('click', e => {
  const button = e.target.closest('[data-announce], [data-stop-announce]');
  if (!button) return;
  e.stopPropagation();
  const status = button.closest('.announcement')?.querySelector('[data-announce-status]');
  stop();
  if (button.hasAttribute('data-stop-announce')) {
    if (status) status.textContent = '已停止播放';
    return;
  }
  const audio = new Audio(new URL('../audio/' + button.dataset.audio + '.mp3', import.meta.url));
  player = audio;
  if (status) status.textContent = '正在播放…';
  audio.onended = () => { if (player === audio) { player = null; if (status) status.textContent = '播放完成'; } };
  audio.play().catch(() => {
    if (player !== audio) return;
    player = null;
    if (status) status.textContent = '音频播放失败，请检查浏览器声音权限或刷新页面';
  });
}, true);

export { stop as stopAnnouncements };
