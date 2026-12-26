/** 平面小羊：名單、輪盤指針與空狀態共用 */
const SCARVES = ['#e32a1c', '#ffc91f', '#ff7db5', '#2a0a12'];

function hash(s) {
  let h = 7;
  for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return h;
}

/** 側面站姿小羊。fed=true 毛蓬圍巾亮；fed=false 剃毛、閉眼打盹 */
export function sheepSvg(name, fed = true) {
  const h = hash(name), c = SCARVES[h % SCARVES.length], flip = h % 2 ? '' : 'transform="matrix(-1 0 0 1 160 0)"';
  const body = fed
    ? `<g fill="#fff"><circle cx="42" cy="66" r="20"/><circle cx="52" cy="46" r="20"/><circle cx="74" cy="38" r="22"/><circle cx="96" cy="47" r="20"/><circle cx="102" cy="68" r="19"/><circle cx="84" cy="82" r="20"/><circle cx="60" cy="82" r="20"/><circle cx="73" cy="62" r="28"/></g>
       <path d="M27 76a20 20 0 0 0 20 23 20 20 0 0 0 26 0 20 20 0 0 0 28-3 19 19 0 0 0 19-24 30 30 0 0 1-30 14 34 34 0 0 1-34 0 28 28 0 0 1-29-10z" fill="#ffd3e4"/>
       <g fill="none" stroke="#ffb3d1" stroke-width="3" stroke-linecap="round"><path d="M52 54a7 7 0 1 1 9 6"/><path d="M77 44a7 7 0 1 1 9 6"/><path d="M70 72a7 7 0 1 1 9 6"/></g>`
    : `<path d="M40 72c0-14 14-19 32-19 14 0 22-4 32-10l14 20c-6 8-12 12-14 20-3 12-16 14-32 14-20 0-32-8-32-25z" fill="#ffc9b5"/>
       <path d="M41 78c6 9 18 12 32 12 14 0 24-2 32-9-3 13-16 16-33 16-18 0-29-6-31-19z" fill="#ff9d86"/>
       <path d="M40 66q-9-2-10 7" fill="none" stroke="#ffc9b5" stroke-width="7" stroke-linecap="round"/>
       <g fill="#fff"><circle cx="60" cy="58" r="6"/><circle cx="68" cy="54" r="5"/><circle cx="88" cy="56" r="5"/></g>`;
  const eye = fed
    ? '<circle cx="118" cy="50" r="6.5" fill="#fff"/><circle cx="120" cy="50" r="3.6" fill="#2a0a12"/><circle cx="121.3" cy="48.6" r="1.2" fill="#fff"/>'
    : '<path d="M112 52q6 5 12 0" fill="none" stroke="#2a0a12" stroke-width="3" stroke-linecap="round"/>';
  return `<svg class="mini-sheep" viewBox="0 0 160 124" aria-hidden="true"><g ${flip}>
    <g stroke="var(--leg, #2a0a12)" stroke-width="8" stroke-linecap="round"><path d="M54 92v22M68 94v20M84 94v20M96 90v24"/></g>
    ${body}
    <g class="mini-head"><path d="M100 46q-16-3-20 8 12 7 22 2z" fill="#ff9d86"/>
      <path d="M100 40c0-14 12-22 24-19 14 3 20 14 21 27 1 11 1 24-12 25-18 1-33-13-33-33z" fill="#ffb9a0"/>
      <path d="M124 60c8-5 18-6 21-6 1 10-1 18-12 19-7 0-13-5-9-13z" fill="#ffd9ca"/>
      <circle cx="139" cy="59" r="1.9" fill="#2a0a12"/><path d="M129 67q6 2 10-1" fill="none" stroke="#2a0a12" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="113" cy="61" r="4.6" fill="#ff7da0" opacity=".75"/>${eye}
      <path d="M103 34c-9-2-13-14-4-19 8-4 15 4 9 10" fill="none" stroke="#ffc91f" stroke-width="7" stroke-linecap="round"/>
      ${fed ? '<g fill="#fff"><circle cx="110" cy="24" r="9"/><circle cx="121" cy="19" r="10"/><circle cx="131" cy="24" r="8"/></g>' : '<circle cx="124" cy="20" r="6" fill="#fff"/>'}
    </g>
    ${fed ? `<path d="M96 66q12 14 28 9l-2 9q-18 5-31-9z" fill="${c}"/><circle cx="112" cy="84" r="6" fill="${c === '#ffc91f' ? '#e32a1c' : '#ffc91f'}"/>` : ''}
  </g></svg>`;
}

/** 正面羊頭（輪盤指針、標誌） */
export function headSvg() {
  return `<svg viewBox="0 0 120 120" aria-hidden="true">
    <g fill="none" stroke="#ffc91f" stroke-width="13" stroke-linecap="round"><path d="M34 46C12 44 6 20 24 14c14-4 22 12 11 19"/><path d="M86 46c22-2 28-26 10-32-14-4-22 12-11 19"/></g>
    <g fill="#ff9d86"><ellipse cx="18" cy="60" rx="17" ry="9" transform="rotate(-14 18 60)"/><ellipse cx="102" cy="60" rx="17" ry="9" transform="rotate(14 102 60)"/></g>
    <path d="M28 58c0-22 14-32 32-32s32 10 32 32c0 26-12 48-32 48S28 84 28 58z" fill="#ffb9a0"/>
    <ellipse cx="60" cy="86" rx="22" ry="17" fill="#ffd9ca"/>
    <g fill="#fff"><circle cx="42" cy="30" r="13"/><circle cx="78" cy="30" r="13"/><circle cx="60" cy="24" r="17"/><circle cx="60" cy="36" r="10"/></g>
    <circle cx="46" cy="60" r="10" fill="#fff"/><circle cx="74" cy="60" r="10" fill="#fff"/><circle cx="47" cy="61" r="5.6" fill="#2a0a12"/><circle cx="73" cy="61" r="5.6" fill="#2a0a12"/><circle cx="49" cy="58.600" r="1.900" fill="#fff"/><circle cx="75" cy="58.600" r="1.900" fill="#fff"/>
    <g fill="#ff7da0" opacity=".8"><ellipse cx="34" cy="74" rx="6" ry="4"/><ellipse cx="86" cy="74" rx="6" ry="4"/></g>
    <g fill="#2a0a12"><circle cx="54" cy="80" r="2.200"/><circle cx="66" cy="80" r="2.200"/></g><path d="M50 91q10 8 20 0" fill="none" stroke="#2a0a12" stroke-width="3.500" stroke-linecap="round"/>
  </svg>`;
}
