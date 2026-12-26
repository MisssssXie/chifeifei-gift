/**
 * 注音驗證與現場答案逐字對齊引擎
 * 規則：每個字只提供「第一個注音」（例如：哈利波特 → ㄏㄌㄅㄊ），1 個注音符號精準對應 1 個字！
 */

// 僅允許 37 個注音符號（ㄅ–ㄩ: \u3105-\u3129）與半全形空白（不接受聲調、中文字、英數）
const ZHUYIN_FIRST_ONLY_RE = /^[\u3105-\u3129\s\u3000]+$/;
const ZHUYIN_TONE_RE = /[ˊˇˋ˙]/;
const ZHUYIN_SYMBOL_RE = /[\u3105-\u3129]/;

/**
 * 嚴格檢查「注音題目」：只能輸入每個字的第一個注音（ㄅ–ㄩ），不可輸入聲調、中文字或英數
 */
export function validateZhuyinPrompt(raw) {
  const value = String(raw || '').trim();
  if (!value) {
    return {
      valid: false,
      error: '請輸入每個字的第一個注音（例如：哈利波特 → ㄏㄌㄅㄊ）。'
    };
  }
  if (ZHUYIN_TONE_RE.test(value)) {
    return {
      valid: false,
      error: '防呆提醒：只需輸入每個字的「第一個注音」，不需要輸入聲調（ˊˇˋ˙）喔！例如 ㄏㄌㄅㄊ。'
    };
  }
  if (!ZHUYIN_FIRST_ONLY_RE.test(value)) {
    return {
      valid: false,
      error: '防呆提醒：只能輸入注音符號（ㄅ–ㄩ），不可混入中文字或英數喔！例如 ㄏㄌㄅㄊ。'
    };
  }
  if (!ZHUYIN_SYMBOL_RE.test(value)) {
    return { valid: false, error: '請至少輸入一個注音符號（ㄅ–ㄩ）。' };
  }

  // 統一去除多餘空白，保留純首注音串（例如 ㄏㄌㄅㄊ）
  const compact = value.replace(/[\s\u3000]+/g, '');
  return { valid: true, value: compact };
}

/**
 * 嚴格檢查「提示詞」：必須剛好為 2 個字
 */
export function validateHintWord(raw) {
  const compact = String(raw || '').replace(/[\s\u3000]+/g, '');
  const chars = Array.from(compact);
  if (chars.length === 0) {
    return { valid: false, count: 0, chars, error: '請輸入「剛好兩個字」的提示詞（例如：魔法、暖手）。' };
  }
  if (chars.length !== 2) {
    return {
      valid: false,
      count: chars.length,
      chars,
      error: `防呆提醒：提示詞必須「剛好 2 個字」（目前輸入了 ${chars.length} 個字）。`
    };
  }
  return { valid: true, count: 2, chars, value: compact };
}

/**
 * 切分注音題目：每個注音符號獨立成一格（例如 ㄏㄌㄅㄊ → ['ㄏ','ㄌ','ㄅ','ㄊ']）
 */
export function tokenizeZhuyin(raw) {
  const compact = String(raw || '').replace(/[\s\u3000]+/g, '');
  if (!compact) return [];
  return Array.from(compact);
}

/**
 * 將「首注音題目」與「現場輸入的真實中文答案」進行 1 對 1 逐字精準對齊
 * 例如：ㄏㄌㄅㄊ + 哈利波特 → [{zhuyin:'ㄏ',char:'哈'}, {zhuyin:'ㄌ',char:'利'}, ...]
 */
export function alignZhuyinWithAnswer(zhuyinPrompt, realAnswer = '') {
  const tokens = tokenizeZhuyin(zhuyinPrompt);
  const answerChars = Array.from(String(realAnswer || '').replace(/[\s\u3000]+/g, ''));

  const total = Math.max(tokens.length, answerChars.length, 1);
  const pairs = [];
  for (let i = 0; i < total; i++) {
    pairs.push({
      zhuyin: tokens[i] || '',
      char: answerChars[i] || ''
    });
  }
  return pairs;
}
