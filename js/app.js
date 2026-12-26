/**
 * 吃肥肥 丁未羊年交換禮物 — 前端主控中心
 * 完整涵蓋：
 *  - 開團大廳：主辦人開團、選定該團成員與排除配對、產生專屬分享網址（?room=xxxx）
 *  - 階段一：憑名選擇 + 4碼 PIN + 純注音防呆 + 兩字提示防呆 + 可修改
 *  - 階段二：3D 燙金紅包袋拆封儀式 + 完全匿名題籤檢視
 *  - 階段三：大螢幕紅金俄羅斯輪盤 + 心路歷程 + 破封揭曉許願者 + 現場輸入答案逐字對齊注音 + 手機端已揭曉錦錄牆
 *  - 主辦人控制台：密碼登入 + 專屬網址複製 + 階段一增減成員 + 防劇透保護 + 一鍵隨機配對 + 階段切換
 */

import { callApi, IS_DEMO_MODE } from './api.js';
import { startLoading } from './loading.js';
import { DEMO_SAMPLE_ROOM_ID } from './mockServer.js';
import {
  validateZhuyinPrompt,
  validateHintWord,
  tokenizeZhuyin,
  alignZhuyinWithAnswer
} from './zhuyin.js';
import { audio } from './audio.js';
import { ImperialRoulette, ConfettiBurst } from './roulette.js';
import { sheepSvg, headSvg } from './flock.js';
import { initSnake, openSnake } from './snake.js';
import { initLobby, setHero, pauseHero, cheer, fitBlanks, playIntro, markFades, startFades } from './lobby.js';

const $ = (id) => document.getElementById(id);

const SAMPLE_ROSTER = ['阿明', '小美', '柏宇', '怡君', '冠廷', '家豪', '雅婷', '宗翰'];

const state = {
  roomId: '',
  bootstrap: null,
  selectedName: '',
  verifiedPin: '',
  loggedInUser: null,
  lastSavedWish: null,
  pendingWishPayload: null,

  // Create Room Draft
  draftMembers: [],
  draftExclusions: [],
  createdRoomInfo: null, // { roomId, shareUrl, title, budget, deadline, partyDate, membersCount, adminPin }

  // Admin & Theater
  adminPin: '',
  adminData: null,
  spoilersVisible: false,
  stage3ReviewOpen: false,
  stageData: null,
  activeRound: null,
  wallPollTimer: null
};

let roulette = null;
let confetti = null;

/* ==========================================================================
   URL & Room Routing Helpers
   ========================================================================== */

function getRoomIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return String(params.get('room') || '').trim();
}

function buildRoomShareUrl(roomId) {
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomId);
  return url.toString();
}

function navigateToRoom(roomId) {
  const url = new URL(window.location.href);
  if (roomId) {
    url.searchParams.set('room', roomId);
  } else {
    url.searchParams.delete('room');
  }
  window.history.pushState({}, '', url.toString());
  window.scrollTo(0, 0);
  state.roomId = roomId || '';
  resetMember();
  state.adminPin = '';
  state.adminData = null;
  state.spoilersVisible = false;
  loadBootstrap(false);
}

/* ==========================================================================
   Initialization
   ========================================================================== */

async function init() {
  state.intro = playIntro();
  $('navHead').innerHTML = headSvg();
  $('roulettePointer').innerHTML = headSvg();
  $('wallEmptySheep').innerHTML = sheepSvg('等開獎', false);
  initLobby();
  confetti = new ConfettiBurst($('confettiCanvas'));
  roulette = new ImperialRoulette($('rouletteCanvas'), $('roulettePointer'));

  if (IS_DEMO_MODE) {
    $('demoBanner').classList.remove('hidden');
    document.body.style.setProperty('--bar', '48px');
  }

  state.roomId = getRoomIdFromUrl();
  bindEvents();
  window.addEventListener('popstate', () => {
    state.roomId = getRoomIdFromUrl();
    resetMember();
    state.adminPin = '';
    state.adminData = null;
    loadBootstrap(false);
  });
  document.addEventListener('visibilitychange', refreshRoom);

  await loadBootstrap(true);
}

async function loadBootstrap(isInitial = false) {
  // 第一次載入有開場動畫擋著；動畫播完還沒好，才換小羊出來
  let loaded = !isInitial, stop = null;
  if (isInitial) state.intro.then(() => { if (!loaded) stop = startLoading('bootstrap'); });
  try {
    const data = await callApi('bootstrap', { roomId: state.roomId }, { quiet: isInitial }).finally(() => { loaded = true; stop?.(); });
    const changed = !isInitial && Boolean(state.bootstrap?.hasRoom) !== Boolean(data.hasRoom);
    state.bootstrap = data;
    if (changed) await swapScene(() => applyBootstrap(data));
    else applyBootstrap(data);

    if (isInitial) {
      $('mainContent').classList.remove('hidden');
      fitBlanks();
      // 首屏先在開場底下準備好，打完字直接揭幕
      await state.intro;
      document.documentElement.classList.remove('is-booting');
      $('loadingView').classList.add('is-out');
      cheer();
      startFades();
      setTimeout(() => $('loadingView').remove(), 900);
    }
    setupWallPolling();
  } catch (err) {
    if (!isInitial) {
      showToast(err.message, true);
      return;
    }
    $('loadingView').innerHTML = `
      <div class="ask">
        <h2>連不上</h2>
        <p>${escapeHtml(err.message)}</p>
        <button type="button" class="btn btn-ink" onclick="location.reload()">再試一次</button>
      </div>
    `;
  }
}

/** 支援 View Transitions 的瀏覽器用圓形展開換場，其他直接切換 */
function swapScene(update) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update();
    return Promise.resolve();
  }
  return document.startViewTransition(update).updateCallbackDone;
}

/**
 * 玩法說明。大廳：猜題＋三步驟大圖放最前面。
 * 團內：三步驟縮小移到首屏下方兼當進度條；猜題只在出題階段出現，教大家怎麼寫題目。
 */
function placeHowTo(phase) {
  const how = $('howTo');
  const [parent, before] = phase ? [$('roomStage'), $('identityCard')] : [$('lobbyStage'), $('createRoomCard')];
  if (how.parentNode !== parent) parent.insertBefore(how, before);
  how.classList.toggle('hidden', phase > 1);
  $('guessIntro').textContent = phase
    ? '這題是範例。每個字只給第一個注音，再加兩個字的提示，抽到你的人就只看得到這些。'
    : '每個字只給第一個注音，再加兩個字的提示。朋友收到的線索就這麼多。';
  const acts = $('acts');
  const home = phase ? $('roomStage') : how;
  if (acts.parentNode !== home) phase ? home.prepend(acts) : home.append(acts);
  acts.classList.toggle('acts-s', Boolean(phase));
  acts.querySelectorAll('.act').forEach((el, i) => {
    const now = i + 1 === phase;
    el.classList.toggle('is-now', now);
    el.classList.toggle('is-past', i + 1 < phase);
    now ? el.setAttribute('aria-current', 'step') : el.removeAttribute('aria-current');
  });
}

/** 清掉目前選的人與登入狀態（換團、換階段、登出時共用） */
function resetMember() {
  state.lastSavedWish = null;
  state.selectedName = '';
  state.verifiedPin = '';
  state.loggedInUser = null;
  state.stage3ReviewOpen = false;
  $('selectedMemberPanel').classList.add('hidden');
}

/** 切回這個分頁時抓最新進度，免得主辦人換了階段，朋友還停在舊畫面 */
async function refreshRoom() {
  const busy = ['theaterOverlay', 'adminModal', 'identityConfirmModal', 'gameModal'].some((id) => !$(id).classList.contains('hidden'));
  if (document.hidden || busy || !state.bootstrap?.hasRoom) return;
  const roomId = state.roomId;
  try {
    const fresh = await callApi('bootstrap', { roomId }, { quiet: true });
    if (!fresh.hasRoom || roomId !== state.roomId) return;
    const before = Number(state.bootstrap.config.phase);
    const now = Number(fresh.config.phase);
    state.bootstrap = fresh;
    if (before === now) {
      renderTopAndHero();
      renderNameGrid();
      if (now === 3) renderRevealedWall();
      return;
    }
    resetMember();
    applyBootstrap(fresh);
    setupWallPolling();
    showToast(`現在是${{ 1: '出題', 2: '盲買', 3: '開獎' }[now]}階段。`);
  } catch (_) {}
}

function applyBootstrap(data) {
  drawScene(data);
  markFades();
}

function drawScene(data) {
  renderTopAndHero();
  if (data.hasRoom) {
    $('lobbyStage').classList.add('hidden');
    $('roomStage').classList.remove('hidden');
    $('openAdminBtn').classList.remove('hidden');
    $('navNewRoomBtn').classList.toggle('hidden', !state.adminPin);
    renderPhaseViews();
  } else {
    $('roomStage').classList.add('hidden');
    $('eventMetaStrip').classList.add('hidden');
    $('openAdminBtn').classList.add('hidden');
    $('navNewRoomBtn').classList.add('hidden');
    $('lobbyStage').classList.remove('hidden');
    placeHowTo(0);
    $('createRoomCard').classList.remove('hidden');
    $('roomCreatedCard').classList.add('hidden');
    renderCreateRoomDraft();
  }
}

function setupWallPolling() {
  clearInterval(state.wallPollTimer);
  if (state.bootstrap?.hasRoom && Number(state.bootstrap?.config?.phase) === 3) {
    state.wallPollTimer = setInterval(async () => {
      if ($('theaterOverlay').classList.contains('hidden')) {
        try {
          const fresh = await callApi('bootstrap', { roomId: state.roomId }, { quiet: true });
          if (fresh.hasRoom) {
            state.bootstrap = fresh;
            renderRevealedWall();
            renderTopAndHero();
          }
        } catch (_) {}
      }
    }, 15000);
  }
}

/* ==========================================================================
   Host Lobby: 開團、選定成員與排除配對、產生專屬網址
   ========================================================================== */

