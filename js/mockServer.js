/**
 * 本機模擬試玩伺服器 (Local Mock Engine — 支援多團開團)
 * 與 gas/Code.gs API 協定 100% 一致
 */

import { validateZhuyinPrompt, validateHintWord } from './zhuyin.js';

const STORAGE_KEY = 'chifeifei_2027_mock_db_v2';
export const DEMO_SAMPLE_ROOM_ID = 'cff-2027';

const SAMPLE_WISHES = [
  { name: '阿明', pin: '1111', zhuyinPrompt: 'ㄏㄌㄅㄊ', hintWord: '魔法' },
  { name: '小美', pin: '2222', zhuyinPrompt: 'ㄒㄈㄌㄓ', hintWord: '療癒' },
  { name: '柏宇', pin: '3333', zhuyinPrompt: 'ㄅㄨㄅ', hintWord: '暖手' },
  { name: '怡君', pin: '4444', zhuyinPrompt: 'ㄢㄇㄧ', hintWord: '放鬆' },
  { name: '冠廷', pin: '5555', zhuyinPrompt: 'ㄎㄈㄇㄉㄐ', hintWord: '早晨' },
  { name: '家豪', pin: '6666', zhuyinPrompt: 'ㄌㄧㄌㄅ', hintWord: '露營' },
  { name: '雅婷', pin: '7777', zhuyinPrompt: 'ㄏㄕㄕ', hintWord: '滋潤' },
  { name: '宗翰', pin: '8888', zhuyinPrompt: 'ㄒㄉㄉㄩ', hintWord: '隨身' }
];

function createInitialDb() {
  return {
    rooms: {
      [DEMO_SAMPLE_ROOM_ID]: {
        roomId: DEMO_SAMPLE_ROOM_ID,
        config: {
          event_title: '吃肥肥 一年一度交換禮物',
          event_subtitle: '丁未羊年 · 注音盲猜雅集',
          year_label: '2027 丁未羊年',
          budget: 'NT$ 500 — 800',
          deadline: '2027/01/15 23:59',
          party_date: '2027/01/23 (六) 18:30',
          rules_summary:
            '每人填入「純注音題目」與「剛好兩字提示詞」。抽籤後完全匿名，買家只憑注音與兩字提示盲買；現場轉動俄羅斯輪盤上台分享解題心路歷程，破封後由主持人現場輸入真實答案逐字對齊！',
          phase: 1,
          admin_pin: '0405'
        },
        participants: SAMPLE_WISHES.map((item, idx) => ({
          name: item.name,
          pin: idx < 3 ? item.pin : '',
          zhuyinPrompt: idx < 3 ? item.zhuyinPrompt : '',
          hintWord: idx < 3 ? item.hintWord : '',
          updatedAt: idx < 3 ? new Date(Date.now() - (idx + 1) * 3600000).toISOString() : '',
          assignedTo: '',
          drawCode: '',
          openedEnvelope: false,
          revealed: false,
          realAnswer: '',
          revealOrder: 0
        })),
        exclusions: [{ a: '阿明', b: '小美', bidirectional: true }],
        createdAt: new Date().toISOString()
      }
    }
  };
}

function loadDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  const fresh = createInitialDb();
  saveDb(fresh);
  return fresh;
}

function saveDb(db) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (_) {}
}

