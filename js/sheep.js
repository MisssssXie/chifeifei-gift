/**
 * 首屏 3D 場景：一隻會吃注音的羊。
 *  - 點或拖曳漂浮的注音字 → 飛進嘴裡 → 羊變肥、標題字重跟著變粗
 *  - 吃到極限會打嗝，把字全部噴出來再重新開始
 *  - 進到團內時，羊的胖瘦 = 已出題人數比例
 */
import * as T from './vendor/three.module.min.js';
import { GLYPHS } from './glyphs.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);

/* ---------- 幾何 ---------- */

function parseGlyph(d) {
  const path = new T.ShapePath();
  const re = /([MLQHVZ])([^MLQHVZ]*)/g;
  let m, x = 0, y = 0;
  while ((m = re.exec(d))) {
    const n = (m[2].match(/-?\d+/g) || []).map(Number);
    if (m[1] === 'M') { [x, y] = n; path.moveTo(x, y); }
    else if (m[1] === 'L') for (let i = 0; i < n.length; i += 2) { x = n[i]; y = n[i + 1]; path.lineTo(x, y); }
    else if (m[1] === 'H') { x = n[0]; path.lineTo(x, y); }
    else if (m[1] === 'V') { y = n[0]; path.lineTo(x, y); }
    else if (m[1] === 'Q') for (let i = 0; i < n.length; i += 4) { x = n[i + 2]; y = n[i + 3]; path.quadraticCurveTo(n[i], n[i + 1], x, y); }
  }
  return path.toShapes();
}

