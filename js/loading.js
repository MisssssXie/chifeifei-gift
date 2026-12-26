/** 等試算表回應時的小羊：一邊跳柵欄一邊說牠在忙什麼 */
import { sheepSvg } from './flock.js';

const SAY = {
  bootstrap: '羊正在找你們這一團',
  createRoom: '羊正在圍羊圈',
  submitWish: '羊正在嚼你的題目',
  loginParticipant: '羊正在認你是誰',
  adminAuth: '羊正在對密碼',
  adminUpdateMembers: '羊正在重新點名',
  adminUpdateSettings: '羊正在抄新設定',
  adminResetParticipant: '羊正在把題目吐出來',
  adminRunDraw: '羊正在洗牌',
  adminSetPhase: '羊群正在換場',
  adminGetSpoilers: '羊正在翻小抄',
  adminGetStageData: '羊正在搬輪盤',
  adminRevealWisher: '羊正在咬開封口',
  adminSaveAnswer: '羊正在記答案',
  adminResetReveals: '羊正在收拾舞台'
};
const WAIT = 200;    // 很快就好的不顯示，免得閃一下
const STAY = 600;    // 出現了至少留這麼久
const SLOW = 6000;   // 超過這麼久就換句話安撫

const jobs = [];     // 正在等的動作，畫面顯示最後一個
let el = null, showTimer = 0, hideTimer = 0, slowTimer = 0, shownAt = 0;

function build() {
  const legs = ['M54 92v22', 'M68 94v20', 'M84 94v20', 'M96 90v24'].map((d) => `<path class="leg" d="${d}"/>`).join('');
  const sheep = sheepSvg('咩')
    .replace('transform="matrix(-1 0 0 1 160 0)"', '')
    .replace('<path d="M54 92v22M68 94v20M84 94v20M96 90v24"/>', legs);
  el = document.createElement('div');
  el.className = 'baa hidden';
  el.innerHTML = `<div class="baa-card"><div class="baa-field" aria-hidden="true"><i class="baa-fence"></i><div class="baa-sheep">${sheep}</div></div><p role="status"></p></div>`;
  document.body.append(el);
}

const say = (text) => { el.querySelector('p').textContent = text; };

function show() {
  if (!el) build();
  if (el.classList.contains('hidden')) shownAt = performance.now();
  el.classList.remove('hidden', 'is-out');
  say(SAY[jobs.at(-1)] || '羊去跑腿了');
  clearTimeout(slowTimer);
  slowTimer = setTimeout(() => say('路有點遠，羊還在跑'), SLOW);
}

function hide() {
  if (jobs.length || !el || el.classList.contains('hidden')) return;
  clearTimeout(slowTimer);
  el.classList.add('is-out');
  hideTimer = setTimeout(() => { el.classList.add('hidden'); say(''); }, 220);
}

/** 開始等；回傳的函式在結束時呼叫一次 */
export function startLoading(action) {
  jobs.push(action);
  clearTimeout(hideTimer);
  clearTimeout(showTimer);
  const visible = el && !el.classList.contains('hidden');
  if (visible) show(); else showTimer = setTimeout(show, WAIT);
  return () => {
    jobs.splice(jobs.indexOf(action), 1);
    if (jobs.length) return;
    clearTimeout(showTimer);
    if (!el || el.classList.contains('hidden')) return;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, Math.max(80, STAY - (performance.now() - shownAt)));
  };
}
