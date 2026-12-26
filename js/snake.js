/** 貪吃羊：改題目前的懲罰。撐過指定秒數才會呼叫 onWin */
import { audio } from './audio.js';
import { headSvg } from './flock.js';
import { pauseHero } from './lobby.js';

const N = 13;          // 一邊幾格
const RAMP = 20000;    // 幾毫秒後加到最快
const HUNGRY = 7000;   // 多久沒吃就餓昏，免得原地繞圈也能過關
const SLOW = 175, FAST = 115; // 每走一格的毫秒數，越撐越快，到頂就不再加速
const GRACE = 90;      // 快撞上時多給一點時間轉彎
const ZHUYIN = 'ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙㄚㄛㄜㄞㄟㄠㄡㄢㄣㄤ';
const KEYS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right'
};
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const LOSE = { wall: '撞到柵欄了', self: '咬到自己了', starve: '太久沒吃，餓昏了' };

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const head = new Image();
head.src = `data:image/svg+xml,${encodeURIComponent(headSvg().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" '))}`;

let g = null;        // 這一局
let mode = 'off';    // off → ready → play ⇄ pause → over / won
let goal = 20000;    // 這次要撐多久
let raf = 0, last = 0, fails = 0, done = null, wonTimer = 0, cardTimer = 0, back = null, skin = {};

export const peek = () => ({ mode, goal, ...g });

export function openSnake(seconds, onWin) {
  if (mode !== 'off') return;
  goal = seconds * 1000;
  done = onWin;
  fails = 0;
  back = document.activeElement;
  back?.blur?.(); // 收起手機鍵盤
  pauseHero(true);
  $('gameModal').classList.remove('hidden');
  deal();
  mode = 'ready';
  say(`想改題目？\n先撐過 ${goal / 1000} 秒`, '吃注音會變長。撞到柵欄、咬到自己、太久沒吃都算輸。每改一次多 10 秒。', '開始');
  fit();
}

function close() {
  cancelAnimationFrame(raf);
  clearTimeout(wonTimer);
  clearTimeout(cardTimer);
  mode = 'off';
  $('gameModal').classList.add('hidden');
  pauseHero(false);
}

function giveUp() {
  if (mode === 'off' || mode === 'won') return;
  close();
  back?.focus?.({ preventScroll: true });
}

function say(title, text, btn) {
  $('gameTitle').textContent = title;
  $('gameText').textContent = text;
  $('gameStartBtn').textContent = btn;
  $('gameStartBtn').classList.toggle('hidden', !btn);
  $('gameCard').classList.remove('hidden');
  if (btn) $('gameStartBtn').focus({ preventScroll: true });
}

function deal() {
  const y = N >> 1;
  g = {
    cells: [[4, y], [3, y], [2, y]], tail: [1, y], dir: 'right', queue: [], grow: 0,
    food: null, time: 0, acc: 0, fed: 0, ate: 0, grace: false, why: '', bump: 0, pop: 0
  };
  feed();
  hud();
}

/** 不放最外圈，也不放在嘴邊 */
function feed() {
  const [hx, hy] = g.cells[0], free = [];
  for (let x = 1; x < N - 1; x++) {
    for (let y = 1; y < N - 1; y++) {
      if (Math.abs(x - hx) + Math.abs(y - hy) > 2 && !g.cells.some((c) => c[0] === x && c[1] === y)) free.push([x, y]);
    }
  }
  const at = free[Math.floor(Math.random() * free.length)];
  if (!at) g.fed = -Infinity; // 整個羊圈都塞滿了，不用再餓
  g.food = at && { at, ch: ZHUYIN[Math.floor(Math.random() * ZHUYIN.length)] };
}

function play() {
  if (mode === 'pause') mode = 'play';
  else if (mode === 'ready' || mode === 'over') { deal(); mode = 'play'; } else return;
  $('gameCard').classList.add('hidden');
  $('gameBoard').focus({ preventScroll: true });
  last = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}

function turn(d) {
  if (mode !== 'play') return;
  const from = g.queue.at(-1) ?? g.dir;
  const [ax, ay] = DIRS[from], [bx, by] = DIRS[d];
  if (g.queue.length < 2 && ax * bx + ay * by === 0) g.queue.push(d);
}