/** 以夾角門檻平均法線，讓圓角像糖果一樣滑順，正反面仍保持平整 */
function smoothNormals(geo, maxAngle = 0.95) {
  const p = geo.attributes.position, n = p.count, face = [], map = new Map();
  const a = V(), b = V(), c = V();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const nn = b.clone().sub(a).cross(c.clone().sub(a));
    face.push(nn);
    for (let k = 0; k < 3; k++) {
      const key = `${Math.round(p.getX(i + k))},${Math.round(p.getY(i + k))},${Math.round(p.getZ(i + k))}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(face.length - 1);
    }
  }
  const unit = face.map((f) => f.clone().normalize()), out = new Float32Array(n * 3), cos = Math.cos(maxAngle), s = V();
  for (let i = 0; i < n; i++) {
    const f = (i / 3) | 0;
    const key = `${Math.round(p.getX(i))},${Math.round(p.getY(i))},${Math.round(p.getZ(i))}`;
    s.set(0, 0, 0);
    for (const j of map.get(key)) if (unit[f].dot(unit[j]) > cos) s.add(face[j]);
    s.normalize().toArray(out, i * 3);
  }
  geo.setAttribute('normal', new T.BufferAttribute(out, 3));
}

const geoCache = {};
function glyphGeometry(ch) {
  if (geoCache[ch]) return geoCache[ch];
  let g = new T.ExtrudeGeometry(parseGlyph(GLYPHS[ch]), {
    depth: 90, bevelEnabled: true, bevelThickness: 85, bevelSize: 40, bevelOffset: -22, bevelSegments: 6, curveSegments: 5
  });
  if (g.index) g = g.toNonIndexed();
  smoothNormals(g);
  g.center();
  g.scale(0.001, 0.001, 0.001);
  return (geoCache[ch] = g);
}

function woolBump() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#777'; x.fillRect(0, 0, 256, 256);
  x.lineCap = 'round';
  for (let i = 0; i < 150; i++) {
    const px = Math.random() * 256, py = Math.random() * 256, r = rand(9, 22), s = Math.random() * 6.3;
    x.strokeStyle = Math.random() > 0.45 ? 'rgba(255,255,255,.34)' : 'rgba(20,20,20,.24)';
    x.lineWidth = rand(5, 10);
    x.beginPath(); x.arc(px, py, r, s, s + rand(2, 4.6)); x.stroke();
  }
  x.filter = 'blur(2px)'; x.drawImage(c, 0, 0);
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(2, 1);
  return t;
}

/** 幾塊發光板當攝影棚燈箱，給糖果字乾淨的高光 */
function studioEnv(renderer) {
  const s = new T.Scene();
  s.background = new T.Color('#8a5560');
  const box = (color, k, w, h, x, y, z) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k), side: T.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  box('#fff', 9, 6, 3, -3, 7, 4);
  box('#ffe3ee', 4, 2, 7, 8, 2, 2);
  box('#fff3d0', 3, 2, 7, -8, 1, 1);
  box('#ff6a50', 1.4, 14, 14, 0, -7, 0);
  const pm = new T.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.03);
  pm.dispose();
  return rt.texture;
}

/* ---------- 羊 ---------- */

function buildSheep() {
  const root = new T.Group();       // 位置、縮放
  const squash = new T.Group();     // 擠壓拉伸
  root.add(squash);

  const mat = (color, o = {}) => new T.MeshPhysicalMaterial({ color, roughness: 0.62, envMapIntensity: 0.5, ...o });
  const bump = woolBump();
  const wool = mat('#ffffff', { roughness: 1, bumpMap: bump, bumpScale: 1.7, sheen: 0.6, sheenRoughness: 0.7, sheenColor: new T.Color('#ffd9e6'), envMapIntensity: 0.42 });
  const skin = mat('#ffb9a0');
  const skinHi = mat('#ffd3c2');
  const dark = mat('#2a0a12', { roughness: 0.35 });
  const horn = mat('#ffc91f', { roughness: 0.32, clearcoat: 0.8, envMapIntensity: 0.9 });
  const white = mat('#ffffff', { roughness: 0.16, clearcoat: 1 });
  const sphere = new T.SphereGeometry(1, 40, 28);
  const add = (parent, geo, m, p, s, cast = true) => {
    const o = new T.Mesh(geo, m);
    o.position.set(...p); if (s) o.scale.set(...s);
    o.castShadow = cast; o.receiveShadow = true;
    parent.add(o); return o;
  };

  // 身體毛球：費波那契分佈，每顆自己有彈簧
  const N = 150, puffs = [];
  const mesh = new T.InstancedMesh(new T.SphereGeometry(1, 26, 18), wool, N);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    puffs.push({ d: V(Math.cos(a) * r, y, Math.sin(a) * r), s: rand(0.24, 0.39), k: 0, v: 0, q: new T.Quaternion().setFromEuler(new T.Euler(rand(0, 6), rand(0, 6), rand(0, 6))) });
  }
  squash.add(mesh);
  const core = add(squash, sphere, wool, [0, 0, 0]);

  // 腿
  const legs = [[-0.55, 0.42], [0.55, 0.42], [-0.5, -0.5], [0.5, -0.5]].map(([x, z]) => {
    const g = new T.Group();
    add(g, new T.CapsuleGeometry(0.17, 0.62, 6, 18), skin, [0, -0.3, 0]);
    add(g, new T.CylinderGeometry(0.18, 0.21, 0.22, 24), dark, [0, -0.72, 0]);
    g.userData = { x, z };
    squash.add(g); return g;
  });

  // 頭
  const head = new T.Group();
  squash.add(head);
  add(head, sphere, skin, [0, 0, 0], [0.62, 0.7, 0.56]);
  add(head, sphere, skinHi, [0, -0.3, 0.3], [0.45, 0.33, 0.38]);
  add(head, sphere, dark, [-0.12, -0.17, 0.655], [0.042, 0.03, 0.03], false);
  add(head, sphere, dark, [0.12, -0.17, 0.655], [0.042, 0.03, 0.03], false);
  const blush = mat('#ff7da0', { roughness: 0.9 });
  add(head, sphere, blush, [-0.43, -0.08, 0.36], [0.12, 0.075, 0.06], false);
  add(head, sphere, blush, [0.43, -0.08, 0.36], [0.12, 0.075, 0.06], false);

  const mouth = add(head, sphere, mat('#7a0f22', { roughness: 0.5 }), [0, -0.42, 0.55], [0.2, 0.02, 0.14], false);
  const tongue = add(head, sphere, mat('#ff6f91', { roughness: 0.4 }), [0, -0.5, 0.6], [0.12, 0.02, 0.1], false);

  // 閉嘴時的微笑
  const smile = add(head, new T.TorusGeometry(0.15, 0.021, 10, 30, 2.1), dark, [0, -0.27, 0.69], null, false);
  smile.rotation.set(0.14, 0, Math.PI + 0.52);

  const eyes = [-1, 1].map((s) => {
    const g = new T.Group();
    g.position.set(s * 0.235, 0.14, 0.44);
    add(g, sphere, white, [0, 0, 0], [0.185, 0.205, 0.15], false);
    const pupil = add(g, sphere, dark, [0, 0, 0.1], [0.1, 0.115, 0.075], false);
    const glint = add(pupil, sphere, new T.MeshBasicMaterial({ color: '#fff' }), [0.35, 0.42, 0.85], [0.26, 0.26, 0.2], false);
    glint.receiveShadow = false;
    head.add(g);
    return { g, pupil };
  });

  const ears = [-1, 1].map((s) => {
    const g = new T.Group();
    g.position.set(s * 0.5, 0.12, -0.02);
    add(g, sphere, skin, [s * 0.3, 0, 0], [0.33, 0.15, 0.1]);
    add(g, sphere, blush, [s * 0.32, 0, 0.055], [0.22, 0.085, 0.06], false);
    head.add(g); return { g, s };
  });

  // 羊角：錐狀螺旋
  for (const s of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, a = 1.35 + t * 5.4, r = 0.36 * (1 - t * 0.62);
      pts.push(V(s * (0.6 + Math.cos(a) * -r + t * 0.16), 0.42 + Math.sin(a) * r, -0.1 + t * 0.26));
    }
    const curve = new T.CatmullRomCurve3(pts), seg = 90, rad = 18;
    const g = new T.TubeGeometry(curve, seg, 0.15, rad), p = g.attributes.position, c = V();
    for (let i = 0; i <= seg; i++) {
      curve.getPointAt(i / seg, c);
      const k = (1 - (i / seg) * 0.72) * (1 + 0.07 * Math.sin(i * 1.4));
      for (let j = 0; j <= rad; j++) {
        const q = i * (rad + 1) + j;
        p.setXYZ(q, c.x + (p.getX(q) - c.x) * k, c.y + (p.getY(q) - c.y) * k, c.z + (p.getZ(q) - c.z) * k);
      }
    }
    g.computeVertexNormals();
    add(head, g, horn, [0, 0, 0]);
    const e = curve.getPointAt(1);
    add(head, sphere, horn, e.toArray(), [0.045, 0.045, 0.045]);
  }

  // 瀏海
  [[0, 0.62, 0.2, 0.3], [-0.27, 0.56, 0.16, 0.25], [0.27, 0.56, 0.16, 0.25], [-0.13, 0.76, 0.02, 0.27], [0.15, 0.75, 0.02, 0.26], [0, 0.55, -0.16, 0.36], [-0.12, 0.45, 0.38, 0.17], [0.13, 0.47, 0.37, 0.18]]
    .forEach(([x, y, z, s]) => add(head, sphere, wool, [x, y, z], [s, s, s]));

  // 鈴鐺
  const bell = new T.Group();
  head.add(bell);
  bell.position.set(0, -0.78, 0.36);
  add(bell, sphere, horn, [0, -0.12, 0], [0.2, 0.2, 0.2]);
  add(bell, new T.TorusGeometry(0.2, 0.028, 10, 40), horn, [0, -0.12, 0]).rotation.x = Math.PI / 2;
  add(bell, sphere, dark, [0, -0.23, 0.15], [0.05, 0.05, 0.05], false);

  return { root, squash, mesh, puffs, core, legs, head, mouth, smile, tongue, eyes, ears, bell };
}

/* ---------- 場景 ---------- */

const COLORS = ['#ffc91f', '#ff8fc3', '#ffffff', '#ffc91f', '#2a0a12', '#ff8fc3'];
const SYMBOLS = Object.keys(GLYPHS).filter((c) => !'ㄧㄦㄩ'.includes(c));
// 漂浮位置（以畫面寬高比例計，中心為 0），避開正中央的羊
const HOMES = [
  [-0.38, 0.23, 0.6], [0.38, 0.24, 0.4], [-0.24, 0.0, 1.2], [0.25, 0.05, 1], [-0.42, 0.02, -0.2], [0.42, 0.03, 0],
  [-0.15, 0.26, -0.6], [0.16, 0.27, -0.4], [0.3, -0.13, 0.8]
];

const HOMES_SMALL = [
  [-0.34, 0.2, 0.4], [0.35, 0.19, 0.4], [-0.36, -0.2, 0.3], [0.37, -0.18, 0.3], [0.03, 0.215, -1.4], [-0.4, 0.07, -1.2], [0.41, 0.06, -1.2]
];

export function createSheepScene(canvas, { onFeed, onFat, onBurp, onContext, reduced = false } = {}) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.NoToneMapping;

  const scene = new T.Scene();
  scene.environment = studioEnv(renderer);
  const cam = new T.PerspectiveCamera(26, 1, 0.1, 60);

  const sky = new T.HemisphereLight('#fff7fa', '#ff7d8e', 1.5);
  scene.add(sky);
  const sun = new T.DirectionalLight('#fff6e8', 2.1);
  sun.position.set(-3.4, 6.5, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(innerWidth < 720 ? 1024 : 1536);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
  sun.shadow.radius = 7; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  scene.add(sun);

  const floorMat = new T.ShadowMaterial({ color: '#5a0614', opacity: 0.34 });
  const floor = new T.Mesh(new T.PlaneGeometry(60, 60), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(floor);

  const sheep = buildSheep();
  scene.add(sheep.root);

  const mats = Object.fromEntries([...new Set(COLORS)].map((c) => [c, new T.MeshPhysicalMaterial({ color: c, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.75 })]));
  const letters = [];
  const view = { w: 1, h: 1, W: 1, H: 1, scale: 1, small: false };

  let base = 0.12, extra = 0, fat = 0, fatV = 0, squ = 0, squV = -2.4, jump = 0, jumpV = 0, spin = 0, spinV = 0;
  let mouthT = 0, mouthO = 0, chew = 0, blink = 2, burping = 0, eaten = 0, t = 0, intro = 0;
  const gaze = V(), gazeT = V(), pointer = { x: 0, y: 0, active: 0 };
  const m4 = new T.Matrix4(), pos = V(), scl = V(), mouthW = V(), ray = new T.Raycaster(), ndc = new T.Vector2();

  function dress(l) {
    l.mesh.geometry = glyphGeometry(SYMBOLS[(Math.random() * SYMBOLS.length) | 0]);
    l.mesh.material = mats[l.color];
  }
  function home(l) {
    const [x, y, z] = (view.small ? HOMES_SMALL[l.i] : null) || HOMES[l.i];
    const low = view.small && y < -0.1;
    l.home.set(x * view.W, (low ? view.foot - 0.5 + 0.075 : y) * view.H + cam.position.y, z);
  }
  function setCount(n) {
    while (letters.length < n) {
      const i = letters.length;
      const l = { i, home: V(), v: V(), r: V(rand(-0.3, 0.3), rand(-0.4, 0.4), rand(-0.35, 0.35)), color: COLORS[i % COLORS.length], state: 'float', time: 0, ph: rand(0, 9), size: rand(0.85, 1.15), mesh: new T.Mesh() };
      dress(l); scene.add(l.mesh); letters.push(l); home(l);
      l.mesh.position.copy(l.home); l.mesh.position.y += view.H * 0.9 + i * 0.5;
    }
    while (letters.length > n) scene.remove(letters.pop().mesh);
  }

  let quality = 1;
  function resize() {
    const r = canvas.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    view.w = r.width; view.h = r.height; view.small = r.width < 720;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, view.small ? 2 : 1.75) * quality);
    renderer.setSize(r.width, r.height, false);
    cam.aspect = r.width / r.height;
    cam.position.set(0, 1.1, 12); cam.lookAt(0, 1.1, 0);
    cam.updateProjectionMatrix();
    view.H = 2 * Math.tan((cam.fov * Math.PI) / 360) * 12;
    view.W = view.H * cam.aspect;
    // 羊高約 3.6 單位：桌機佔高 60%，手機受寬度限制
    // 手機：腳底留給標題與按鈕（約 205px），頭頂最多蓋到大標題一點點
    const wide = r.width > r.height;
    view.small = r.width < 720 && !wide;
    view.foot = view.small ? 205 / r.height : wide && r.height < 480 ? 0.05 : 0.075;
    const tall = view.small ? (r.height - 355) / r.height : wide && r.height < 480 ? 0.78 : 0.6;
    view.scale = Math.min((view.H * tall) / 3.6, (view.W * 0.76) / 3.1);
    floor.position.y = 1.1 - view.H / 2 + view.H * view.foot;
    sheep.root.position.y = floor.position.y;
    sheep.root.scale.setScalar(view.scale);
    setCount(view.small ? 7 : HOMES.length);
    letters.forEach(home);
  }

  const toWorld = (x, y, z) => {
    ndc.set((x / view.w) * 2 - 1, -(y / view.h) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    const k = (z - ray.ray.origin.z) / ray.ray.direction.z;
    return ray.ray.origin.clone().addScaledVector(ray.ray.direction, k);
  };
  function pick(x, y, slack = 0) {
    let best = null, bd = (view.small ? 46 : 58) + slack;
    for (const l of letters) {
      if (l.state !== 'float') continue;
      pos.copy(l.mesh.position).project(cam);
      const d = Math.hypot((pos.x * 0.5 + 0.5) * view.w - x, (-pos.y * 0.5 + 0.5) * view.h - y);
      if (d < bd) { bd = d; best = l; }
    }
    return best;
  }
  function eat(l) {
    if (!l || l.state === 'fly' || burping > 0) return;
    l.state = 'fly'; l.time = 0; l.from = l.mesh.position.clone(); mouthT = 1;
  }
  function swallow(l) {
    l.state = 'gone'; l.time = 0; l.mesh.visible = false;
    eaten++; extra = Math.min(1 - base, extra + 0.095);
    squV -= 3.6; chew = 0.7; mouthT = 0;
    sheep.puffs.forEach((p) => { p.v += rand(0.6, 2.6) * (0.5 + p.d.z * 0.5); });
    onFeed?.(eaten);
    if (base + extra >= 0.995) { burping = 1.5; }
  }
  function burp() {
    mouthT = 1; jumpV = reduced ? 0 : 5.2; spinV = reduced ? 0 : 1; extra = 0;
    setTimeout(() => { mouthT = 0; }, 750);
    letters.forEach((l) => {
      l.state = 'float'; l.time = 3; l.mesh.visible = true; dress(l);
      l.mesh.position.copy(mouthW); l.mesh.scale.setScalar(0.1);
      l.v.set(rand(-11, 11), rand(3, 12), rand(1, 6));
    });
    onBurp?.(eaten); eaten = 0;
  }

  /* --- 輸入 --- */
  let drag = null, hot = null; // hot：滑鼠正指著的字，會停下來等人點
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const onMove = (e) => {
    const [x, y] = local(e);
    pointer.x = x; pointer.y = y; pointer.active = 3;
    if (drag) {
      drag.moved = Math.max(drag.moved, Math.hypot(x - drag.x0, y - drag.y0));
      const p = toWorld(x, y, 1.8);
      drag.l.v.copy(p).sub(drag.l.target || p).multiplyScalar(18);
      drag.l.target = p;
      mouthT = p.distanceTo(mouthW) < 1.7 * view.scale ? 1 : 0.15;
    } else if (e.pointerType === 'mouse') {
      hot = e.target === canvas ? pick(x, y) : null;
      canvas.style.cursor = hot ? 'grab' : '';
    }
  };
  const onDown = (e) => {
    const [x, y] = local(e), l = hot?.state === 'float' ? hot : pick(x, y, 14);
    hot = null;
    if (l) { drag = { l, x0: x, y0: y, moved: 0 }; l.state = 'drag'; l.target = toWorld(x, y, 1.8); canvas.style.cursor = 'grabbing'; return; }
    pos.set(0, 1.5, 0).applyMatrix4(sheep.root.matrixWorld).project(cam);
    if (Math.hypot((pos.x * 0.5 + 0.5) * view.w - x, (-pos.y * 0.5 + 0.5) * view.h - y) < view.h * 0.2) poke();
  };
  const onUp = () => {
    if (!drag) return;
    const { l, moved } = drag; drag = null; canvas.style.cursor = '';
    l.state = 'float'; l.time = 3; mouthT = 0;
    if (moved < 8 || l.mesh.position.distanceTo(mouthW) < 1.7 * view.scale) eat(l);
    else l.v.clampLength(0, 16);
  };
  function poke() { squV -= 2.6; if (!reduced) jumpV = Math.max(jumpV, 2.6); sheep.puffs.forEach((p) => { p.v += rand(0.4, 1.6); }); }
  addEventListener('pointermove', onMove, { passive: true });
  canvas.addEventListener('pointerdown', onDown);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
  // 觸控：碰到字才攔截捲動，其他地方照常滑頁
  canvas.addEventListener('touchstart', (e) => {
    const [x, y] = local(e.touches[0]);
    if (drag || pick(x, y)) e.preventDefault();
  }, { passive: false });

  /* --- 每幀 --- */
  function step(dt) {
    t += dt; intro = Math.min(1, intro + dt * 0.9);
    pointer.active -= dt;

    const target = clamp(base + extra, 0, 1);
    fatV += ((target - fat) * 70 - fatV * 9) * dt; fat += fatV * dt;
    squV += (-squ * 130 - squV * 9) * dt; squ += squV * dt;
    jumpV -= 15 * dt; jump += jumpV * dt;
    if (jump < 0) { if (jumpV < -1.5) squV -= Math.abs(jumpV) * 0.75; jump = 0; jumpV = 0; }
    if (spinV) { spin += dt * 7.6; if (spin >= Math.PI * 2) { spin = 0; spinV = 0; } }
    if (burping > 0) { burping -= dt; squ += Math.sin(t * 60) * 0.004; if (burping <= 0) burp(); }

    const breathe = reduced ? 0 : Math.sin(t * 1.9) * 0.012;
    const s = clamp(squ * 0.3 + breathe, -0.3, 0.3);
    sheep.squash.scale.set(1 - s * 0.6, 1 + s, 1 - s * 0.6);
    sheep.squash.position.y = jump;
    sheep.squash.rotation.y = spin + gaze.x * 0.1;

    // 身體
    const bw = 0.82 + fat * 0.52, bh = 0.74 + fat * 0.42, bd = 0.82 + fat * 0.4, cy = 0.62 + bh + 0.06;
    sheep.puffs.forEach((p, i) => {
      p.v += (-p.k * 150 - p.v * 7) * dt; p.k += p.v * dt;
      const k = 1 + p.k * 0.5;
      pos.set(p.d.x * bw * k, cy + p.d.y * bh * k, p.d.z * bd * k - 0.1);
      const r = p.s * (0.86 + fat * 0.36) * (1 + p.k * 0.4);
      m4.compose(pos, p.q, scl.set(r, r, r));
      sheep.mesh.setMatrixAt(i, m4);
    });
    sheep.mesh.instanceMatrix.needsUpdate = true;
    sheep.core.position.set(0, cy, -0.1); sheep.core.scale.set(bw * 1.02, bh * 1.02, bd * 1.02);
    sheep.legs.forEach((g) => g.position.set(g.userData.x * (0.9 + fat * 0.4), 0.86, g.userData.z * (0.9 + fat * 0.3)));

    // 頭與視線
    let look = null;
    if (drag) look = drag.l.mesh.position;
    else { const f = letters.find((l) => l.state === 'fly'); if (f) look = f.mesh.position; else if (pointer.active > 0) look = toWorld(pointer.x, pointer.y, 4); }
    if (look) gazeT.set(clamp((look.x - mouthW.x) / 3.4, -1, 1), clamp((look.y - mouthW.y - 0.4) / 2.6, -1, 1), 0);
    else if (!reduced) gazeT.set(Math.sin(t * 0.55) * 0.55, Math.sin(t * 0.83) * 0.25, 0);
    gaze.lerp(gazeT, 1 - Math.exp(-dt * 6.5));
    chew = Math.max(0, chew - dt);
    const cw = chew > 0 ? Math.sin(chew * 34) : 0;
    sheep.head.position.set(gaze.x * 0.1, cy + 0.42 + bh * 0.28 + cw * 0.025, bd + 0.3);
    sheep.head.rotation.set(-gaze.y * 0.38 + 0.02, gaze.x * 0.62, gaze.x * -0.08 + cw * 0.03);
    mouthO = lerp(mouthO, Math.max(mouthT, chew > 0 ? 0.18 + cw * 0.14 : 0), 1 - Math.exp(-dt * 20));
    sheep.mouth.scale.set(0.17 + mouthO * 0.08, 0.018 + mouthO * 0.23, 0.14);
    sheep.smile.visible = mouthO < 0.09; sheep.mouth.visible = sheep.tongue.visible = !sheep.smile.visible;
    sheep.mouth.position.set(0, -0.42 - mouthO * 0.09, 0.56);
    sheep.tongue.scale.set(0.02 + mouthO * 0.12, 0.01 + mouthO * 0.07, 0.06 + mouthO * 0.06);
    sheep.tongue.position.set(0, -0.44 - mouthO * 0.2, 0.6 + mouthO * 0.03);
    sheep.bell.position.y = -0.78 - mouthO * 0.12; sheep.bell.rotation.z = Math.sin(t * 3) * 0.08 + squV * 0.06;
    blink -= dt; if (blink < 0) blink = rand(2, 5);
    const lid = blink < 0.13 || burping > 0 ? 0.12 : 1;
    sheep.eyes.forEach(({ g, pupil }) => {
      g.scale.y = lerp(g.scale.y, lid, 0.5);
      pupil.position.set(gaze.x * 0.07, gaze.y * 0.075, 0.1);
      const k = 1 + mouthO * 0.18; pupil.scale.set(0.1 * k, 0.115 * k, 0.075);
    });
    sheep.ears.forEach(({ g, s: sd }) => { g.rotation.z = sd * (-0.3 + squ * 1.4 + (reduced ? 0 : Math.sin(t * 2.2 + sd) * 0.05)); });
    sheep.root.updateMatrixWorld(true);
    mouthW.set(0, -0.48, 0.7).applyMatrix4(sheep.head.matrixWorld);

    // 注音字
    const size = (view.small ? 0.74 : 1.02) * clamp(view.scale, 0.72, 1.15);
    const pw = pointer.active > 0 && !drag ? toWorld(pointer.x, pointer.y, 1) : null;
    letters.forEach((l) => {
      const p = l.mesh.position; l.time += dt;
      const amp = reduced ? 0 : 1;
      if (l.state === 'float' && l === hot) {
        l.v.multiplyScalar(Math.exp(-dt * 14)); p.addScaledVector(l.v, dt);
        l.mesh.scale.setScalar(lerp(l.mesh.scale.x, size * l.size * 1.1, 1 - Math.exp(-dt * 10)));
      } else if (l.state === 'float') {
        pos.copy(l.home);
        pos.x += Math.sin(t * 0.5 + l.ph) * 0.22 * amp; pos.y += Math.sin(t * 0.8 + l.ph * 2) * 0.16 * amp;
        l.v.addScaledVector(pos.sub(p), 9 * dt);
        if (pw && !view.small) {
          const dx = p.x - pw.x, dy = p.y - pw.y, d = Math.hypot(dx, dy);
          if (d < 1.5 && d > 0.55) { l.v.x += (dx / d) * (1.5 - d) * 7 * dt; l.v.y += (dy / d) * (1.5 - d) * 7 * dt; }
        }
        // 剛落下時阻尼大，才不會衝過頭蓋到文字
        l.v.multiplyScalar(Math.exp(-dt * (l.time < 2.5 ? 6 : 2.8)));
        p.addScaledVector(l.v, dt);
        l.mesh.rotation.set(l.r.x + Math.sin(t * 0.7 + l.ph) * 0.16 * amp - l.v.y * 0.05, l.r.y + Math.sin(t * 0.6 + l.ph) * 0.3 * amp + l.v.x * 0.08, l.r.z + Math.sin(t * 0.5 + l.ph) * 0.12 * amp);
        l.mesh.scale.setScalar(lerp(l.mesh.scale.x, size * l.size, 1 - Math.exp(-dt * 6)));
      } else if (l.state === 'drag') {
        p.lerp(l.target, 1 - Math.exp(-dt * 22));
        l.mesh.rotation.y += dt * 2; l.mesh.scale.setScalar(size * l.size * 1.12);
      } else if (l.state === 'fly') {
        const k = Math.min(1, l.time / 0.52), e = k * k * (3 - 2 * k);
        p.lerpVectors(l.from, mouthW, e); p.y += Math.sin(k * Math.PI) * 0.9; p.z += Math.sin(k * Math.PI) * 1.1;
        l.mesh.rotation.z += dt * 9; l.mesh.rotation.x += dt * 5;
        l.mesh.scale.setScalar(size * l.size * (1 - e * 0.68));
        mouthT = 1;
        if (k >= 1) swallow(l);
      } else if (l.time > 1.1) {
        l.state = 'float'; l.time = 0; dress(l); l.mesh.visible = true; l.v.set(0, 0, 0);
        p.copy(l.home); p.y = cam.position.y + view.H * 0.72; l.mesh.scale.setScalar(size * 0.4);
      }
    });
    onFat?.(clamp(fat, 0, 1.12) * intro);
  }

  let raf = 0, last = 0, running = false, wanted = false, lost = false, slow = 16, tuned = 0;
  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    // 較舊的手機跟不上時自動降解析度，保持順暢
    slow = slow * 0.97 + (now - last) * 0.03;
    if (slow > 30 && quality > 0.5 && now - tuned > 1500) { quality *= 0.75; tuned = now; slow = 16; resize(); }
    let dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    // 低幀率時拆成小步，彈簧才不會爆掉
    const n = Math.ceil(dt / 0.017); for (let i = 0; i < n; i++) step(dt / n);
    renderer.render(scene, cam);
  }
  const halt = () => { running = false; cancelAnimationFrame(raf); };
  const api = {
    play() { wanted = true; if (!running && !lost) { running = true; last = tuned = performance.now(); slow = 16; raf = requestAnimationFrame(frame); } },
    pause() { wanted = false; halt(); },
    setBase(v) { base = clamp(v, 0, 0.9); extra = 0; },
    setMood(night, shadow) {
      sky.intensity = night ? 0.85 : 1.5; sun.intensity = night ? 1.95 : 2.1;
      sky.groundColor.set(night ? '#6a6fe0' : '#ff7d8e');
      scene.environmentIntensity = night ? 0.72 : 1;
      floorMat.color.set(night ? '#04061c' : shadow); floorMat.opacity = night ? 0.5 : 0.34;
      // 深色底上看不到墨色的字，改成紅色
      mats['#2a0a12'].color.set(night ? '#ff4a38' : '#2a0a12');
    },
    feed() { eat(letters.filter((l) => l.state === 'float').sort((a, b) => a.mesh.position.distanceTo(mouthW) - b.mesh.position.distanceTo(mouthW))[0]); },
    cheer() { jumpV = reduced ? 0 : 4; squV -= 2; },
    resize
  };
  resize();
  new ResizeObserver(resize).observe(canvas.parentElement);
  // 手機切到背景時系統可能收回繪圖資源：先換平面羊，復原後重建環境光再接著跑
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; halt(); onContext?.(false); });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false; scene.environment = studioEnv(renderer); resize(); onContext?.(true);
    if (wanted) api.play();
  });
  return api;
}