function addDraftMembersFromText(raw) {
  const names = String(raw || '')
    .split(/[、,，\n\r\t;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let added = 0;
  names.forEach((name) => {
    if (!state.draftMembers.includes(name)) {
      state.draftMembers.push(name);
      added++;
    }
  });
  return added;
}

function renderCreateRoomDraft() {
  const pool = $('createMembersPool');
  const countEl = $('createMemberCount');
  const count = state.draftMembers.length;

  countEl.textContent = `${count} 隻`;
  countEl.classList.toggle('is-exact', count >= 2);

  if (count === 0) {
    pool.innerHTML =
      '<p class="pen-empty">還沒有羊。至少要 2 隻才能開團。</p>';
  } else {
    pool.innerHTML = state.draftMembers
      .map(
        (name) => `
        <span class="ewe">
          ${sheepSvg(name)}
          <span>${escapeHtml(name)}</span>
          <button type="button" class="ewe-x" data-remove-member="${escapeHtml(name)}" aria-label="移除 ${escapeHtml(name)}">✕</button>
        </span>
      `
      )
      .join('');
    pool.querySelectorAll('[data-remove-member]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.removeMember;
        state.draftMembers = state.draftMembers.filter((m) => m !== target);
        state.draftExclusions = state.draftExclusions.filter(
          (ex) => ex.a !== target && ex.b !== target
        );
        renderCreateRoomDraft();
      });
    });
  }

  // 更新排除配對下拉選單
  const optsHtml =
    '<option value="">選擇成員</option>' +
    state.draftMembers
      .map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`)
      .join('');
  $('exclSelectA').innerHTML = optsHtml;
  $('exclSelectB').innerHTML = optsHtml;

  const exclPool = $('createExclPool');
  if (state.draftExclusions.length === 0) {
    exclPool.innerHTML = '';
  } else {
    exclPool.innerHTML = state.draftExclusions
      .map(
        (ex, idx) => `
        <span class="excl-pill">
          <span>${escapeHtml(ex.a)} 和 ${escapeHtml(ex.b)}</span>
          <button type="button" data-remove-excl="${idx}" aria-label="移除排除">✕</button>
        </span>
      `
      )
      .join('');
    exclPool.querySelectorAll('[data-remove-excl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.draftExclusions.splice(Number(btn.dataset.removeExcl), 1);
        renderCreateRoomDraft();
      });
    });
  }
}

async function handleCreateRoomSubmit(e) {
  e.preventDefault();
  clearInlineError('createRoomError');

  // 若輸入框還有尚未按 Enter 的名字，順手加入
  const pendingInput = $('memberAddInput').value.trim();
  if (pendingInput) {
    addDraftMembersFromText(pendingInput);
    $('memberAddInput').value = '';
    renderCreateRoomDraft();
  }

  const eventTitle = $('newEventTitle').value.trim() || '吃肥肥 一年一度交換禮物';
  const adminPin = $('newAdminPin').value.trim();
  const budget = $('newBudget').value.trim() || 'NT$ 500 — 800';
  const deadline = $('newDeadline').value.trim();
  const partyDate = $('newPartyDate').value.trim();

  if (!/^\d{4,8}$/.test(adminPin)) {
    showInlineError('createRoomError', '主辦密碼要 4 到 8 位數字，例如 0405。');
    return;
  }
  if (state.draftMembers.length < 2) {
    showInlineError('createRoomError', '羊圈裡至少要有 2 位朋友才能開團。');
    return;
  }

  const btn = $('createRoomSubmitBtn');
  btn.disabled = true;
  try {
    const res = await callApi('createRoom', {
      eventTitle,
      adminPin,
      budget,
      deadline,
      partyDate,
      members: state.draftMembers,
      exclusions: state.draftExclusions
    });

    const shareUrl = buildRoomShareUrl(res.roomId);
    state.createdRoomInfo = {
      roomId: res.roomId,
      shareUrl,
      title: eventTitle,
      budget,
      deadline,
      partyDate,
      membersCount: state.draftMembers.length,
      adminPin
    };

    audio.playSealBreak();
    showToast('開團成功，把網址丟進群組吧！');

    $('createRoomCard').classList.add('hidden');
    $('howTo').classList.add('hidden');
    $('heroCta').textContent = '拿網址';
    $('roomCreatedCard').classList.remove('hidden');
    $('createdRoomTitle').textContent = eventTitle;
    $('createdRoomSummary').textContent = `${state.draftMembers.length} 位成員，團號 ${res.roomId}。把網址丟進群組，大家點開選自己的名字就能出題。你自己也要進去出一題。`;
    $('createdShareUrlInput').value = shareUrl;
    $('roomCreatedCard').scrollIntoView({ block: 'start' });
    cheer();
  } catch (err) {
    showInlineError('createRoomError', err.message);
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

function buildLineInviteMessage(info) {
  return [
    `🧧【${info.title}】丁未羊年開團囉！`,
    `💰 禮物預算：${info.budget}`,
    info.deadline ? `⏰ 出題截止：${info.deadline}` : '',
    info.partyDate ? `🎉 交換日期：${info.partyDate}` : '',
    ``,
    `📌 玩法：點下方網址選自己的名字，設定 4 碼 PIN，填入「純注音題目」＋「剛好兩字提示詞」！抽籤後完全匿名盲買，現場轉俄羅斯輪盤上台解說心路歷程再揭曉領獎 🎰`,
    `👉 ${info.shareUrl}`
  ]
    .filter((line) => line !== '')
    .join('\n');
}

async function copyTextToClipboard(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMsg);
  }
}

/* ==========================================================================
   Render: Hero, Meta & Phase Switching (單團內)
   ========================================================================== */

/** 團名只在空格處優先換行，避免「一年／一度」被拆開 */
function setHeroTitle(title) {
  $('heroEventTitle').innerHTML = String(title)
    .split(/\s+/)
    .map((part) => `<span>${escapeHtml(part)}</span>`)
    .join(' ');
}

function renderTopAndHero() {
  if (!state.bootstrap?.hasRoom) {
    $('navYearLabel').textContent = '2027 丁未羊年';
    setHeroTitle('吃肥肥 一年一度交換禮物');
    $('heroEventSubtitle').textContent = state.bootstrap?.roomNotFound
      ? '找不到這一團。請跟主辦人確認網址有沒有複製完整，或自己揪一團。'
      : '用注音出題，憑兩個字盲買，現場轉輪盤開獎。';
    $('heroCta').textContent = '揪一團';
    $('feedCount').textContent = '0';
    $('feedUnit').textContent = '個';
    $('feedNote').textContent = '點一個注音餵羊';
    setHero('lobby', 0.12);
    return;
  }

  const { config, stats } = state.bootstrap;
  $('navYearLabel').textContent = config.year_label || '2027 丁未羊年';
  setHeroTitle(config.event_title || '吃肥肥 一年一度交換禮物');
  $('metaBudget').textContent = config.budget || 'NT$ 500 — 800';
  $('metaDeadline').textContent = config.deadline || '待公布';
  $('metaPartyDate').textContent = config.party_date || '待公布';
  $('metaProgress').textContent = `${stats.submittedCount} / ${stats.total} 已出題`;
  // 預設規則跟上面的三步驟重複，主辦人在試算表改過才顯示
  const rules = config.rules_summary || '';
  $('rulesSummaryText').textContent = rules;
  $('rulesCard').classList.toggle('hidden', !rules || rules.startsWith('每人填入「純注音題目」'));

  const currentPhase = Number(config.phase) || 1;
  const missing = stats.total - stats.submittedCount;
  const allOut = stats.total > 0 && stats.revealedCount >= stats.total;
  // 各階段只留用得到的資訊：截止日與出題進度過了出題就收起來，開獎當天整條收起
  $('metaDeadline').parentNode.classList.toggle('hidden', currentPhase !== 1);
  $('metaProgress').parentNode.classList.toggle('hidden', currentPhase !== 1);
  $('eventMetaStrip').classList.toggle('hidden', currentPhase === 3);
  $('heroEventSubtitle').textContent = {
    1: missing > 0 ? `每多一個人出題，羊就胖一圈。還差\u00a0${missing}\u00a0位。` : '全員出題完成，等主辦人抽籤。',
    2: '抽完籤了。拆開紅包，看著謎題去買禮物。',
    3: allOut ? '全部開完了，誰買給誰、答案是什麼都在下面。' : '開獎中。看大螢幕，答案會同步到這裡。'
  }[currentPhase];
  if (currentPhase < 3) $('heroEventSubtitle').insertAdjacentHTML('beforeend', ' <button type="button" class="how-link">怎麼玩？</button>');
  $('heroCta').textContent = { 1: missing > 0 && !state.lastSavedWish ? '我要出題' : '改我的題目', 2: state.loggedInUser?.assignment?.openedEnvelope ? '看我的謎題' : '拆我的紅包', 3: allOut ? '看結果' : '看開獎' }[currentPhase];
  const n = currentPhase === 3 ? stats.revealedCount : stats.submittedCount;
  $('feedCount').textContent = n;
  $('feedUnit').textContent = `/ ${stats.total}`;
  $('feedNote').textContent = currentPhase === 3 ? '份禮物已開獎' : '個人餵過羊了';
  const key = `p${currentPhase}`;
  const full = 0.08 + 0.82 * (stats.total ? stats.submittedCount / stats.total : 0);
  if (document.body.dataset.scene !== key || state.heroFull !== full) setHero(key, full);
  state.heroFull = full;
}

function renderPhaseViews() {
  const phase = Number(state.bootstrap.config.phase) || 1;
  placeHowTo(phase);
  const showingEnvelope = Boolean(state.loggedInUser && phase >= 2 && state.loggedInUser.assignment);

  // 階段三預設將「現場已揭曉錦錄牆」置頂，登入複習紅包收合起來，讓階段二與階段三畫面截然不同
  const showIdentityCard =
    !showingEnvelope && (phase !== 3 || state.stage3ReviewOpen);

  $('identityCard').classList.toggle('hidden', !showIdentityCard);
  $('envelopeStageCard').classList.toggle('hidden', !showingEnvelope);
  $('revealedWallSection').classList.toggle('hidden', phase !== 3);

  const reviewBtn = $('toggleStage3ReviewBtn');
  if (reviewBtn) {
    reviewBtn.textContent = state.stage3ReviewOpen || showingEnvelope
      ? '收起謎題'
      : '我抽到哪一題？';
    // 全部開完後答案都在牆上，不必再找題目
    const { revealedCount, total } = state.bootstrap.stats;
    reviewBtn.classList.toggle('hidden', revealedCount >= total && !state.stage3ReviewOpen && !showingEnvelope);
  }

  const copy = {
    1: ['哪一隻是你？', '點自己的名字出題。毛蓬蓬的已經吃飽了，光溜溜的還沒。'],
    2: ['哪一隻是你？', '點自己的名字，輸入 PIN 拆紅包。'],
    3: ['我抽到哪一題？', '點自己的名字，輸入 PIN 再看一次你抽到的謎題。']
  }[phase];
  $('identityTitle').textContent = copy[0];
  $('namePickerLegend').textContent = copy[1];

  renderNameGrid();
  if (phase === 3) {
    renderRevealedWall();
  }
}

function renderNameGrid() {
  const grid = $('nameGrid');
  const phase = Number(state.bootstrap.config.phase) || 1;
  const list = state.bootstrap.participants || [];
  grid.innerHTML = '';

  list.forEach((p) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'name-tile';
    if (p.submitted) btn.classList.add('is-submitted');
    if (state.selectedName === p.name) btn.classList.add('is-selected');
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(state.selectedName === p.name));

    const statusLabel =
      phase === 1
        ? p.submitted
          ? '吃飽了'
          : '還沒吃'
        : p.hasPin
          ? '有紅包'
          : '沒出題';

    btn.innerHTML = `
      ${sheepSvg(p.name, p.submitted)}
      <b>${escapeHtml(p.name)}</b>
      <span class="name-tile-status">${statusLabel}</span>
    `;
    btn.addEventListener('click', () => handleSelectName(p));
    grid.appendChild(btn);
  });
}

/* ==========================================================================
   Stage 1: Name Selection, PIN Verification & Strict Zhuyin / 2-Char Form
   ========================================================================== */

function handleSelectName(participant) {
  audio.playClick();
  state.selectedName = participant.name;
  state.verifiedPin = '';
  renderNameGrid();

  const phase = Number(state.bootstrap.config.phase) || 1;
  const panel = $('selectedMemberPanel');
  panel.classList.remove('hidden');
  $('selectedNameDisplay').textContent = participant.name;
  $('selectedSheep').innerHTML = sheepSvg(participant.name, participant.submitted);

  $('pinVerifyBox').classList.add('hidden');
  $('wishForm').classList.add('hidden');
  $('wishSuccessCard').classList.add('hidden');
  clearInlineError('loginPinError');
  clearInlineError('wishFormGlobalError');
  $('loginPinInput').value = '';

  if (phase === 1 && !participant.hasPin) {
    $('selectedStatusBadge').textContent = '還沒吃，快餵牠';
    openWishForm(true, '', '');
  } else {
    $('selectedStatusBadge').textContent =
      phase === 1 ? '已經出過題了' : '你的紅包在等你';
    $('loginPinLabel').textContent =
      phase === 1 ? '改題目要先輸入 PIN，再玩贏貪吃羊' : '輸入 PIN，拿你的紅包';
    $('loginPinBtnText').textContent = phase === 1 ? '改題目' : '拿紅包';
    $('pinVerifyBox').classList.remove('hidden');
    setTimeout(() => $('loginPinInput').focus({ preventScroll: true }), 60);
  }
  panel.scrollIntoView({ behavior: 'smooth', block: window.innerWidth < 860 ? 'start' : 'nearest' });
}

/** 第一次改要撐 20 秒，之後每改過一次多 10 秒 */
const gameSeconds = (edits) => 20 + 10 * (Number(edits) || 0);

/** 改題目的懲罰：每次都要先玩贏貪吃羊，才開表單 */
function editAfterGame(wish) {
  openSnake(gameSeconds(wish.editCount), () => {
    openWishForm(false, wish.zhuyinPrompt, wish.hintWord);
    showToast('可以改題目了。');
    $('wishForm').scrollIntoView({ block: 'nearest' });
    $('zhuyinInput').focus({ preventScroll: true });
  });
}

function openWishForm(isFirstTime, initialZhuyin = '', initialHint = '') {
  $('wishForm').classList.remove('hidden');
  $('wishSuccessCard').classList.add('hidden');
  $('pinVerifyBox').classList.add('hidden');

  $('firstTimePinGroup').classList.toggle('hidden', !isFirstTime);
  $('setPinInput').value = '';
  $('zhuyinInput').value = initialZhuyin;
  $('hintInput').value = initialHint;
  $('submitWishBtnText').textContent = isFirstTime ? '餵給羊' : '更新題目';

  clearInlineError('setPinError');
  clearInlineError('zhuyinError');
  clearInlineError('hintError');
  clearInlineError('wishFormGlobalError');
  updateZhuyinLivePreview();
  updateHintLivePreview();
}

function updateZhuyinLivePreview() {
  const input = $('zhuyinInput');
  const raw = input.value;
  const preview = $('zhuyinPreviewRow');

  if (!raw.trim()) {
    input.classList.remove('is-invalid', 'is-valid');
    clearInlineError('zhuyinError');
    preview.classList.remove('hidden');
    preview.innerHTML =
      '<i class="tile tile-ghost">ㄏ</i><i class="tile tile-ghost">ㄌ</i><i class="tile tile-ghost">ㄅ</i><i class="tile tile-ghost">ㄊ</i>';
    return;
  }

  const check = validateZhuyinPrompt(raw);
  if (!check.valid) {
    input.classList.add('is-invalid');
    input.classList.remove('is-valid');
    showInlineError('zhuyinError', check.error);
    preview.classList.add('hidden');
    preview.innerHTML = '';
    return;
  }

  input.classList.remove('is-invalid');
  input.classList.add('is-valid');
  clearInlineError('zhuyinError');
  preview.classList.remove('hidden');

  const tokens = tokenizeZhuyin(check.value);
  preview.innerHTML = tokens
    .map((t) => `<i class="tile">${escapeHtml(t)}</i>`)
    .join('');
}

function updateHintLivePreview() {
  const input = $('hintInput');
  const raw = input.value;
  const check = validateHintWord(raw);
  const counter = $('hintCounter');
  const box1 = $('twinBox1');
  const box2 = $('twinBox2');

  counter.textContent = `${check.count} / 2`;
  counter.classList.toggle('is-exact', check.count === 2);
  counter.classList.toggle('is-over', check.count > 2);

  box1.textContent = check.chars[0] || '？';
  box2.textContent = check.chars[1] || '？';
  box1.classList.toggle('is-filled', Boolean(check.chars[0]));
  box2.classList.toggle('is-filled', Boolean(check.chars[1]));
  box1.classList.toggle('is-verified', check.count === 2);
  box2.classList.toggle('is-verified', check.count === 2);

  if (check.count === 0) {
    input.classList.remove('is-invalid', 'is-valid');
    clearInlineError('hintError');
  } else if (check.valid) {
    input.classList.remove('is-invalid');
    input.classList.add('is-valid');
    clearInlineError('hintError');
  } else {
    input.classList.add('is-invalid');
    input.classList.remove('is-valid');
    showInlineError('hintError', check.error);
  }
}

async function handleSubmitWish(e) {
  e.preventDefault();
  clearInlineError('setPinError');
  clearInlineError('zhuyinError');
  clearInlineError('hintError');
  clearInlineError('wishFormGlobalError');

  const isFirstTime = !$('firstTimePinGroup').classList.contains('hidden');
  const pin = isFirstTime ? $('setPinInput').value.trim() : state.verifiedPin;

  let hasError = false;
  if (!/^\d{4}$/.test(pin)) {
    showInlineError('setPinError', 'PIN 要剛好 4 位數字，例如 0405。');
    $('setPinInput').classList.add('is-invalid');
    hasError = true;
  } else {
    $('setPinInput').classList.remove('is-invalid');
  }

  const zCheck = validateZhuyinPrompt($('zhuyinInput').value);
  if (!zCheck.valid) {
    showInlineError('zhuyinError', zCheck.error);
    $('zhuyinInput').classList.add('is-invalid');
    hasError = true;
  }

  const hCheck = validateHintWord($('hintInput').value);
  if (!hCheck.valid) {
    showInlineError('hintError', hCheck.error);
    $('hintInput').classList.add('is-invalid');
    hasError = true;
  }

  if (hasError) {
    showToast('還有地方要修正，看一下紅字。', true);
    document.querySelector('#wishForm .err:not(.hidden)')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const payload = {
    roomId: state.roomId,
    name: state.selectedName,
    pin,
    zhuyinPrompt: zCheck.value,
    hintWord: hCheck.value
  };

  // 首次出題落印前，跳出防手滑「確認是本人」彈窗，避免誤選別人名字設 PIN
  if (isFirstTime) {
    state.pendingWishPayload = payload;
    $('confirmTargetName').textContent = state.selectedName;
    $('confirmIdentitySubmitText').textContent = `我是${state.selectedName}`;
    $('confirmSheep').innerHTML = sheepSvg(state.selectedName);
    $('identityConfirmModal').classList.remove('hidden');
    $('confirmIdentitySubmitBtn').focus();
    return;
  }

  await executeWishSubmit(payload);
}

async function executeWishSubmit(payload) {
  const btn = $('submitWishBtn');
  const confirmBtn = $('confirmIdentitySubmitBtn');
  btn.disabled = true;
  if (confirmBtn) confirmBtn.disabled = true;
  try {
    const res = await callApi('submitWish', payload);
    state.verifiedPin = payload.pin;
    state.bootstrap = res.bootstrap;
    state.lastSavedWish = { zhuyinPrompt: res.zhuyinPrompt, hintWord: res.hintWord, editCount: res.editCount };
    $('nextEditSec').textContent = gameSeconds(res.editCount);
    renderTopAndHero();
    renderNameGrid();

    $('identityConfirmModal').classList.add('hidden');
    state.pendingWishPayload = null;

    audio.playSuccessChime();
    showToast(`${payload.name} 的題目吃下去了！`);

    $('wishForm').classList.add('hidden');
    $('wishSuccessCard').classList.remove('hidden');
    $('selectedSheep').innerHTML = sheepSvg(payload.name, true);
    $('selectedStatusBadge').textContent = '吃飽了';
    $('savedZhuyinTiles').innerHTML = tokenizeZhuyin(res.zhuyinPrompt)
      .map((t) => `<i class="tile">${escapeHtml(t)}</i>`)
      .join('');
    $('savedHintStamp').textContent = res.hintWord;
  } catch (err) {
    $('identityConfirmModal').classList.add('hidden');
    showInlineError('wishFormGlobalError', err.message);
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    if (confirmBtn) confirmBtn.disabled = false;
  }
}

async function handleLoginPin() {
  clearInlineError('loginPinError');
  const pin = $('loginPinInput').value.trim();
  if (!/^\d{4}$/.test(pin)) {
    showInlineError('loginPinError', '請輸入 4 位數字 PIN 碼。');
    return;
  }

  const btn = $('loginPinBtn');
  btn.disabled = true;
  try {
    const res = await callApi('loginParticipant', {
      roomId: state.roomId,
      name: state.selectedName,
      pin
    });
    state.verifiedPin = pin;
    state.loggedInUser = res;

    if (res.phase === 1) {
      editAfterGame(res.myWish);
    } else if (res.assignment) {
      if (Number(state.bootstrap.config.phase) !== Number(res.phase)) {
        state.bootstrap = await callApi('bootstrap', { roomId: state.roomId });
      }
      renderTopAndHero();
      renderEnvelopeStage();
      renderPhaseViews();
      $('envelopeStageCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      showInlineError('loginPinError', '主辦人還沒抽籤，等一下再來。');
    }
  } catch (err) {
    showInlineError('loginPinError', err.message);
  } finally {
    btn.disabled = false;
  }
}

/* ==========================================================================
   Stage 2: 3D 燙金紅包拆封儀式
   ========================================================================== */

function renderEnvelopeStage() {
  const user = state.loggedInUser;
  if (!user || !user.assignment) return;

  const { assignment, myWish } = user;
  const tokens = tokenizeZhuyin(assignment.zhuyinPrompt);
  const hintChars = Array.from(assignment.hintWord || '');

  $('envelopeGiverName').textContent = user.name;
  $('letterDrawCode').textContent = assignment.drawCode || 'NO.01';
  $('scrollDrawCode').textContent = assignment.drawCode || 'NO.01';

  $('letterZhuyinTiles').innerHTML = tokens
    .map((t) => `<i class="tile">${escapeHtml(t)}</i>`)
    .join('');
  $('letterHintChars').innerHTML = hintChars
    .map((c) => `<i class="is-filled">${escapeHtml(c)}</i>`)
    .join('');

  $('scrollZhuyinDisplay').innerHTML = tokens
    .map((t) => `<i class="tile">${escapeHtml(t)}</i>`)
    .join('');
  $('scrollZhuyinDisplay').style.setProperty('--n', Math.max(3, tokens.length));
  $('scrollHintDisplay').innerHTML = hintChars
    .map((c) => `<i class="is-filled">${escapeHtml(c)}</i>`)
    .join('');

  $('myOwnZhuyinText').textContent = myWish?.zhuyinPrompt || '—';
  $('myOwnHintText').textContent = myWish?.hintWord || '—';

  const envelopeEl = $('redEnvelope');
  const sceneEl = $('redEnvelopeScene');
  const openedPanel = $('openedRiddlePanel');

  if (assignment.openedEnvelope) {
    sceneEl.classList.add('hidden');
    openedPanel.classList.remove('hidden');
  } else {
    envelopeEl.classList.remove('is-opened');
    sceneEl.classList.remove('hidden');
    openedPanel.classList.add('hidden');
    $('envelopeTapHint').textContent = '點紅包拆開';
  }
}

async function handleOpenRedEnvelope() {
  const envelopeEl = $('redEnvelope');
  if (envelopeEl.classList.contains('is-opened')) return;

  envelopeEl.classList.add('is-opened');
  audio.playSealBreak();
  $('envelopeTapHint').textContent = '拆開了……';

  callApi('markEnvelopeOpened', {
    roomId: state.roomId,
    name: state.loggedInUser.name,
    pin: state.verifiedPin
  }, { quiet: true }).catch(() => {});

  if (state.loggedInUser?.assignment) {
    state.loggedInUser.assignment.openedEnvelope = true;
  }

  setTimeout(() => {
    $('redEnvelopeScene').classList.add('hidden');
    $('openedRiddlePanel').classList.remove('hidden');
    renderTopAndHero();
  }, 1250);
}

/* ==========================================================================
   Stage 3 Mobile: Revealed Wall (手機端已揭曉紀錄牆)
   ========================================================================== */

function renderRevealedWall() {
  const list = state.bootstrap?.revealedList || [];
  const total = state.bootstrap?.stats?.total || 0;

  $('wallRevealCounter').textContent = `${list.length} / ${total}`;
  $('revealedWallEmpty').classList.toggle('hidden', list.length > 0);

  const grid = $('revealedWallGrid');
  grid.innerHTML = '';

  const sorted = [...list].sort((a, b) => (b.revealOrder || 0) - (a.revealOrder || 0));

  sorted.forEach((item) => {
    const pairs = alignZhuyinWithAnswer(item.zhuyinPrompt, item.realAnswer);
    const tilesHtml = pairs
      .map(
        (pair) =>
          `<span class="duo ${pair.char ? 'is-solved' : ''}"><i>${escapeHtml(pair.zhuyin || '·')}</i><b>${escapeHtml(pair.char || '？')}</b></span>`
      )
      .join('');

    const card = document.createElement('article');
    card.className = 'wall-item';
    card.innerHTML = `
      <p class="wall-pair"><b>${escapeHtml(item.giverName)}</b><span>買給</span><b>${escapeHtml(item.wisherName)}</b></p>
      <div class="wall-tiles">${tilesHtml}</div>
      <p class="wall-hint">提示 <b>${escapeHtml(item.hintWord)}</b></p>
    `;
    grid.appendChild(card);
  });
}

/* ==========================================================================
   Host Admin Console (主辦人控制台 + 專屬網址 + 增減成員 + 防劇透)
   ========================================================================== */

async function openAdminModal() {
  if (!state.roomId) return;
  $('adminModal').classList.remove('hidden');
  clearInlineError('adminLoginError');

  if (state.adminPin && state.adminData?.roomId !== state.roomId) {
    try {
      state.adminData = await callApi('adminAuth', { roomId: state.roomId, adminPin: state.adminPin });
    } catch (_) {}
  }
  if (state.adminPin && state.adminData && state.adminData.roomId === state.roomId) {
    $('adminLoginPane').classList.add('hidden');
    $('adminDashboardPane').classList.remove('hidden');
    renderAdminDashboard();
    // 背景自動拉取最新出題／拆紅包／開獎進度，確保控場資料永遠最新
    try {
      const fresh = await callApi('adminAuth', {
        roomId: state.roomId,
        adminPin: state.adminPin
      }, { quiet: true });
      state.adminData = fresh;
      renderAdminDashboard();
    } catch (_) {}
  } else {
    $('adminLoginPane').classList.remove('hidden');
    $('adminDashboardPane').classList.add('hidden');
    $('adminPinInput').value = '';
    setTimeout(() => $('adminPinInput').focus(), 60);
  }
}

function closeAdminModal() {
  $('adminModal').classList.add('hidden');
}

async function handleAdminAuth() {
  clearInlineError('adminLoginError');
  const pin = $('adminPinInput').value.trim();
  if (!pin) {
    showInlineError('adminLoginError', '請輸入主辦人密碼。');
    return;
  }

  $('adminAuthBtn').disabled = true;
  try {
    const data = await callApi('adminAuth', { roomId: state.roomId, adminPin: pin });
    state.adminPin = pin;
    $('navNewRoomBtn').classList.remove('hidden');
    state.adminData = data;
    state.spoilersVisible = false;
    $('spoilerTableWrap').classList.add('hidden');
    $('toggleSpoilerBtn').textContent = '顯示明細';

    $('adminLoginPane').classList.add('hidden');
    $('adminDashboardPane').classList.remove('hidden');
    renderAdminDashboard();
  } catch (err) {
    showInlineError('adminLoginError', err.message);
  } finally {
    $('adminAuthBtn').disabled = false;
  }
}

function renderAdminDashboard() {
  const data = state.adminData;
  if (!data) return;

  const phase = Number(data.phase) || 1;
  const total = data.progress.length;
  const submittedList = data.progress.filter((p) => p.submitted);
  const unsubmittedList = data.progress.filter((p) => !p.submitted);
  const openedList = data.progress.filter((p) => p.openedEnvelope);
  const unopenedList = data.progress.filter((p) => !p.openedEnvelope);
  const revealedList = data.progress.filter((p) => p.revealed);

  const shareUrl = buildRoomShareUrl(state.roomId);
  $('adminRoomIdTag').textContent = `團號 ${state.roomId}`;
  $('adminShareUrlInput').value = shareUrl;
  fillAdminSettings();

  document.querySelectorAll('.phase-switch-btn').forEach((btn) => {
    btn.classList.toggle('is-current', Number(btn.dataset.setPhase) === phase);
  });

  // 切換三階段各自專屬的控場面板（徹底區隔，不混放按鈕）
  $('adminControlPhase1').classList.toggle('hidden', phase !== 1);
  $('adminControlPhase2').classList.toggle('hidden', phase !== 2);
  $('adminControlPhase3').classList.toggle('hidden', phase !== 3);
  $('adminMemberManageSection').classList.toggle('hidden', phase !== 1);
  $('adminExclSection').classList.toggle('hidden', phase !== 1);
  if (phase === 1) renderAdminExclusions(data);

  // 階段一控場資訊
  const exText =
    data.exclusionsCount > 0
      ? `不會抽到自己，也會避開 ${data.exclusionsCount} 組不能互抽的人。`
      : '不會抽到自己。';
  $('adminExclusionInfo').textContent = exText;

  if (unsubmittedList.length > 0) {
    $('adminPhase1Guide').textContent = `還缺 ${unsubmittedList.map((p) => p.name).join('、')}。全員出題後就能配對。`;
  } else if (data.drawReady) {
    $('adminPhase1Guide').textContent = '配對完成。進入盲買階段後，大家就能拆紅包。';
  } else {
    $('adminPhase1Guide').textContent = `${total} 位都出題了，可以配對。`;
  }
  $('runDrawBtn').textContent = data.drawReady
    ? '重新配對'
    : '隨機配對';
  $('adminGoPhase2Btn').classList.toggle('hidden', !data.drawReady);

  // 階段二控場資訊（匿名盲買期：追蹤誰還沒拆紅包，不出現輪盤鈕）
  $('adminEnvelopeInfo').textContent = `${openedList.length} / ${total} 位拆過紅包。`;
  if (!data.drawReady) {
    $('adminPhase2Guide').textContent = '還沒配對，朋友看不到題目。先按配對。';
  } else if (unopenedList.length > 0) {
    $('adminPhase2Guide').textContent = `還沒拆紅包：${unopenedList.map((p) => p.name).join('、')}。聚會當天再進入開獎。`;
  } else {
    $('adminPhase2Guide').textContent = '大家都拆紅包了，正在偷偷買禮物。聚會當天再進入開獎。';
  }
  $('runRedrawPhase2Btn').textContent = data.drawReady
    ? '重新配對（會換掉所有紅包）'
    : '隨機配對';

  // 階段三控場資訊（聚會開獎日：專注大螢幕俄羅斯輪盤，隱藏配對鈕）
  const remainingReveal = Math.max(0, total - revealedList.length);
  $('adminRevealInfo').textContent = `${revealedList.length} / ${total} 位已開獎。`;
  if (!data.drawReady) {
    $('adminPhase3Guide').textContent = '還沒配對。先切回出題階段按「隨機配對」。';
  } else if (remainingReveal > 0) {
    $('adminPhase3Guide').textContent = `還有 ${remainingReveal} 位待抽。接上電視，按下面開始轉。`;
  } else {
    $('adminPhase3Guide').textContent = '全部開完了。想再彩排一次就歸零，配對不會變。';
  }
  $('launchTheaterBtn').disabled = !data.drawReady;

  // 進度標題與徽章依目前階段聚焦，一眼看懂重點
  if (phase === 1) {
    $('adminProgressTitle').textContent = '誰出題了';
    $('adminProgressCount').textContent = `${submittedList.length} / ${total}`;
  } else if (phase === 2) {
    $('adminProgressTitle').textContent = '誰拆紅包了';
    $('adminProgressCount').textContent = `${openedList.length} / ${total}`;
  } else {
    $('adminProgressTitle').textContent = '誰開獎了';
    $('adminProgressCount').textContent = `${revealedList.length} / ${total}`;
  }

  const canRemove = phase === 1 && total > 2;
  const listEl = $('adminProgressList');
  listEl.innerHTML = data.progress
    .map((p) => {
      const tags = [];
      if (phase === 1) {
        tags.push(p.submitted ? '<span class="p-tag ok">已出題</span>' : '<span class="p-tag">尚未出題</span>');
        if (p.hasAssignment) tags.push('<span class="p-tag gold">已配對</span>');
      } else if (phase === 2) {
        if (!p.hasAssignment) {
          tags.push('<span class="p-tag">未配對</span>');
        } else {
          tags.push(
            p.openedEnvelope
              ? '<span class="p-tag gold">已拆紅包</span>'
              : '<span class="p-tag">還沒拆紅包</span>'
          );
        }
      } else {
        tags.push(
          p.revealed
            ? '<span class="p-tag ok">已開獎</span>'
            : '<span class="p-tag gold">輪盤待抽</span>'
        );
      }

      let resetBtnHtml = '';
      if (phase === 1 && (p.hasPin || p.submitted)) {
        resetBtnHtml = `<button type="button" class="reset-member-mini" data-admin-reset-full="${escapeHtml(p.name)}" title="清空這個人的 PIN 和題目，讓本人重填">清空重填</button>`;
      } else if (phase === 2 && p.hasPin) {
        resetBtnHtml = `<button type="button" class="reset-member-mini" data-admin-reset-pin="${escapeHtml(p.name)}" title="換一組新 PIN，題目和配對都保留">重設 PIN</button>`;
      }

      return `
        <div class="progress-item">
          <div class="progress-item-head">
            <span class="progress-item-name">${escapeHtml(p.name)}</span>
            ${canRemove ? `<button type="button" class="remove-member-mini" data-admin-remove="${escapeHtml(p.name)}" title="從本團移除">✕</button>` : ''}
          </div>
          <div class="progress-tags">${tags.join('')}</div>
          ${resetBtnHtml}
        </div>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-admin-remove]').forEach((btn) => {
    btn.addEventListener('click', () => handleAdminRemoveMember(btn.dataset.adminRemove));
  });
  listEl.querySelectorAll('[data-admin-reset-full]').forEach((btn) => {
    btn.addEventListener('click', () => handleAdminResetFull(btn.dataset.adminResetFull));
  });
  listEl.querySelectorAll('[data-admin-reset-pin]').forEach((btn) => {
    btn.addEventListener('click', () => handleAdminResetPinOnly(btn.dataset.adminResetPin));
  });
}