function mapByName(rows) {
  const map = {};
  rows.forEach((r) => {
    map[r.name] = r;
  });
  return map;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

const RULE_DEADLOCK = '加了這條會配不出來，先多加幾位朋友，或拿掉一條規則。';
const samePair = (x, y) => (x.a === y.a && x.b === y.b) || (x.a === y.b && x.b === y.a);

function cleanExclusions(list, memberSet) {
  const out = [];
  (list || []).forEach((e) => {
    const ex = { a: String(e?.a || '').trim(), b: String(e?.b || '').trim(), bidirectional: true };
    if (ex.a !== ex.b && memberSet.has(ex.a) && memberSet.has(ex.b) && !out.some((o) => samePair(o, ex))) out.push(ex);
  });
  return out;
}

function computeDerangement(names, exclusions) {
  const forbidden = {};
  names.forEach((n) => {
    forbidden[n] = { [n]: true };
  });
  exclusions.forEach((ex) => {
    if (forbidden[ex.a]) forbidden[ex.a][ex.b] = true;
    if (ex.bidirectional && forbidden[ex.b]) forbidden[ex.b][ex.a] = true;
  });

  const givers = [...names];
  shuffle(givers);
  givers.sort(
    (a, b) =>
      names.filter((t) => !forbidden[a][t]).length -
      names.filter((t) => !forbidden[b][t]).length
  );

  const used = {};
  const result = {};

  function backtrack(idx) {
    if (idx === givers.length) return true;
    const giver = givers[idx];
    const candidates = names.filter((t) => !used[t] && !forbidden[giver][t]);
    shuffle(candidates);
    for (const target of candidates) {
      used[target] = true;
      result[giver] = target;
      if (backtrack(idx + 1)) return true;
      delete result[giver];
      used[target] = false;
    }
    return false;
  }

  return backtrack(0) ? result : null;
}

function buildBootstrap(db, roomId) {
  const cleanId = String(roomId || '').trim();
  const allRoomIds = Object.keys(db.rooms || {});

  if (!cleanId) {
    return {
      hasRoom: false,
      roomNotFound: false,
      roomsCount: allRoomIds.length,
      demoSampleRoomId: DEMO_SAMPLE_ROOM_ID
    };
  }

  const room = db.rooms[cleanId];
  if (!room) {
    return {
      hasRoom: false,
      roomNotFound: true,
      requestedRoomId: cleanId,
      roomsCount: allRoomIds.length,
      demoSampleRoomId: DEMO_SAMPLE_ROOM_ID
    };
  }

  const byName = mapByName(room.participants);
  const participants = room.participants.map((r) => ({
    name: r.name,
    hasPin: Boolean(r.pin),
    submitted: Boolean(r.zhuyinPrompt && r.hintWord),
    updatedAt: r.updatedAt || ''
  }));

  const revealedList = room.participants
    .filter((r) => r.revealed && r.assignedTo)
    .sort((a, b) => (a.revealOrder || 999) - (b.revealOrder || 999))
    .map((giver) => {
      const wisher = byName[giver.assignedTo];
      return {
        revealOrder: giver.revealOrder || 0,
        drawCode: giver.drawCode || '',
        giverName: giver.name,
        wisherName: giver.assignedTo,
        zhuyinPrompt: wisher ? wisher.zhuyinPrompt : '',
        hintWord: wisher ? wisher.hintWord : '',
        realAnswer: giver.realAnswer || ''
      };
    });

  const drawReady =
    room.participants.length >= 2 && room.participants.every((r) => Boolean(r.assignedTo));

  const { admin_pin: _hidden, ...publicConfig } = room.config;
  return {
    hasRoom: true,
    roomId: room.roomId,
    config: publicConfig,
    participants,
    revealedList,
    drawReady,
    stats: {
      total: room.participants.length,
      submittedCount: participants.filter((p) => p.submitted).length,
      revealedCount: revealedList.length
    }
  };
}

function buildAdminAuth(db, room) {
  return {
    roomId: room.roomId,
    phase: Number(room.config.phase) || 1,
    drawReady:
      room.participants.length >= 2 && room.participants.every((r) => Boolean(r.assignedTo)),
    exclusionsCount: room.exclusions.length,
    exclusions: room.exclusions,
    progress: room.participants.map((r) => ({
      name: r.name,
      hasPin: Boolean(r.pin),
      submitted: Boolean(r.zhuyinPrompt && r.hintWord),
      updatedAt: r.updatedAt || '',
      hasAssignment: Boolean(r.assignedTo),
      openedEnvelope: Boolean(r.openedEnvelope),
      revealed: Boolean(r.revealed)
    })),
    bootstrap: buildBootstrap(db, room.roomId)
  };
}

function buildStageData(room) {
  const byName = mapByName(room.participants);
  const unrevealed = room.participants
    .filter((r) => !r.revealed && r.assignedTo)
    .map((giver) => {
      const wisher = byName[giver.assignedTo];
      return {
        giverName: giver.name,
        drawCode: giver.drawCode || '',
        zhuyinPrompt: wisher ? wisher.zhuyinPrompt : '',
        hintWord: wisher ? wisher.hintWord : ''
      };
    });

  const revealed = room.participants
    .filter((r) => r.revealed && r.assignedTo)
    .sort((a, b) => (a.revealOrder || 999) - (b.revealOrder || 999))
    .map((giver) => {
      const wisher = byName[giver.assignedTo];
      return {
        revealOrder: giver.revealOrder || 0,
        drawCode: giver.drawCode || '',
        giverName: giver.name,
        wisherName: giver.assignedTo,
        zhuyinPrompt: wisher ? wisher.zhuyinPrompt : '',
        hintWord: wisher ? wisher.hintWord : '',
        realAnswer: giver.realAnswer || ''
      };
    });

  return { unrevealed, revealed, total: room.participants.length };
}

function generateRoomId() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `cff-${suffix}`;
}