const pace = () => SLOW + (FAST - SLOW) * Math.min(1, g.time / RAMP);

function tick(now) {
  const dt = Math.min(60, now - last); // 卡頓或切走的時間不算數
  last = now;
  g.pop = Math.max(0, g.pop - dt / 220);

  if (mode === 'play') {
    const before = Math.ceil((goal - g.time) / 1000);
    g.time += dt; g.fed += dt; g.acc += dt;
    while (mode === 'play' && g.acc >= pace()) { g.acc -= pace(); step(); }
    if (mode === 'play' && g.fed >= HUNGRY) lose('starve');
    if (mode === 'play' && g.time >= goal) win();
    const left = Math.ceil((goal - g.time) / 1000);
    if (mode === 'play' && left < before && left <= 3) audio.playTick(1);
    hud();
  } else if (mode === 'over') {
    g.bump = Math.max(0, g.bump - dt / 380);
  }

  draw();
  if (mode === 'play' || mode === 'won' || (mode === 'over' && g.bump > 0)) raf = requestAnimationFrame(tick);
}

function step() {
  const d = g.queue[0] ?? g.dir;
  const [dx, dy] = DIRS[d], [hx, hy] = g.cells[0];
  const x = hx + dx, y = hy + dy;
  const body = g.grow ? g.cells : g.cells.slice(0, -1); // 尾巴會讓開
  const why = x < 0 || y < 0 || x >= N || y >= N ? 'wall' : body.some((c) => c[0] === x && c[1] === y) ? 'self' : '';
  if (why) {
    if (!g.grace) { g.grace = true; g.acc = pace() - GRACE; g.stuck = true; g.queue.shift(); g.dir = d; return; }
    return lose(why);
  }
  g.queue.shift();
  g.dir = d; g.grace = false; g.stuck = false;
  g.cells.unshift([x, y]);
  if (g.grow) { g.grow--; g.tail = g.cells.at(-1); } else g.tail = g.cells.pop();
  if (g.food && g.food.at[0] === x && g.food.at[1] === y) {
    g.ate++; g.grow += 2; g.fed = 0; g.pop = 1;
    audio.playChomp(g.ate);
    feed();
  }
}

function lose(why) {
  mode = 'over';
  g.why = why;
  g.bump = calm.matches ? 0 : 1;
  g.stuck = true;
  fails++;
  if (why === 'starve') audio.playBurp(); else audio.playMiniGong();
  const sec = Math.floor(g.time / 1000);
  const card = () => mode === 'over' && say(LOSE[why], `撐了 ${sec} 秒，還差 ${goal / 1000 - sec} 秒。${fails >= 3 ? '真的過不了，可以請主辦人幫你清空重填。' : ''}`, '再來一次');
  clearTimeout(cardTimer);
  cardTimer = setTimeout(card, 550); // 先看清楚怎麼輸的
}

function win() {
  mode = 'won';
  g.time = goal;
  g.stuck = true;
  audio.playSuccessChime();
  say('撐過了，去改吧', '', '');
  wonTimer = setTimeout(() => { const go = done; close(); go(); }, 1100);
}

function hud() {
  $('gameTime').textContent = Math.ceil((goal - g.time) / 1000);
  const f = Math.max(0, 1 - g.fed / HUNGRY);
  $('gameFood').style.setProperty('--f', f);
  $('gameFood').classList.toggle('is-low', f < 0.35);
}

function fit() {
  const c = $('gameBoard'), r = Math.min(3, devicePixelRatio || 1);
  c.width = c.height = Math.round(c.clientWidth * r);
  const css = getComputedStyle(c);
  skin = { dot: css.getPropertyValue('--dot'), leg: css.getPropertyValue('--leg'), font: css.fontFamily };
  draw();
}