async function handleAdminResetFull(targetName) {
  if (
    !confirm(
      `確定要幫「${targetName}」清空 4 碼 PIN 與已填題目嗎？\n\n清空後（過程全程零劇透），「${targetName}」本人就能重新選自己名字、設新 PIN 並填題目！`
    )
  ) {
    return;
  }
  try {
    const res = await callApi('adminResetParticipant', {
      roomId: state.roomId,
      adminPin: state.adminPin,
      targetName,
      mode: 'full'
    });
    state.adminData = res.admin;
    state.bootstrap = res.admin.bootstrap;
    renderAdminDashboard();
    renderTopAndHero();
    renderPhaseViews();
    const extra = res.clearedDraw ? '（先前預跑的配對已一併清除，待補填後請重新配對）' : '';
    setAdminFeedback(`已清空「${targetName}」的 PIN 與題目${extra}！請通知本人重新填寫。`);
    showToast(`已清空「${targetName}」的 PIN 與題目，本人現在可重新填寫！`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleAdminResetPinOnly(targetName) {
  const suggested = String(Math.floor(1000 + Math.random() * 9000));
  const newPin = prompt(
    `幫「${targetName}」重設一組新的 4 碼臨時 PIN（完全不劇透、保留原本題目與配對紅包）：`,
    suggested
  );
  if (newPin === null) return;
  const cleanPin = newPin.trim();
  if (!/^\d{4}$/.test(cleanPin)) {
    showToast('臨時 PIN 必須剛好是 4 位數字喔！', true);
    return;
  }
  try {
    const res = await callApi('adminResetParticipant', {
      roomId: state.roomId,
      adminPin: state.adminPin,
      targetName,
      mode: 'pinOnly',
      newPin: cleanPin
    });
    state.adminData = res.admin;
    state.bootstrap = res.admin.bootstrap;
    renderAdminDashboard();
    setAdminFeedback(`已將「${targetName}」的 PIN 重設為 ${cleanPin}（題目與紅包配對皆完整保留）。`);
    showToast(`「${targetName}」的新 PIN 已設為 ${cleanPin}，快告訴本人去拆紅包吧！`);
  } catch (err) {
    showToast(err.message, true);
  }
}

/** 把目前設定填進表單；主辦人改到一半時不覆蓋 */
function fillAdminSettings() {
  const c = state.adminData.bootstrap?.config || state.bootstrap.config;
  $('adminSettingsNow').textContent = [c.budget, c.party_date].filter(Boolean).join('，');
  if ($('adminSettingsForm').dataset.dirty === state.roomId) return;
  $('setTitle').value = c.event_title || '';
  $('setBudget').value = c.budget || '';
  $('setDeadline').value = c.deadline || '';
  $('setPartyDate').value = c.party_date || '';
  $('setAdminPin').value = '';
  clearInlineError('adminSettingsError');
}

async function handleAdminSaveSettings(e) {
  e.preventDefault();
  clearInlineError('adminSettingsError');
  const val = (id) => $(id).value.trim();
  const newPin = val('setAdminPin');
  const problem = !val('setTitle') ? '團名不能空白。'
    : !val('setBudget') ? '預算不能空白。'
    : newPin && !/^\d{4,8}$/.test(newPin) ? '主辦密碼要 4 到 8 位數字，例如 0405。' : '';
  if (problem) return showInlineError('adminSettingsError', problem);

  const btn = $('adminSettingsSave');
  btn.disabled = true;
  try {
    const data = await callApi('adminUpdateSettings', {
      roomId: state.roomId,
      adminPin: state.adminPin,
      eventTitle: val('setTitle'),
      budget: val('setBudget'),
      deadline: val('setDeadline'),
      partyDate: val('setPartyDate'),
      newAdminPin: newPin
    });
    if (newPin) state.adminPin = newPin;
    if (state.createdRoomInfo?.roomId === state.roomId) state.createdRoomInfo.adminPin = state.adminPin;
    state.adminData = data;
    state.bootstrap = data.bootstrap;
    delete $('adminSettingsForm').dataset.dirty;
    $('adminSettings').open = false;
    renderAdminDashboard();
    renderTopAndHero();
    showToast(newPin ? '設定已更新，下次請用新的主辦密碼。' : '設定已更新，大家重新整理就看得到。');
  } catch (err) {
    showInlineError('adminSettingsError', err.message);
  } finally {
    btn.disabled = false;
  }
}

async function handleAdminAddMembers() {
  const raw = $('adminAddMemberInput').value.trim();
  if (!raw) return;
  const additions = raw
    .split(/[、,，\n\r\t;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (additions.length === 0) return;

  const currentNames = state.adminData.progress.map((p) => p.name);
  const merged = Array.from(new Set([...currentNames, ...additions]));
  try {
    const data = await callApi('adminUpdateMembers', {
      roomId: state.roomId,
      adminPin: state.adminPin,
      members: merged
    });
    $('adminAddMemberInput').value = '';
    applyMemberUpdate(data, `${additions.join('、')} 加入了。有誰不能互抽，下面可以加。`);
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderAdminExclusions(data) {
  const names = data.progress.map((p) => p.name);
  for (const id of ['adminExclA', 'adminExclB']) {
    const el = $(id), was = el.value;
    el.innerHTML =
      '<option value="">選擇成員</option>' +
      names.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
    el.value = names.includes(was) ? was : ''; // 加人之後保留選到一半的名字
  }
  $('adminExclPool').innerHTML = data.exclusions
    .map(
      (ex, i) => `
        <span class="excl-pill">
          <span>${escapeHtml(ex.a)} 和 ${escapeHtml(ex.b)}</span>
          <button type="button" data-admin-excl="${i}" aria-label="拿掉 ${escapeHtml(ex.a)} 和 ${escapeHtml(ex.b)} 的規則">✕</button>
        </span>`
    )
    .join('');
}

/** 成團後增減「不能互抽」：已經配對過又新增規則，後端會清掉舊配對 */
async function saveAdminExclusions(exclusions, message) {
  clearInlineError('adminExclError');
  $('adminAddExclBtn').disabled = true;
  try {
    const data = await callApi('adminUpdateMembers', {
      roomId: state.roomId,
      adminPin: state.adminPin,
      members: state.adminData.progress.map((p) => p.name),
      exclusions
    });
    applyMemberUpdate(data, message);
    return true;
  } catch (err) {
    showInlineError('adminExclError', err.message);
    return false;
  } finally {
    $('adminAddExclBtn').disabled = false;
  }
}

async function handleAdminAddExclusion() {
  const a = $('adminExclA').value, b = $('adminExclB').value;
  const rules = state.adminData.exclusions;
  if (!a || !b || a === b) return showInlineError('adminExclError', '要選兩位不同的人。');
  if (rules.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))) {
    return showInlineError('adminExclError', '這一組已經有了。');
  }
  if (await saveAdminExclusions([...rules, { a, b }], `${a}和${b}不會抽到彼此。`)) {
    $('adminExclA').value = $('adminExclB').value = '';
  }
}

function applyMemberUpdate(data, message) {
  state.adminData = data;
  state.bootstrap = data.bootstrap;
  renderAdminDashboard();
  renderTopAndHero();
  renderPhaseViews();
  if (data.clearedDraw) setAdminFeedback('名單或規則變了，剛才的配對已經作廢，記得重新配對。');
  showToast(message);
}

async function handleAdminRemoveMember(nameToRemove) {
  if (!confirm(`確定要從本團移除「${nameToRemove}」嗎？`)) return;
  const nextNames = state.adminData.progress
    .map((p) => p.name)
    .filter((n) => n !== nameToRemove);
  try {
    const data = await callApi('adminUpdateMembers', {
      roomId: state.roomId,
      adminPin: state.adminPin,
      members: nextNames
    });
    applyMemberUpdate(data, `已從本團移除「${nameToRemove}」。`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleRunDraw(requireOverwriteConfirm = false) {
  if (
    requireOverwriteConfirm &&
    state.adminData?.drawReady &&
    !confirm('目前已經在「階段二（盲買期）」，重新洗牌配對將會覆蓋所有人的紅包題目！確定要重新洗牌嗎？')
  ) {
    return;
  }

  const btn = $('runDrawBtn');
  const btn2 = $('runRedrawPhase2Btn');
  if (btn) btn.disabled = true;
  if (btn2) btn2.disabled = true;
  setAdminFeedback('配對中…');
  try {
    const data = await callApi('adminRunDraw', {
      roomId: state.roomId,
      adminPin: state.adminPin
    });
    state.adminData = data;
    state.bootstrap = data.bootstrap;
    renderAdminDashboard();
    renderTopAndHero();
    renderPhaseViews();
    audio.playSuccessChime();
    // 明細開著時一起換成新的配對
    if (state.spoilersVisible) {
      state.spoilersVisible = false;
      await handleToggleSpoilers();
    }
    setAdminFeedback('配對成功，沒有人抽到自己。');
    showToast('配對完成，可以開放拆紅包了。');
  } catch (err) {
    setAdminFeedback(`${err.message}`);
    showToast(err.message, true);
  } finally {
    if (btn) btn.disabled = false;
    if (btn2) btn2.disabled = false;
  }
}

async function handleSetPhase(targetPhase) {
  setAdminFeedback('切換中…');
  try {
    const data = await callApi('adminSetPhase', {
      roomId: state.roomId,
      adminPin: state.adminPin,
      phase: targetPhase
    });
    state.adminData = data;
    state.bootstrap = data.bootstrap;
    resetMember();
    renderAdminDashboard();
    renderTopAndHero();
    renderPhaseViews();
    setupWallPolling();
    audio.playSuccessChime();
    const names = {
      1: '出題階段',
      2: '盲買階段',
      3: '開獎階段'
    };
    setAdminFeedback(`現在是${names[targetPhase]}。`);
    showToast(`現在是${names[targetPhase]}。`);
  } catch (err) {
    setAdminFeedback(`${err.message}`);
    showToast(err.message, true);
  }
}

async function handleToggleSpoilers() {
  const wrap = $('spoilerTableWrap');
  const btn = $('toggleSpoilerBtn');

  if (state.spoilersVisible) {
    state.spoilersVisible = false;
    wrap.classList.add('hidden');
    btn.textContent = '顯示明細';
    return;
  }

  btn.disabled = true;
  try {
    const res = await callApi('adminGetSpoilers', {
      roomId: state.roomId,
      adminPin: state.adminPin
    });
    state.spoilersVisible = true;
    btn.textContent = '收起明細';
    wrap.classList.remove('hidden');
    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>姓名</th>
            <th>PIN</th>
            <th>注音題目</th>
            <th>提示詞</th>
            <th>買給誰</th>
            <th>籤號</th>
            <th>現場正解</th>
          </tr>
        </thead>
        <tbody>
          ${res.records
            .map(
              (r) => `
            <tr>
              <td><strong>${escapeHtml(r.name)}</strong></td>
              <td data-l="PIN"><code>${escapeHtml(r.pin || '—')}</code></td>
              <td data-l="注音題目">${escapeHtml(r.zhuyinPrompt || '—')}</td>
              <td data-l="提示詞">${escapeHtml(r.hintWord || '—')}</td>
              <td data-l="買給誰">${escapeHtml(r.assignedTo || '—')}</td>
              <td data-l="籤號">${escapeHtml(r.drawCode || '—')}</td>
              <td data-l="現場正解">${escapeHtml(r.realAnswer || '—')}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `;
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function handleResetReveals() {
  if (!confirm('確定要將本團的「現場開獎狀態」與「現場輸入答案」歸零嗎？（不會清除題目與配對結果，適合彩排後歸零）')) {
    return;
  }
  try {
    const res = await callApi('adminResetReveals', {
      roomId: state.roomId,
      adminPin: state.adminPin
    });
    state.adminData = res.admin;
    state.bootstrap = res.admin.bootstrap;
    state.stageData = res.stage;
    renderAdminDashboard();
    renderTopAndHero();
    renderPhaseViews();
    showToast('已歸零所有現場開獎進度，可重新開始轉盤！');
  } catch (err) {
    showToast(err.message, true);
  }
}

function setAdminFeedback(msg) {
  const el = $('adminActionMsg');
  el.textContent = msg;
  el.classList.remove('hidden');
}

/* ==========================================================================
   STAGE 3: Fullscreen Roulette Theater
   ========================================================================== */

async function launchTheaterMode() {
  try {
    const stageData = await callApi('adminGetStageData', {
      roomId: state.roomId,
      adminPin: state.adminPin
    });
    state.stageData = stageData;
    state.activeRound = null;

    closeAdminModal();
    $('theaterOverlay').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    pauseHero(true);

    renderTheaterState();
  } catch (err) {
    showToast(err.message, true);
  }
}

function exitTheaterMode() {
  $('theaterOverlay').classList.add('hidden');
  $('theaterHistoryDrawer').classList.add('hidden');
  document.body.style.overflow = '';
  pauseHero(false);
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  loadBootstrap(false);
}

function renderTheaterState() {
  const stage = state.stageData;
  if (!stage) return;

  const remaining = stage.unrevealed.length;
  const revealedCount = stage.revealed.length;

  $('theaterCounterText').textContent =
    remaining > 0 ? `還有 ${remaining} 份禮物` : '全部開完了';
  $('theaterRevealedBadge').textContent = String(revealedCount);

  // 若本輪正在展示中獎者，保留輪盤高亮扇區不重置
  roulette.setItems(stage.unrevealed, Boolean(state.activeRound));
  renderTheaterHistoryDrawer();

  const stageEl = $('theaterStage');
  $('theaterOverlay').dataset.act = state.activeRound ? 'reveal' : remaining === 0 ? 'finale' : 'idle';
  const spinBtn = $('spinWheelBtn');
  if (state.activeRound) {
    stageEl?.classList.add('is-reveal-focus');
    stageEl?.classList.remove('is-finale-focus');
    spinBtn.disabled = true;
    $('spinBtnChar').textContent = '待';
    $('spinBtnSub').textContent = '';
    $('rouletteStatusLine').textContent = `這一輪：${state.activeRound.giverName}`;

    $('theaterIdleState').classList.add('hidden');
    $('theaterFinaleCard').classList.add('hidden');
    $('theaterActiveCard').classList.remove('hidden');
    renderActiveRoundCard(false);
  } else if (remaining === 0) {
    stageEl?.classList.remove('is-reveal-focus');
    stageEl?.classList.add('is-finale-focus');
    spinBtn.disabled = true;
    $('spinBtnChar').textContent = '畢';
    $('spinBtnSub').textContent = '';
    $('rouletteStatusLine').textContent = '';

    $('theaterIdleState').classList.add('hidden');
    $('theaterActiveCard').classList.add('hidden');
    $('theaterFinaleCard').classList.remove('hidden');
  } else {
    stageEl?.classList.remove('is-reveal-focus', 'is-finale-focus');
    $('theaterIdleTitle').innerHTML = '下一個<br />是誰？';
    $('theaterIdleTitle').classList.remove('is-name');
    spinBtn.disabled = false;
    $('spinBtnChar').textContent = '轉';
    $('spinBtnSub').textContent = '空白鍵';
    $('rouletteStatusLine').textContent = `${matchMedia('(hover: hover)').matches ? '按「轉」或空白鍵' : '按「轉」'}。被羊咬到的人，帶著禮物上台。`;

    $('theaterActiveCard').classList.add('hidden');
    $('theaterFinaleCard').classList.add('hidden');
    $('theaterIdleState').classList.remove('hidden');
  }
}

async function handleSpinRoulette() {
  if (roulette.isSpinning() || state.activeRound) return;
  if (!state.stageData || state.stageData.unrevealed.length === 0) return;

  $('spinWheelBtn').disabled = true;
  $('spinBtnChar').textContent = '轉';
  $('spinBtnSub').textContent = '';
  $('rouletteStatusLine').textContent = '轉……';

  const picked = await roulette.spin();
  if (!picked) return;

  // 中獎停定後保留 650ms 黃金聚光定格，讓全場看清指針落點，再流暢縮放切換成開獎主舞台！
  $('spinBtnChar').textContent = '中';
  $('spinBtnSub').textContent = '';
  $('theaterIdleTitle').textContent = `${picked.giverName}！`;
  $('theaterIdleTitle').classList.add('is-name');
  $('theaterIdleTitle').style.setProperty('--len', Array.from(picked.giverName).length + 1);
  $('rouletteStatusLine').textContent = '帶著禮物上台吧。';
  await new Promise((r) => setTimeout(r, 1100));

  state.activeRound = {
    ...picked,
    wisherName: '',
    realAnswer: '',
    isWisherRevealed: false
  };

  renderTheaterState();
}

function renderActiveRoundCard(animateAnswer = false) {
  const round = state.activeRound;
  if (!round) return;

  $('stageGiverName').textContent = round.giverName;
  $('stageGiverInline').textContent = round.giverName;
  $('stageHintWord').textContent = round.hintWord;

  $('alignmentKicker').textContent = round.realAnswer
    ? '答案是'
    : '抽到的謎題';

  const pairs = alignZhuyinWithAnswer(round.zhuyinPrompt, round.realAnswer);
  const grid = $('stageAlignmentGrid');
  grid.style.setProperty('--n', Math.max(3, pairs.length));
  grid.innerHTML = pairs
    .map((p, idx) => {
      const hasChar = Boolean(p.char);
      return `
        <span class="duo ${hasChar ? 'is-solved' : ''} ${animateAnswer && hasChar ? 'stamp-in' : ''}" style="--i:${idx}">
          <i>${escapeHtml(p.zhuyin || '·')}</i><b>${escapeHtml(p.char || '？')}</b>
        </span>
      `;
    })
    .join('');

  if (animateAnswer) {
    pairs.forEach((p, idx) => {
      if (p.char) audio.playStampDrop(idx * 0.11, idx);
    });
  }

  $('stagePreRevealPane').classList.toggle('hidden', round.isWisherRevealed);
  $('stagePostRevealPane').classList.toggle('hidden', !round.isWisherRevealed);

  if (round.isWisherRevealed) {
    $('stageWisherName').textContent = round.wisherName;
    if ($('liveAnswerInput').value !== (round.realAnswer || '')) {
      $('liveAnswerInput').value = round.realAnswer || '';
    }
  }
}

async function handleBreakSealReveal() {
  if (!state.activeRound || state.activeRound.isWisherRevealed) return;

  const btn = $('breakSealRevealBtn');
  btn.disabled = true;
  try {
    const res = await callApi('adminRevealWisher', {
      roomId: state.roomId,
      adminPin: state.adminPin,
      giverName: state.activeRound.giverName
    });

    state.activeRound.isWisherRevealed = true;
    state.activeRound.wisherName = res.wisherName;
    state.activeRound.realAnswer = res.realAnswer || '';

    audio.playSealBreak();
    confetti.fire(90, state.activeRound.zhuyinPrompt);
    $('theaterOverlay').dataset.act = 'wisher';
    renderActiveRoundCard(false);

    setTimeout(() => $('liveAnswerInput').focus(), 140);

    const freshStage = await callApi('adminGetStageData', {
      roomId: state.roomId,
      adminPin: state.adminPin
    }, { quiet: true });
    state.stageData = freshStage;
    $('theaterRevealedBadge').textContent = String(freshStage.revealed.length);
    $('theaterCounterText').textContent =
      freshStage.unrevealed.length > 0
        ? `還有 ${freshStage.unrevealed.length} 份禮物`
        : '全部開完了';
    renderTheaterHistoryDrawer();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function handleSaveLiveAnswer(e) {
  e.preventDefault();
  if (!state.activeRound) return;

  const answer = $('liveAnswerInput').value.trim();
  if (!answer) {
    showToast('先輸入答案。', true);
    return;
  }

  const btn = $('applyAnswerBtn');
  btn.disabled = true;
  try {
    const res = await callApi('adminSaveAnswer', {
      roomId: state.roomId,
      adminPin: state.adminPin,
      giverName: state.activeRound.giverName,
      realAnswer: answer
    });

    state.activeRound.realAnswer = res.realAnswer;
    state.stageData = res.stage;

    renderActiveRoundCard(true);
    confetti.fire(70, answer);
    renderTheaterHistoryDrawer();
    showToast(`答案是「${answer}」，已同步到大家的手機。`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

function handleNextRouletteRound() {
  state.activeRound = null;
  $('liveAnswerInput').value = '';
  renderTheaterState();
}

function renderTheaterHistoryDrawer() {
  const list = state.stageData?.revealed || [];
  const container = $('theaterHistoryList');
  if (list.length === 0) {
    container.innerHTML = '<p class="hint">還沒有人開獎。</p>';
    return;
  }

  container.innerHTML = [...list]
    .reverse()
    .map(
      (item) => `
      <div class="log">
        <p>${escapeHtml(item.giverName)} 買給 ${escapeHtml(item.wisherName)}</p>
        <b>${escapeHtml(item.realAnswer || item.zhuyinPrompt)}</b>
        <p>${item.realAnswer ? escapeHtml(item.zhuyinPrompt) : '還沒公布答案'}，提示 ${escapeHtml(item.hintWord)}</p>
      </div>
    `
    )
    .join('');
}

/* ==========================================================================
   Event Bindings
   ========================================================================== */

function bindEvents() {
  // 品牌 Logo / 開新團
  $('brandHomeBtn').addEventListener('click', () => navigateToRoom(''));
  $('navNewRoomBtn').addEventListener('click', () => navigateToRoom(''));

  // 音效與喜慶過年配樂開關同步
  const syncSoundUI = () => {
    const muted = audio.isMuted();
    const bgmOn = audio.isBgmPlaying();
    $('soundIcon').classList.toggle('is-muted', muted);
    $('theaterSoundIcon').classList.toggle('is-muted', muted);
    $('bgmToggleBtn')?.classList.toggle('is-playing', bgmOn);
    $('theaterBgmBtn')?.classList.toggle('is-playing', bgmOn);
    if ($('bgmLabel')) $('bgmLabel').textContent = bgmOn ? '播放中' : '配樂';
    if ($('theaterBgmLabel')) $('theaterBgmLabel').textContent = bgmOn ? '播放中' : '配樂';
  };
  $('bgmToggleBtn')?.addEventListener('click', () => {
    const on = audio.toggleBgm();
    syncSoundUI();
    showToast(on ? '配樂開了。' : '配樂停了。');
  });
  $('theaterBgmBtn')?.addEventListener('click', () => {
    const on = audio.toggleBgm();
    syncSoundUI();
    showToast(on ? '配樂開了。' : '配樂停了。');
  });
  $('soundToggleBtn').addEventListener('click', () => {
    audio.toggleMute();
    syncSoundUI();
    showToast(audio.isMuted() ? '已靜音。' : '音效開了。');
  });
  $('theaterSoundBtn').addEventListener('click', () => {
    audio.toggleMute();
    syncSoundUI();
  });

  // 全站主要按鈕加入清脆木魚／鈴鐺互動音回饋
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    if (
      btn.id === 'soundToggleBtn' ||
      btn.id === 'theaterSoundBtn' ||
      btn.id === 'bgmToggleBtn' ||
      btn.id === 'theaterBgmBtn' ||
      btn.id === 'spinWheelBtn' ||
      btn.id === 'feedBtn' ||
      btn.classList.contains('flip') ||
      btn.id === 'breakSealRevealBtn' ||
      btn.id === 'applyAnswerBtn'
    ) {
      return;
    }
    audio.playClick();
  });

  // 開團大廳事件
  $('addMemberBtn').addEventListener('click', () => {
    const added = addDraftMembersFromText($('memberAddInput').value);
    $('memberAddInput').value = '';
    if (added > 0) renderCreateRoomDraft();
    $('memberAddInput').focus();
  });
  $('memberAddInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const added = addDraftMembersFromText($('memberAddInput').value);
      $('memberAddInput').value = '';
      if (added > 0) renderCreateRoomDraft();
    }
  });
  $('fillSampleRosterBtn').addEventListener('click', () => {
    SAMPLE_ROSTER.forEach((n) => {
      if (!state.draftMembers.includes(n)) state.draftMembers.push(n);
    });
    renderCreateRoomDraft();
    showToast('8 隻範例羊進圈了，可以自由增減。');
  });
  $('addExclBtn').addEventListener('click', () => {
    const a = $('exclSelectA').value;
    const b = $('exclSelectB').value;
    if (!a || !b || a === b) {
      showToast('要選兩位不同的人。', true);
      return;
    }
    const exists = state.draftExclusions.some(
      (ex) => (ex.a === a && ex.b === b) || (ex.a === b && ex.b === a)
    );
    if (!exists) {
      state.draftExclusions.push({ a, b });
      renderCreateRoomDraft();
    }
  });
  $('createRoomForm').addEventListener('submit', handleCreateRoomSubmit);

  $('copyShareUrlBtn').addEventListener('click', () => {
    if (state.createdRoomInfo) {
      copyTextToClipboard(state.createdRoomInfo.shareUrl, '網址複製好了。');
    }
  });
  $('copyLineInviteBtn').addEventListener('click', () => {
    if (state.createdRoomInfo) {
      copyTextToClipboard(
        buildLineInviteMessage(state.createdRoomInfo),
        '邀請文複製好了，貼到 LINE 群組吧。'
      );
    }
  });
  $('enterCreatedRoomBtn').addEventListener('click', () => {
    if (state.createdRoomInfo) {
      const targetId = state.createdRoomInfo.roomId;
      const savedPin = state.createdRoomInfo.adminPin;
      navigateToRoom(targetId);
      state.adminPin = savedPin;
    }
  });

  // 階段一表單事件與防手滑本人確認彈窗
  $('zhuyinInput').addEventListener('input', updateZhuyinLivePreview);
  $('hintInput').addEventListener('input', updateHintLivePreview);
  $('wishForm').addEventListener('submit', handleSubmitWish);

  $('cancelIdentityConfirmBtn')?.addEventListener('click', () => {
    $('identityConfirmModal').classList.add('hidden');
    state.pendingWishPayload = null;
    $('nameGrid')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast('沒送出，重新選你的名字吧。');
  });
  $('confirmIdentitySubmitBtn')?.addEventListener('click', () => {
    if (state.pendingWishPayload) {
      executeWishSubmit(state.pendingWishPayload);
    }
  });
  $('identityConfirmModal')?.addEventListener('click', (e) => {
    if (e.target === $('identityConfirmModal')) {
      $('identityConfirmModal').classList.add('hidden');
      state.pendingWishPayload = null;
    }
  });

  initSnake();

  $('loginPinBtn').addEventListener('click', handleLoginPin);
  $('loginPinInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleLoginPin();
  });

  $('editSavedWishBtn').addEventListener('click', () => {
    const saved = state.lastSavedWish || { zhuyinPrompt: '', hintWord: '', editCount: 0 };
    editAfterGame(saved);
  });
  $('switchMemberBtn').addEventListener('click', () => {
    resetMember();
    renderTopAndHero();
    renderNameGrid();
  });

  // 階段二紅包事件
  $('redEnvelope').addEventListener('click', handleOpenRedEnvelope);
  $('redEnvelope').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleOpenRedEnvelope();
    }
  });
  $('logoutEnvelopeBtn').addEventListener('click', () => {
    resetMember();
    renderTopAndHero();
    renderPhaseViews();
  });

  // 階段三手機牆與複習紅包折疊鈕
  $('refreshWallBtn').addEventListener('click', async () => {
    await loadBootstrap(false);
    showToast('更新好了。');
  });
  $('toggleStage3ReviewBtn')?.addEventListener('click', () => {
    if (state.loggedInUser) {
      state.loggedInUser = null;
      state.selectedName = '';
      state.verifiedPin = '';
      state.stage3ReviewOpen = false;
      $('selectedMemberPanel').classList.add('hidden');
    } else {
      state.stage3ReviewOpen = !state.stage3ReviewOpen;
    }
    renderPhaseViews();
    if (state.stage3ReviewOpen) {
      $('identityCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  // 主辦人控制台事件
  $('openAdminBtn').addEventListener('click', openAdminModal);
  $('closeAdminModal').addEventListener('click', closeAdminModal);
  $('adminModal').addEventListener('click', (e) => {
    if (e.target === $('adminModal')) closeAdminModal();
  });
  $('adminAuthBtn').addEventListener('click', handleAdminAuth);
  $('adminSettingsForm').addEventListener('submit', handleAdminSaveSettings);
  $('adminSettingsForm').addEventListener('input', (e) => { e.currentTarget.dataset.dirty = state.roomId; });
  $('adminPinInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAdminAuth();
  });
  $('adminCopyUrlBtn').addEventListener('click', () => {
    copyTextToClipboard(buildRoomShareUrl(state.roomId), '網址複製好了。');
  });
  $('adminCopyInviteBtn').addEventListener('click', () => {
    const c = state.bootstrap?.config || {};
    copyTextToClipboard(
      buildLineInviteMessage({
        title: c.event_title || '吃肥肥 一年一度交換禮物',
        budget: c.budget || '',
        deadline: c.deadline || '',
        partyDate: c.party_date || '',
        shareUrl: buildRoomShareUrl(state.roomId)
      }),
      '邀請文複製好了。'
    );
  });
  $('adminAddMemberBtn').addEventListener('click', handleAdminAddMembers);
  $('adminAddExclBtn').addEventListener('click', handleAdminAddExclusion);
  $('adminExclPool').addEventListener('click', (e) => {
    const i = e.target.closest('[data-admin-excl]')?.dataset.adminExcl;
    if (i === undefined) return;
    const ex = state.adminData.exclusions[i];
    saveAdminExclusions(state.adminData.exclusions.filter((_, k) => k !== Number(i)), `${ex.a}和${ex.b}又可以互抽了。`);
  });
  $('adminAddMemberInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAdminAddMembers();
    }
  });
  $('runDrawBtn').addEventListener('click', () => handleRunDraw(false));
  $('runRedrawPhase2Btn')?.addEventListener('click', () => handleRunDraw(true));
  $('adminGoPhase2Btn')?.addEventListener('click', () => handleSetPhase(2));
  $('adminGoPhase3Btn')?.addEventListener('click', () => handleSetPhase(3));
  $('launchTheaterBtn').addEventListener('click', launchTheaterMode);
  $('toggleSpoilerBtn').addEventListener('click', handleToggleSpoilers);
  $('resetRevealsBtn').addEventListener('click', handleResetReveals);

  document.querySelectorAll('.phase-switch-btn').forEach((btn) => {
    btn.addEventListener('click', () => handleSetPhase(Number(btn.dataset.setPhase)));
  });

  // 劇院模式事件
  $('spinWheelBtn').addEventListener('click', handleSpinRoulette);
  $('breakSealRevealBtn').addEventListener('click', handleBreakSealReveal);
  $('liveAnswerForm').addEventListener('submit', handleSaveLiveAnswer);
  $('nextRouletteRoundBtn').addEventListener('click', handleNextRouletteRound);
  $('exitTheaterBtn').addEventListener('click', exitTheaterMode);
  $('viewAllRevealedBtn').addEventListener('click', exitTheaterMode);
  $('theaterHistoryBtn').addEventListener('click', () => {
    $('theaterHistoryDrawer').classList.toggle('hidden');
  });
  $('closeDrawerBtn').addEventListener('click', () => {
    $('theaterHistoryDrawer').classList.add('hidden');
  });
  $('theaterFullscreenBtn').addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('identityConfirmModal').classList.contains('hidden')) {
      $('identityConfirmModal').classList.add('hidden');
      state.pendingWishPayload = null;
    } else if (!$('adminModal').classList.contains('hidden')) {
      closeAdminModal();
      $('openAdminBtn').focus();
    }
  });

  window.addEventListener('keydown', (e) => {
    if ($('theaterOverlay').classList.contains('hidden')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.code === 'Space') {
      e.preventDefault();
      handleSpinRoulette();
    } else if (e.key === 'Escape') {
      if (!$('theaterHistoryDrawer').classList.contains('hidden')) {
        $('theaterHistoryDrawer').classList.add('hidden');
      }
    }
  });

  // Demo 快捷控制列
  $('demoSampleRoomBtn')?.addEventListener('click', () => {
    navigateToRoom(DEMO_SAMPLE_ROOM_ID);
    showToast('這是示範團，主辦密碼 0405。');
  });

  $('demoFillAllBtn')?.addEventListener('click', async () => {
    if (!state.roomId) {
      navigateToRoom(DEMO_SAMPLE_ROOM_ID);
      await new Promise((r) => setTimeout(r, 150));
    }
    const fresh = await callApi('demoFillAll', { roomId: state.roomId || DEMO_SAMPLE_ROOM_ID });
    state.bootstrap = fresh;
    renderTopAndHero();
    renderPhaseViews();
    audio.playSuccessChime();
    showToast('全員出題完成。打開右上「主辦人」就能配對。');
  });

  $('demoJumpStageBtn')?.addEventListener('click', async () => {
    const res = await callApi('demoPrepareTheater', { roomId: state.roomId || DEMO_SAMPLE_ROOM_ID });
    if (state.roomId !== res.roomId) {
      const url = new URL(window.location.href);
      url.searchParams.set('room', res.roomId);
      window.history.pushState({}, '', url.toString());
      state.roomId = res.roomId;
    }
    state.bootstrap = res.bootstrap;
    state.adminPin = res.adminPin;
    state.stageData = res.stage;
    state.activeRound = null;

    $('lobbyStage').classList.add('hidden');
    $('roomStage').classList.remove('hidden');
    $('openAdminBtn').classList.remove('hidden');
    $('navNewRoomBtn').classList.remove('hidden');
    renderTopAndHero();
    renderPhaseViews();

    $('theaterOverlay').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    pauseHero(true);
    renderTheaterState();
    showToast('示範團已配對好，按空白鍵開始轉。');
  });

  $('demoResetBtn')?.addEventListener('click', async () => {
    await callApi('demoReset', { roomId: '' });
    state.draftMembers = [];
    state.draftExclusions = [];
    navigateToRoom('');
    showToast('試玩資料清空了。');
  });
}

/* ==========================================================================
   Helpers
   ========================================================================== */

function showInlineError(id, msg) {
  const el = $(id);
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
}

function clearInlineError(id) {
  const el = $(id);
  if (!el) return;
  el.textContent = '';
  el.classList.add('hidden');
}

function showToast(msg, isError = false) {
  const region = $('toastRegion');
  // 保持畫面極致俐落，只保留最新一則提示不疊加
  region.innerHTML = '';
  const el = document.createElement('div');
  el.className = `toast ${isError ? 'is-error' : ''}`;
  el.textContent = msg;
  region.appendChild(el);
  setTimeout(() => {
    if (!el.isConnected) return;
    el.style.opacity = '0';
    el.style.transform = 'translateY(10px)';
    el.style.transition = 'all 260ms ease';
    setTimeout(() => el.remove(), 280);
  }, 3200);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

init();