export async function mockRequest(payload) {
  await new Promise((r) => setTimeout(r, 110));
  const db = loadDb();
  const action = payload.action;

  const requireRoom = () => {
    const id = String(payload.roomId || '').trim();
    const room = db.rooms[id];
    if (!room) throw new Error('找不到此團資料，請確認專屬網址是否正確。');
    return room;
  };

  const assertAdmin = () => {
    const room = requireRoom();
    if (String(payload.adminPin || '').trim() !== String(room.config.admin_pin)) {
      throw new Error('主辦人密碼錯誤（示範團預設密碼為 0405）。');
    }
    return room;
  };

  switch (action) {
    case 'bootstrap':
      return buildBootstrap(db, payload.roomId || '');

    case 'createRoom': {
      const members = Array.from(
        new Set((payload.members || []).map((m) => String(m || '').trim()).filter(Boolean))
      );
      if (members.length < 2) throw new Error('開團至少需要選定 2 位成員。');

      const adminPin = String(payload.adminPin || '').trim();
      if (!/^\d{4,8}$/.test(adminPin)) {
        throw new Error('主辦人密碼請設定 4 至 8 位數字（例如 0405）。');
      }

      const memberSet = new Set(members);
      const exclusions = (payload.exclusions || [])
        .map((ex) => ({
          a: String(ex?.a || '').trim(),
          b: String(ex?.b || '').trim(),
          bidirectional: true
        }))
        .filter((ex) => ex.a && ex.b && ex.a !== ex.b && memberSet.has(ex.a) && memberSet.has(ex.b));

      const roomId = generateRoomId();
      db.rooms[roomId] = {
        roomId,
        config: {
          event_title: String(payload.eventTitle || '吃肥肥 一年一度交換禮物').trim(),
          event_subtitle: String(payload.eventSubtitle || '丁未羊年 · 注音盲猜雅集').trim(),
          year_label: String(payload.yearLabel || '2027 丁未羊年').trim(),
          budget: String(payload.budget || 'NT$ 500 — 800').trim(),
          deadline: String(payload.deadline || '2027/01/15 23:59').trim(),
          party_date: String(payload.partyDate || '2027/01/23 (六) 18:30').trim(),
          rules_summary:
            '每人填入「純注音題目」與「剛好兩字提示詞」。抽籤後完全匿名，買家只憑注音與兩字提示盲買；現場轉動俄羅斯輪盤上台分享解題心路歷程，破封後由主持人現場輸入真實答案逐字對齊！',
          phase: 1,
          admin_pin: adminPin
        },
        participants: members.map((name) => ({
          name,
          pin: '',
          zhuyinPrompt: '',
          hintWord: '',
          updatedAt: '',
          assignedTo: '',
          drawCode: '',
          openedEnvelope: false,
          revealed: false,
          realAnswer: '',
          revealOrder: 0
        })),
        exclusions,
        createdAt: new Date().toISOString()
      };
      saveDb(db);
      return {
        roomId,
        bootstrap: buildBootstrap(db, roomId)
      };
    }

    case 'submitWish': {
      const room = requireRoom();
      if (Number(room.config.phase) !== 1) {
        throw new Error('抽籤階段已開始，出題表單目前已鎖定無法修改。');
      }
      const name = String(payload.name || '').trim();
      const pin = String(payload.pin || '').trim();
      if (!/^\d{4}$/.test(pin)) throw new Error('PIN 碼必須為 4 位數字。');
      const zCheck = validateZhuyinPrompt(payload.zhuyinPrompt);
      if (!zCheck.valid) throw new Error(zCheck.error);
      const hCheck = validateHintWord(payload.hintWord);
      if (!hCheck.valid) throw new Error(hCheck.error);

      const user = room.participants.find((p) => p.name === name);
      if (!user) throw new Error('名單中找不到此名字。');
      if (user.pin && user.pin !== pin) {
        throw new Error('4 碼 PIN 錯誤！若忘記密碼或懷疑被別人誤選填寫，請洽主辦人一鍵無劇透重設。');
      }
      user.editCount = user.pin ? (user.editCount || 0) + 1 : 0; // 首次出題算 0
      user.pin = pin;
      user.zhuyinPrompt = zCheck.value;
      user.hintWord = hCheck.value;
      user.updatedAt = new Date().toISOString();
      saveDb(db);
      return {
        name: user.name,
        zhuyinPrompt: user.zhuyinPrompt,
        hintWord: user.hintWord,
        updatedAt: user.updatedAt,
        editCount: user.editCount,
        bootstrap: buildBootstrap(db, room.roomId)
      };
    }

    case 'loginParticipant': {
      const room = requireRoom();
      const name = String(payload.name || '').trim();
      const pin = String(payload.pin || '').trim();
      const byName = mapByName(room.participants);
      const user = byName[name];
      if (!user) throw new Error('名單中找不到此名字。');
      if (!user.pin) throw new Error('你尚未設定 PIN 並完成出題。');
      if (user.pin !== pin) {
        throw new Error('4 碼 PIN 錯誤！若忘記密碼或懷疑被別人誤選填寫，請洽主辦人一鍵無劇透重設。');
      }

      const phase = Number(room.config.phase);
      let assignment = null;
      if (phase >= 2 && user.assignedTo) {
        const wisher = byName[user.assignedTo];
        assignment = {
          drawCode: user.drawCode || 'NO.01',
          zhuyinPrompt: wisher ? wisher.zhuyinPrompt : '',
          hintWord: wisher ? wisher.hintWord : '',
          openedEnvelope: Boolean(user.openedEnvelope)
        };
      }
      return {
        name: user.name,
        phase,
        myWish: {
          zhuyinPrompt: user.zhuyinPrompt,
          hintWord: user.hintWord,
          updatedAt: user.updatedAt,
          editCount: user.editCount || 0
        },
        assignment
      };
    }

    case 'markEnvelopeOpened': {
      const room = requireRoom();
      const user = room.participants.find((p) => p.name === payload.name && p.pin === payload.pin);
      if (!user) throw new Error('身分驗證失敗。');
      user.openedEnvelope = true;
      saveDb(db);
      return { openedEnvelope: true };
    }

    case 'adminAuth': {
      const room = assertAdmin();
      return buildAdminAuth(db, room);
    }

    case 'adminUpdateMembers': {
      const room = assertAdmin();
      if (Number(room.config.phase) !== 1) {
        throw new Error('僅可在階段一調整成員名單。');
      }
      const nextMembers = Array.from(
        new Set((payload.members || []).map((m) => String(m || '').trim()).filter(Boolean))
      );
      if (nextMembers.length < 2) throw new Error('至少需要保留 2 位成員。');

      // 規則沒傳就沿用；離團的人連同規則一起拿掉
      const keep = new Set(nextMembers);
      const oldRules = room.exclusions;
      const rules = cleanExclusions(payload.exclusions || oldRules, keep);
      const addedRule = rules.some((e) => !oldRules.some((o) => samePair(o, e)));
      if (addedRule && !computeDerangement(nextMembers, rules)) throw new Error(RULE_DEADLOCK);
      const changed =
        addedRule ||
        nextMembers.length !== room.participants.length ||
        room.participants.some((r) => !keep.has(r.name));
      const clearedDraw = changed && room.participants.some((r) => Boolean(r.assignedTo));

      const existingMap = mapByName(room.participants);
      room.participants = nextMembers.map((name) =>
        existingMap[name]
          ? existingMap[name]
          : {
              name,
              pin: '',
              zhuyinPrompt: '',
              hintWord: '',
              updatedAt: '',
              assignedTo: '',
              drawCode: '',
              openedEnvelope: false,
              revealed: false,
              realAnswer: '',
              revealOrder: 0
            }
      );

      room.exclusions = rules;
      if (clearedDraw) {
        room.participants.forEach((r) => {
          Object.assign(r, { assignedTo: '', drawCode: '', openedEnvelope: false, revealed: false, realAnswer: '', revealOrder: 0 });
        });
      }
      saveDb(db);
      return { ...buildAdminAuth(db, room), clearedDraw };
    }

    case 'adminUpdateSettings': {
      const room = assertAdmin();
      const eventTitle = String(payload.eventTitle || '').trim();
      const budget = String(payload.budget || '').trim();
      const newPin = String(payload.newAdminPin || '').trim();
      if (!eventTitle) throw new Error('團名不能空白。');
      if (!budget) throw new Error('預算不能空白。');
      if (newPin && !/^\d{4,8}$/.test(newPin)) throw new Error('主辦密碼要 4 到 8 位數字，例如 0405。');
      Object.assign(room.config, {
        event_title: eventTitle,
        budget,
        deadline: String(payload.deadline || '').trim(),
        party_date: String(payload.partyDate || '').trim()
      });
      if (newPin) room.config.admin_pin = newPin;
      saveDb(db);
      return buildAdminAuth(db, room);
    }

    case 'adminResetParticipant': {
      const room = assertAdmin();
      const phase = Number(room.config.phase) || 1;
      const targetName = String(payload.targetName || '').trim();
      const mode = String(payload.mode || (phase === 1 ? 'full' : 'pinOnly'));
      const target = room.participants.find((r) => r.name === targetName);
      if (!target) throw new Error(`本團名單中找不到「${targetName}」。`);

      if (mode === 'pinOnly') {
        const newPin = String(payload.newPin || '').trim();
        if (!/^\d{4}$/.test(newPin)) {
          throw new Error('新的臨時 PIN 必須為 4 位數字（例如 1234）。');
        }
        target.pin = newPin;
        saveDb(db);
        return {
          mode: 'pinOnly',
          targetName,
          newPin,
          admin: buildAdminAuth(db, room)
        };
      }

      if (phase !== 1) {
        throw new Error('已進入抽籤後階段，僅能重設 PIN 碼以保留原本題目與配對。');
      }

      target.pin = '';
      target.zhuyinPrompt = '';
      target.hintWord = '';
      target.updatedAt = '';

      const hadDraw = room.participants.some((r) => Boolean(r.assignedTo));
      if (hadDraw) {
        room.participants.forEach((r) => {
          r.assignedTo = '';
          r.drawCode = '';
          r.openedEnvelope = false;
          r.revealed = false;
          r.realAnswer = '';
          r.revealOrder = 0;
        });
      }

      saveDb(db);
      return {
        mode: 'full',
        targetName,
        clearedDraw: hadDraw,
        admin: buildAdminAuth(db, room)
      };
    }

    case 'adminGetSpoilers': {
      const room = assertAdmin();
      return {
        records: room.participants.map((r) => ({
          name: r.name,
          pin: r.pin,
          zhuyinPrompt: r.zhuyinPrompt,
          hintWord: r.hintWord,
          assignedTo: r.assignedTo,
          drawCode: r.drawCode,
          openedEnvelope: r.openedEnvelope,
          revealed: r.revealed,
          realAnswer: r.realAnswer
        }))
      };
    }

    case 'adminRunDraw': {
      const room = assertAdmin();
      const missing = room.participants.filter((r) => !r.zhuyinPrompt || !r.hintWord);
      if (missing.length > 0) {
        throw new Error(
          `尚有成員未完成出題：${missing.map((m) => m.name).join('、')}。請全員完成後再配對（模擬模式可點上方「一鍵全員模擬出題」）。`
        );
      }
      const names = room.participants.map((r) => r.name);
      const matching = computeDerangement(names, room.exclusions);
      if (!matching) throw new Error('目前的排除條件無法找到合法配對。');

      const codes = names.map((_, i) => `NO.${String(i + 1).padStart(2, '0')}`);
      shuffle(codes);
      room.participants.forEach((r, idx) => {
        r.assignedTo = matching[r.name];
        r.drawCode = codes[idx];
        r.openedEnvelope = false;
        r.revealed = false;
        r.realAnswer = '';
        r.revealOrder = 0;
      });
      saveDb(db);
      return buildAdminAuth(db, room);
    }

    case 'adminSetPhase': {
      const room = assertAdmin();
      const phase = Number(payload.phase);
      const drawReady = room.participants.every((r) => Boolean(r.assignedTo));
      if (phase >= 2 && !drawReady) {
        throw new Error('請先執行「一鍵隨機配對」，再切換至階段二或階段三。');
      }
      room.config.phase = phase;
      saveDb(db);
      return buildAdminAuth(db, room);
    }

    case 'adminGetStageData': {
      const room = assertAdmin();
      return buildStageData(room);
    }

    case 'adminRevealWisher': {
      const room = assertAdmin();
      const byName = mapByName(room.participants);
      const giver = byName[payload.giverName];
      if (!giver || !giver.assignedTo) throw new Error('找不到此送禮者的配對紀錄。');
      if (!giver.revealed) {
        const maxOrder = room.participants.reduce((m, r) => Math.max(m, r.revealOrder || 0), 0);
        giver.revealed = true;
        giver.revealOrder = maxOrder + 1;
        saveDb(db);
      }
      const wisher = byName[giver.assignedTo];
      return {
        revealOrder: giver.revealOrder,
        drawCode: giver.drawCode,
        giverName: giver.name,
        wisherName: giver.assignedTo,
        zhuyinPrompt: wisher ? wisher.zhuyinPrompt : '',
        hintWord: wisher ? wisher.hintWord : '',
        realAnswer: giver.realAnswer || ''
      };
    }

    case 'adminSaveAnswer': {
      const room = assertAdmin();
      const giver = room.participants.find((r) => r.name === payload.giverName);
      if (!giver) throw new Error('找不到此送禮者。');
      giver.realAnswer = String(payload.realAnswer || '').trim();
      if (!giver.revealed) {
        const maxOrder = room.participants.reduce((m, r) => Math.max(m, r.revealOrder || 0), 0);
        giver.revealed = true;
        giver.revealOrder = maxOrder + 1;
      }
      saveDb(db);
      return {
        giverName: giver.name,
        wisherName: giver.assignedTo,
        realAnswer: giver.realAnswer,
        stage: buildStageData(room)
      };
    }

    case 'adminResetReveals': {
      const room = assertAdmin();
      room.participants.forEach((r) => {
        r.revealed = false;
        r.realAnswer = '';
        r.revealOrder = 0;
      });
      saveDb(db);
      return { stage: buildStageData(room), admin: buildAdminAuth(db, room) };
    }

    // 專屬模擬快捷動作
    case 'demoFillAll': {
      const room = requireRoom();
      const fallbackPrompts = [
        { z: 'ㄏㄌㄅㄊ', h: '魔法' },
        { z: 'ㄒㄈㄌㄓ', h: '療癒' },
        { z: 'ㄅㄨㄅ', h: '暖手' },
        { z: 'ㄢㄇㄧ', h: '放鬆' },
        { z: 'ㄎㄈㄐ', h: '早晨' },
        { z: 'ㄏㄕㄕ', h: '滋潤' },
        { z: 'ㄌㄧㄌㄅ', h: '露營' },
        { z: 'ㄒㄉㄉㄩ', h: '隨身' }
      ];
      room.participants.forEach((p, idx) => {
        const sample = SAMPLE_WISHES.find((s) => s.name === p.name);
        const fb = fallbackPrompts[idx % fallbackPrompts.length];
        if (!p.zhuyinPrompt || !p.hintWord) {
          p.pin = p.pin || (sample ? sample.pin : String(1000 + idx).slice(-4));
          p.zhuyinPrompt = sample ? sample.zhuyinPrompt : fb.z;
          p.hintWord = sample ? sample.hintWord : fb.h;
          p.updatedAt = new Date().toISOString();
        }
      });
      saveDb(db);
      return buildBootstrap(db, room.roomId);
    }

    case 'demoPrepareTheater': {
      const targetId = payload.roomId || DEMO_SAMPLE_ROOM_ID;
      let room = db.rooms[targetId];
      if (!room) {
        const fresh = createInitialDb();
        db.rooms[DEMO_SAMPLE_ROOM_ID] = fresh.rooms[DEMO_SAMPLE_ROOM_ID];
        room = db.rooms[DEMO_SAMPLE_ROOM_ID];
      }
      const fallbackPrompts = [
        { z: 'ㄅ ㄨ ㄅ', h: '暖手' },
        { z: 'ㄒ ㄈ ㄌ ㄓ', h: '療癒' },
        { z: 'ㄐ ㄒ ㄐ ㄆ', h: '清脆' },
        { z: 'ㄢ ㄇ ㄧ', h: '放鬆' },
        { z: 'ㄎ ㄈ ㄐ', h: '早晨' },
        { z: 'ㄏ ㄕ ㄕ', h: '滋潤' }
      ];
      room.participants.forEach((p, idx) => {
        const sample = SAMPLE_WISHES.find((s) => s.name === p.name);
        const fb = fallbackPrompts[idx % fallbackPrompts.length];
        if (!p.zhuyinPrompt || !p.hintWord) {
          p.pin = p.pin || (sample ? sample.pin : String(1000 + idx).slice(-4));
          p.zhuyinPrompt = sample ? sample.zhuyinPrompt : fb.z;
          p.hintWord = sample ? sample.hintWord : fb.h;
          p.updatedAt = new Date().toISOString();
        }
      });
      if (!room.participants.every((r) => Boolean(r.assignedTo))) {
        const names = room.participants.map((r) => r.name);
        const matching = computeDerangement(names, room.exclusions);
        const codes = names.map((_, i) => `NO.${String(i + 1).padStart(2, '0')}`);
        shuffle(codes);
        room.participants.forEach((r, idx) => {
          r.assignedTo = matching[r.name];
          r.drawCode = codes[idx];
        });
      }
      room.config.phase = 3;
      saveDb(db);
      return {
        roomId: room.roomId,
        adminPin: room.config.admin_pin,
        bootstrap: buildBootstrap(db, room.roomId),
        stage: buildStageData(room)
      };
    }

    case 'demoReset': {
      const fresh = createInitialDb();
      saveDb(fresh);
      return buildBootstrap(fresh, payload.roomId || '');
    }

    default:
      throw new Error(`未知的操作：${action}`);
  }
}
