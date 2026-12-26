/**
 * 雙模 API 連線層：自動判斷正式 Google Apps Script 或本機模擬試玩模式
 * 使用 text/plain;charset=utf-8 發送 POST 以避開 GAS CORS preflight
 */

import { mockRequest } from './mockServer.js';
import { startLoading } from './loading.js';

const urlParams = new URLSearchParams(window.location.search);
const cfg = window.CHIFEIFEI_CONFIG || {};
const gasUrl = String(cfg.GAS_WEB_APP_URL || '').trim();

export const IS_DEMO_MODE =
  Boolean(cfg.FORCE_DEMO_MODE) || urlParams.get('demo') === '1' || !gasUrl;

/** quiet：背景更新用，不要跳出等待的小羊 */
export async function callApi(action, params = {}, { quiet = false } = {}) {
  const stop = quiet ? null : startLoading(action);
  try {
    return await send(action, params);
  } finally {
    stop?.();
  }
}

async function send(action, params) {
  const payload = { action, ...params };

  if (IS_DEMO_MODE) {
    return mockRequest(payload);
  }

  let res;
  try {
    if (action === 'bootstrap') {
      const sep = gasUrl.includes('?') ? '&' : '?';
      const roomQ = params.roomId ? `&roomId=${encodeURIComponent(params.roomId)}` : '';
      res = await fetch(`${gasUrl}${sep}action=bootstrap${roomQ}&_t=${Date.now()}`, {
        method: 'GET',
        redirect: 'follow'
      });
    } else {
      res = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow'
      });
    }
  } catch (_) {
    throw new Error('無法連線至雲端試算表，請確認網路狀態或 GAS 部署設定。');
  }

  if (!res.ok) {
    throw new Error(`伺服器回應異常（HTTP ${res.status}）。`);
  }

  let json;
  try {
    json = await res.json();
  } catch (_) {
    throw new Error('GAS 回傳格式非 JSON，請確認部署權限已設為「所有人」。');
  }

  if (!json.ok) {
    throw new Error(json.error || '操作失敗，請稍後再試。');
  }

  return json.data;
}