function draw() {
  const c = $('gameBoard'), x = c.getContext('2d'), S = c.width / N;
  const at = ([a, b]) => [(a + 0.5) * S, (b + 0.5) * S];
  const disc = (px, py, r) => { x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); };
  x.clearRect(0, 0, c.width, c.height);

  x.fillStyle = skin.dot;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) disc((i + 0.5) * S, (j + 0.5) * S, S * 0.055);

  if (g.food) {
    const [fx, fy] = at(g.food.at), s = S * 0.94;
    x.save();
    x.translate(fx, fy);
    x.rotate(calm.matches ? 0 : Math.sin(g.time / 190) * 0.12);
    x.fillStyle = '#ffc91f';
    x.beginPath(); x.roundRect(-s / 2, -s / 2, s, s, s * 0.26); x.fill();
    x.fillStyle = '#2a0a12';
    x.font = `800 ${s * 0.72}px ${skin.font}`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(g.food.ch, 0, s * 0.04);
    x.restore();
  }

  // 每一節從上一格滑到這一格；卡在牆邊時停住
  const t = g.stuck ? 1 : Math.min(1, g.acc / pace());
  const pos = g.cells.map((p, i) => {
    const q = g.cells[i + 1] ?? g.tail;
    return at([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]);
  });
  const [dx, dy] = DIRS[g.dir];
  if (g.bump) { const k = Math.sin(g.bump * 26) * g.bump * S * 0.22; pos[0] = [pos[0][0] + dx * k, pos[0][1] + dy * k]; }

  x.strokeStyle = skin.leg; x.lineWidth = S * 0.15; x.lineCap = 'round';
  pos.forEach(([px, py], i) => {
    if (i % 2 === 0) return;
    const k = Math.sin(g.time / 60 + i) * S * 0.09;
    x.beginPath();
    x.moveTo(px - S * 0.2, py + S * 0.2); x.lineTo(px - S * 0.2 + k, py + S * 0.6);
    x.moveTo(px + S * 0.2, py + S * 0.2); x.lineTo(px + S * 0.2 - k, py + S * 0.6);
    x.stroke();
  });

  const wool = pos.flatMap((p, i) => {
    const n = pos[i + 1];
    return n ? [p, [(p[0] + n[0]) / 2, (p[1] + n[1]) / 2]] : [p];
  });
  const fat = (i) => S * (0.47 + (i % 2 ? -0.03 : 0.04));
  x.fillStyle = '#ffd3e4'; wool.forEach(([px, py], i) => disc(px, py + S * 0.09, fat(i)));
  x.fillStyle = '#fff'; wool.forEach(([px, py], i) => disc(px, py - S * 0.02, fat(i) - S * 0.03));
  x.strokeStyle = '#ffb3d1'; x.lineWidth = S * 0.075;
  pos.slice(1).forEach(([px, py]) => { x.beginPath(); x.arc(px, py - S * 0.02, S * 0.17, 2.6, 7.2); x.stroke(); });

  if (head.complete) {
    const s = S * (1.55 + g.pop * 0.35);
    x.save();
    x.translate(pos[0][0] + dx * S * 0.12, pos[0][1] + dy * S * 0.12);
    x.rotate(dx * 0.14 + (g.why === 'starve' ? 0.6 : 0));
    x.drawImage(head, -s / 2, -s / 2, s, s);
    x.restore();
  }
}

export function initSnake() {
  $('gameStartBtn').addEventListener('click', () => { audio.playClick(); play(); });
  $('gameQuitBtn').addEventListener('click', giveUp);

  window.addEventListener('keydown', (e) => {
    if (mode === 'off') return;
    if (e.key === 'Escape') return giveUp();
    const d = KEYS[e.code];
    if (!d) return;
    e.preventDefault();
    turn(d);
  });

  // 整個盤面都能滑；手指不離開也能連續轉彎
  const board = $('gameWrap');
  let from = null;
  board.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY]; });
  board.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dx = e.clientX - from[0], dy = e.clientY - from[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 16) return;
    turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
    from = [e.clientX, e.clientY];
  });
  for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, () => { from = null; });

  $('gamePad').addEventListener('pointerdown', (e) => {
    const d = e.target.closest('[data-d]')?.dataset.d;
    if (d) { e.preventDefault(); turn(d); }
  });
  $('gamePad').addEventListener('click', (e) => { // 鍵盤或輔助工具觸發
    if (e.detail === 0 && e.target.closest('[data-d]')) turn(e.target.closest('[data-d]').dataset.d);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || mode !== 'play') return;
    mode = 'pause';
    say('先暫停', `還差 ${Math.ceil((goal - g.time) / 1000)} 秒。`, '繼續');
  });
  new ResizeObserver(() => { if (mode !== 'off') fit(); }).observe($('gameBoard'));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (mode !== 'off') fit(); });
}
