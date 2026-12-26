/**
 * 吃肥肥 一年一度交換禮物 — 前端連線設定
 *
 * 1. 部署完 Google Apps Script 後，將 Web App 網址（結尾為 /exec）貼入下方 GAS_WEB_APP_URL。
 * 2. 若 GAS_WEB_APP_URL 留空（或在網址加上 ?demo=1），系統會自動啟動「本機模擬試玩模式」，
 *    讓你不需先部署 GAS 就能直接體驗開團選成員、三階段互動、主辦人後台與大螢幕俄羅斯輪盤！
 */
window.CHIFEIFEI_CONFIG = {
  // 範例：'https://script.google.com/macros/s/AKfycbxxxxxxxxxxxxxxxxx/exec'
  GAS_WEB_APP_URL: 'https://script.google.com/macros/s/AKfycbwuCssMd36Xj3HBPZF1rEErCMBgNxCfv9BukYliWaFMVFTSL1y0_pE6kKsWhqPIfzQz/exec',

  // 設為 true 可強制啟用本機模擬試玩模式（正式上線時請設為 false）
  FORCE_DEMO_MODE: false
};
