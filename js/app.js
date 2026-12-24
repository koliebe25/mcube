import * as THREE from '../vendor/three.module.js';
const G = globalThis.Geo, { Maze, Ball, axis } = globalThis.MazeKit, $ = id => document.getElementById(id), body = document.body;
const COLORS = ['#ff6b57', '#36c9a0', '#8b6cf0', '#3fa9f5', '#ff8fc0', '#9ad13c'];
const LEVELS = [['첫 구르기', 2, 1], ['모서리 넘기', 3, 2], ['빙글 골목', 3, 3], ['여섯 마을', 4, 5], ['깊은 골목', 4, 4], ['큐브 박사', 5, 6]];
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('cube.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('cube.' + k, JSON.stringify(v)); } catch { /* 저장이 막힌 브라우저에서도 놀 수는 있다 */ } } };

// ---------- 화면 ----------
let mode = store.get('mode', '3d'), level = 0, screen = 'home';
const show = s => { screen = s; body.dataset.screen = s; body.classList.toggle('ar', (s === 'play' && mode === 'ar') || s === 'setup'); layout(); };
function ask(title, text, yes, no) { return new Promise(r => { $('sheetT').textContent = title; $('sheetP').textContent = text; $('sheetA').textContent = yes; $('sheetB').textContent = no || ''; $('sheetB').hidden = !no; $('sheet').hidden = false; $('sheetA').onclick = () => { $('sheet').hidden = true; r(true); }; $('sheetB').onclick = () => { $('sheet').hidden = true; r(false); }; $('sheetA').focus(); }); }
const hint = t => { $('hint').hidden = !t; if (t && $('hint').textContent !== t) $('hint').textContent = t; };

// ---------- 소리 ----------
let ac, muted = store.get('muted', false);
const tone = (f, at = 0, len = 0.16, vol = 0.12, type = 'triangle') => { if (muted || !ac) return; const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len); };
addEventListener('pointerdown', () => { try { ac ||= new AudioContext(); ac.resume(); } catch { /* 소리 없이 진행 */ } });
const muteLabel = () => { $('mute').textContent = muted ? '소리 끔' : '소리 켬'; }; $('mute').onclick = () => { muted = !muted; store.set('muted', muted); muteLabel(); }; muteLabel();

// ---------- 3D 장면 ----------
const gl = new THREE.WebGLRenderer({ canvas: $('gl'), alpha: true, antialias: true }); gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50), cube = new THREE.Group(); cube.matrixAutoUpdate = false; scene.add(cube);
scene.add(new THREE.HemisphereLight('#ffffff', '#b9a98c', 2)); const sun = new THREE.DirectionalLight('#fff6e0', 2.4); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.normalBias = 0.01;
Object.assign(sun.shadow.camera, { left: -1.2, right: 1.2, top: 1.2, bottom: -1.2, near: 0.1, far: 8 }); scene.add(sun, sun.target);
const V = a => new THREE.Vector3(...a), box = new THREE.BoxGeometry(1, 1, 1);
let game = null, pieces = null;
function faceTexture(f, n) {
  const c = document.createElement('canvas'), s = 64; c.width = c.height = n * s; const x = c.getContext('2d'); x.fillStyle = COLORS[f]; x.fillRect(0, 0, n * s, n * s);
  x.fillStyle = '#ffffff24'; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if ((i + j) % 2) x.fillRect(i * s, j * s, s, s);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function facePlane(f, size, lift, mat) { // 면 f 위에 놓인 정사각형
  const F = G.FACES[f], g = new THREE.BufferGeometry(), p = [], h = size / 2;
  for (const [a, b] of [[-h, -h], [h, -h], [h, h], [-h, h]]) p.push(...[0, 1, 2].map(i => (0.5 + lift) * F.n[i] + a * F.u[i] + b * F.v[i]));
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute([...F.n, ...F.n, ...F.n, ...F.n], 3));
  g.setIndex([0, 2, 1, 0, 3, 2]); return new THREE.Mesh(g, mat);
}
const onFace = (obj, c, m, lift) => { const f = m.face(c), F = G.FACES[f], [x, y] = m.center(c); obj.position.set(...[0, 1, 2].map(i => (0.5 + lift) * F.n[i] + x * F.u[i] + y * F.v[i])); obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V(F.n)); };
const starShape = (() => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.45 : 1, a = i * Math.PI / 5; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r); } s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 }).center(); })();
const ballTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#1d2340'; x.fillRect(0, 0, 128, 64); x.fillStyle = '#ffc531'; x.fillRect(0, 26, 128, 12); x.fillStyle = '#fff'; for (const [a, b] of [[20, 12], [84, 12], [52, 52], [116, 52]]) { x.beginPath(); x.arc(a, b, 5, 0, 7); x.fill(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();

function clearCube() { cube.traverse(o => { if (o.isMesh && o.geometry !== box && o.geometry !== starShape) o.geometry.dispose(); if (o.material) { if (o.material.map && o.material.map !== ballTex) o.material.map.dispose(); o.material.dispose(); } }); cube.clear(); pieces = null; }
function buildMaze(m) {
  clearCube(); const n = m.n, s = 1 / n, w = 0.09 * s, h = 0.36 * s, std = (color, o) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...o });
  for (let f = 0; f < 6; f++) { const p = facePlane(f, 1, 0, new THREE.MeshStandardMaterial({ map: faceTexture(f, n), roughness: 0.8 })); p.receiveShadow = true; cube.add(p); }
  const boxes = [];
  for (let c = 0; c < m.open.length; c++) { const f = m.face(c), F = G.FACES[f], [x, y] = m.center(c);
    for (let d = 0; d < 4; d++) { if (m.open[c][d]) continue; const o = m.nb[c][d], rim = m.face(o) !== f; if (!rim && o < c) continue;
      const a = axis(f, d), b = axis(f, (d + 1) % 4), lo = -w, hi = rim ? h : w, mid = s / 2 + (lo + hi) / 2; // 모서리 벽은 바깥으로 이어 붙여 각을 맞춘다
      const p = [0, 1, 2].map(i => (0.5 + h / 2) * F.n[i] + x * F.u[i] + y * F.v[i] + mid * a[i]), k = [0, 1, 2].map(i => Math.abs(h * F.n[i]) + Math.abs((hi - lo) * a[i]) + Math.abs((s + 2 * w) * b[i])); boxes.push([p, k]); } }
  const walls = new THREE.InstancedMesh(box, std('#fff4dc'), boxes.length), M = new THREE.Matrix4(); boxes.forEach(([p, k], i) => walls.setMatrixAt(i, M.compose(V(p), new THREE.Quaternion(), V(k)))); walls.castShadow = walls.receiveShadow = true; cube.add(walls);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.27 * s, 32, 20), std('#ffffff', { map: ballTex, roughness: 0.25 })); ball.castShadow = true; cube.add(ball);
  const stars = m.stars.map(c => { const g = new THREE.Group(), q = new THREE.Mesh(starShape, std('#ffd21f', { emissive: '#a86b00', emissiveIntensity: 0.5 })); q.scale.setScalar(0.25 * s); q.castShadow = true; g.add(q); onFace(g, c, m, 0.3 * s); cube.add(g); return g; });
  const goal = new THREE.Group(), hole = new THREE.Mesh(new THREE.CircleGeometry(0.33 * s, 32), new THREE.MeshBasicMaterial({ color: '#1d2340' })), ring = new THREE.Mesh(new THREE.TorusGeometry(0.33 * s, 0.045 * s, 10, 36), std('#ffffff')), pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025 * s, 0.025 * s, 0.95 * s), std('#ffffff'));
  hole.position.z = 0.012 * s; pole.rotation.x = Math.PI / 2; pole.position.set(0.24 * s, 0.24 * s, 0.47 * s);
  const fs = new THREE.Shape(); fs.moveTo(0, 0); fs.lineTo(-0.42 * s, -0.14 * s); fs.lineTo(0, -0.28 * s); const flag = new THREE.Mesh(new THREE.ShapeGeometry(fs), std('#ff2f1f', { side: THREE.DoubleSide })); flag.rotation.x = Math.PI / 2; flag.position.set(0.24 * s, 0.24 * s, 0.93 * s);
  goal.add(hole, ring, pole, flag); onFace(goal, m.goal, m, 0); cube.add(goal); pieces = { ball, stars, goal, shown: null };
}
// 큐브 등록 중에 보여 주는 틀: 아는 면은 색으로 덮인다
function buildScan() {
  clearCube(); const faces = COLORS.map((c, f) => { const m = facePlane(f, 0.94, 0.01, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.55 })); m.visible = false; cube.add(m); return m; });
  cube.add(new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: '#ffc531' }))); pieces = { scan: faces };
}

function newGame(i) { level = i; const m = new Maze(LEVELS[i][1], LEVELS[i][2]); buildMaze(m); game = { m, ball: new Ball(m), got: [false, false, false], time: 0, done: false }; $('name').textContent = `${i + 1}단계`; hud(); view3D.reset(m); }
const hud = () => { const n = game.got.filter(Boolean).length; $('stars').textContent = '★'.repeat(n) + '☆'.repeat(3 - n); $('stars').setAttribute('aria-label', `별 ${n}개`); };
const setPose = p => { const { R, t } = p; cube.matrix.set(R[0], R[1], R[2], t[0], -R[3], -R[4], -R[5], -t[1], -R[6], -R[7], -R[8], -t[2], 0, 0, 0, 1); cube.matrixWorldNeedsUpdate = true; sun.position.set(t[0] - 1.1, -t[1] + 2, -t[2] + 2.4); sun.target.position.set(t[0], -t[1], -t[2]); };
const spin = new THREE.Quaternion();
function advance(pose, dt) { // 게임 시간을 dt만큼 진행
  const g = game; if (!g || g.done) return; const b = g.ball, from = V(b.position()), f0 = b.f; g.time += dt; b.step(pose.R, dt);
  const to = V(b.position()), mv = to.clone().sub(from), len = mv.length(); if (len > 1e-6) { spin.setFromAxisAngle(V(G.FACES[f0].n).cross(mv).normalize(), len / b.r); pieces.ball.quaternion.premultiply(spin); }
  pieces.shown = pieces.shown ? pieces.shown.lerp(to, 1 - Math.exp(-dt * 28)) : to; pieces.ball.position.copy(pieces.shown);
  if (b.hit) { tone(150 + 60 * b.hit, 0, 0.06, Math.min(0.1, b.hit * 0.12), 'sine'); b.hit = 0; }
  const near = c => b.f === g.m.face(c) && Math.hypot(b.x - g.m.center(c)[0], b.y - g.m.center(c)[1]) < 0.36 / g.m.n;
  g.m.stars.forEach((c, i) => { pieces.stars[i].children[0].rotation.y += dt * 2.2; if (!g.got[i] && near(c)) { g.got[i] = true; pieces.stars[i].visible = false; hud(); tone(784); tone(1175, 0.09); navigator.vibrate?.(30); } });
  if (near(g.m.goal)) win();
}
async function win() {
  const g = game, n = g.got.filter(Boolean).length; g.done = true; [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.3)); navigator.vibrate?.([40, 60, 80]);
  const best = store.get('best', {}), old = best[level]; if (!old || n > old.n || (n === old.n && g.time < old.t)) { best[level] = { n, t: g.time }; store.set('best', best); }
  const last = level === LEVELS.length - 1, msg = n === 3 ? '별을 모두 모았어요.' : `별 ${3 - n}개가 아직 큐브 어딘가에 있어요.`;
  const next = await ask('도착!', `${'★'.repeat(n)}${'☆'.repeat(3 - n)}  ${g.time.toFixed(1)}초\n${msg}`, last ? '단계 고르기' : '다음 단계', '한 번 더');
  if (screen !== 'play') return; if (!next) newGame(level); else if (last) openLevels(); else newGame(level + 1);
}

// ---------- 화면 크기 ----------
const view = { w: 1, h: 1, ar: null };
function layout() {
  const W = innerWidth, H = innerHeight, ar = body.classList.contains('ar') && view.ar; let w = W, h = H; if (ar) { const k = Math.max(W / ar[0], H / ar[1]); w = ar[0] * k; h = ar[1] * k; }
  view.w = w; view.h = h; $('view').style.width = w + 'px'; $('view').style.height = h + 'px'; gl.setPixelRatio(Math.min(devicePixelRatio, 2)); gl.setSize(w, h, false); if (!ar) view3D.fit();
}
const setLens = fRatio => { camera.aspect = view.w / view.h; camera.fov = 2 * Math.atan(view.h / 2 / (fRatio * Math.max(view.w, view.h))) * 180 / Math.PI; camera.updateProjectionMatrix(); };
addEventListener('resize', layout);

// ---------- 3D 모드: 손가락으로 큐브 돌리기 ----------
const view3D = { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 4], roll: 0,
  fit() { this.f = 1.3; const px = Math.min(view.w * (screen === 'home' ? 0.8 : 0.9), view.h * (screen === 'home' ? 0.5 : 0.72)); this.t = [0, screen === 'home' ? -0.06 : 0.02, this.f * Math.max(view.w, view.h) * 1.62 / px]; setLens(this.f); },
  reset(m) { const f = m.face(m.start), F = G.FACES[f]; this.R = G.mulM(G.expSO3([-0.35, 0.4, 0]), [...F.u, ...F.v, ...F.n.map(x => -x)]); },
  turn(w) { this.R = G.orthonormalize(G.mulM(G.expSO3(w), this.R)); } };
const touches = new Map();
$('gl').addEventListener('pointerdown', e => { if (screen !== 'play' || mode !== '3d') return; $('gl').setPointerCapture(e.pointerId); const r = Math.hypot(e.clientX - innerWidth / 2, e.clientY - innerHeight / 2); touches.set(e.pointerId, { x: e.clientX, y: e.clientY, rim: r > 0.46 * Math.min(innerWidth, innerHeight * 0.72) }); });
$('gl').addEventListener('pointermove', e => {
  const p = touches.get(e.pointerId); if (!p) return; const x = e.clientX, y = e.clientY, cx = innerWidth / 2, cy = innerHeight / 2, k = 2.6 / Math.min(innerWidth, innerHeight);
  const twist = (ax, ay) => { const a = Math.atan2(y - ay, x - ax) - Math.atan2(p.y - ay, p.x - ax); view3D.turn([0, 0, Math.atan2(Math.sin(a), Math.cos(a))]); };
  if (touches.size === 2) { const o = [...touches].find(([id]) => id !== e.pointerId)[1]; twist(o.x, o.y); } else if (p.rim) twist(cx, cy); else view3D.turn([(y - p.y) * k, -(x - p.x) * k, 0]);
  p.x = x; p.y = y;
});
for (const ev of ['pointerup', 'pointercancel']) $('gl').addEventListener(ev, e => touches.delete(e.pointerId));
document.querySelectorAll('[data-roll]').forEach(b => { b.onpointerdown = e => { b.setPointerCapture(e.pointerId); view3D.roll = +b.dataset.roll; }; b.onpointerup = b.onpointercancel = () => { view3D.roll = 0; }; });
const keys = new Set(); addEventListener('keydown', e => { if (/^Arrow|^Key[QE]$/.test(e.code) && screen === 'play') { keys.add(e.code); e.preventDefault(); } }); addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());

// ---------- AR 모드: 카메라와 추적기 ----------
const video = Object.assign(document.createElement('video'), { playsInline: true, muted: true }), shot = document.createElement('canvas'), small = document.createElement('canvas'), camCtx = $('cam').getContext('2d'), smallCtx = small.getContext('2d', { willReadFrequently: true });
const ar = { stream: null, worker: null, ready: null, busy: false, pose: null, lastT: 0, seenT: 0, version: -1, stage: null, frozen: false, waiters: {} };
const once = type => new Promise(r => { ar.waiters[type] = r; });
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function loadEngine(tell) {
  if (ar.ready) return ar.ready;
  return ar.ready = (async () => {
    const names = ['vendor/opencv.js', 'js/geometry.js', 'js/tracker.js', 'js/worker.js'], parts = []; let got = 0; const total = 13.4e6;
    for (const n of names) { const r = await fetch(n); if (!r.ok) throw new Error(n + ' ' + r.status); const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; tell(Math.min(99, Math.round(100 * got / total))); } parts.push('\n;\n'); }
    ar.worker = new Worker(URL.createObjectURL(new Blob(parts, { type: 'text/javascript' })));
    await new Promise((ok, no) => { ar.worker.onerror = e => no(new Error(e.message || 'worker')); ar.worker.onmessage = e => { if (e.data.type === 'ready') ok(); else if (e.data.type === 'fail') no(new Error(e.data.error)); }; setTimeout(() => no(new Error('timeout')), 60000); });
    ar.worker.onerror = null; ar.worker.onmessage = onWorker;
    const saved = store.get('faces', null); if (saved) { const p = once('import'); ar.worker.postMessage({ type: 'import', data: { ...saved, faces: saved.faces.map(f => f && unb64(f)) } }); await p; }
  })().catch(e => { ar.worker?.terminate(); ar.worker = ar.ready = null; throw e; });
}
async function openCamera() {
  if (ar.stream?.active) return;
  ar.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 }, frameRate: { ideal: 30 } } });
  video.srcObject = ar.stream; await video.play(); if (!video.videoWidth) await new Promise(r => { video.onloadedmetadata = r; }); sizeCamera(); ar.lock = await navigator.wakeLock?.request('screen').catch(() => null);
}
function sizeCamera() { const w = video.videoWidth, h = video.videoHeight; if (view.ar && view.ar[0] === w && view.ar[1] === h) return; view.ar = [w, h]; for (const c of [shot, $('cam')]) { c.width = w; c.height = h; } const k = 640 / Math.max(w, h); small.width = Math.round(w * k); small.height = Math.round(h * k); layout(); }
function closeCamera() { ar.stream?.getTracks().forEach(t => t.stop()); ar.stream = null; ar.pose = null; ar.stage = null; ar.lock?.release?.(); ar.lock = null; }
const grab = () => { const c = shot.getContext('2d'); c.drawImage(video, 0, 0, shot.width, shot.height); smallCtx.drawImage(shot, 0, 0, small.width, small.height); return smallCtx.getImageData(0, 0, small.width, small.height).data.buffer; };
function onWorker({ data: m }) {
  if (m.type !== 'pose') { ar.waiters[m.type]?.(m); delete ar.waiters[m.type]; return; }
  ar.busy = false; if (m.error) console.warn('tracker', m.error); if (m.id !== ar.id || !ar.stream || ar.frozen) return;
  const now = performance.now(), dt = Math.min(0.1, (now - ar.lastT) / 1000); ar.lastT = now; ar.info = m; ar.fps = (ar.fps || 15) * 0.9 + 0.1 / Math.max(dt, 0.01); camCtx.drawImage(shot, 0, 0); setLens(m.fRatio);
  if (m.pose) { // 인식 결과와 같은 순간의 사진을 배경으로 써서 큐브가 밀려 보이지 않게 한다
    const o = ar.pose, d = o ? G.rotAngle(o.R, m.pose.R) * 12 + Math.hypot(...m.pose.t.map((v, i) => v - o.t[i])) * 12 : 9, a = Math.min(1, 0.5 + d);
    ar.pose = o && a < 1 ? { t: o.t.map((v, i) => v + a * (m.pose.t[i] - v)), R: G.orthonormalize(o.R.map((v, i) => v + a * (m.pose.R[i] - v))) } : m.pose; ar.seenT = now;
  } else if (now - ar.seenT > 250) ar.pose = null;
  cube.visible = !!ar.pose; if (ar.pose) setPose(ar.pose);
  if (screen === 'play') { if (m.pose && ar.pose && $('sheet').hidden) advance(ar.pose, dt); hint(ar.pose ? ballHint(ar.pose) : '큐브를 화면 가운데에 비춰 주세요'); }
  if (ar.stage === 'scan') scanStep(m); if (m.version !== ar.version && m.settled && m.mask.filter(Boolean).length > 2) { ar.version = m.version; saveFaces(); }
  gl.render(scene, camera);
}
async function saveFaces() { const p = once('export'); ar.worker.postMessage({ type: 'export' }); const { data } = await p; store.set('faces', { ...data, faces: data.faces.map(f => f && b64(f)) }); }
const ballHint = pose => game && !game.done && G.facing(pose, game.ball.f) < 0.12 ? '구슬은 뒤쪽 면에 있어요. 큐브를 돌려 보세요' : '';

async function startAR(i, fresh) {
  if (!store.get('safe', false)) { if (!await ask('주변을 살펴 주세요', 'AR로 놀 때는 앉아서, 앞에 물건이나 사람이 없는 곳에서 해요.\n어린이는 어른과 함께해 주세요.\n카메라 영상은 이 휴대폰 안에서만 쓰고 보내지 않아요.', '알겠어요', '그만')) return; store.set('safe', true); }
  level = i; show('setup'); setupUI('카메라를 준비하고 있어요.');
  try { await openCamera(); } catch (e) {
    closeCamera(); show('levels'); const why = e.name === 'NotFoundError' ? '이 기기에서 카메라를 찾지 못했어요.' : '카메라를 열 수 없어요. 크롬에서 이 페이지를 열고 카메라를 허용해 주세요.\nClaude 앱 안에서는 카메라가 열리지 않아요.';
    if (await ask('카메라가 필요해요', why, '3D로 놀기', '닫기')) { setMode('3d'); start(i); } return; }
  if (screen !== 'setup') return closeCamera(); layout(); ar.stage = 'load'; cube.visible = false;
  try { await loadEngine(p => { if (ar.stage === 'load') $('say').textContent = `인식 엔진을 불러오고 있어요. ${p}%`; }); } catch (e) { console.error(e); closeCamera(); show('levels'); if (await ask('인식 엔진을 못 불러왔어요', '인터넷 연결을 확인하고 다시 해 주세요.\n(' + e.message + ')', '3D로 놀기', '닫기')) { setMode('3d'); start(i); } return; }
  if (screen !== 'setup') return closeCamera(); ar.id = (ar.id || 0) + 1; ar.busy = false; ar.lastT = performance.now(); ar.worker.postMessage({ type: 'lose' });
  const saved = store.get('faces', null); if (!fresh && saved && saved.faces.filter(Boolean).length === 6) return playAR(); if (fresh || !saved) store.set('faces', null); beginCapture();
}
function setupUI(text, a1, f1, a2, f2) { $('say').textContent = text; $('guide').hidden = $('dots').hidden = true; $('pick').toggleAttribute('hidden', true); for (const [b, t, f] of [[$('act1'), a1, f1], [$('act2'), a2, f2]]) { b.hidden = !t; b.textContent = t || ''; b.disabled = false; b.onclick = f || null; } }
function beginCapture() {
  $('setupTitle').textContent = '큐브 등록';  ar.stage = 'aim'; ar.frozen = false; cube.visible = false; gl.render(scene, camera); setupUI('큐브의 한 면을 네모 안에 똑바로 맞춰 주세요.\n모서리만 살짝 잡으면 더 잘 알아봐요.', '찍기', capture);
  const s = Math.round(Math.min(innerWidth, innerHeight) * 0.56); $('guide').style.width = $('guide').style.height = s + 'px'; $('guide').hidden = false; ar.guide = s;
}
function capture() {
  ar.frozen = true; ar.stage = 'corner'; ar.still = grab(); camCtx.drawImage(shot, 0, 0);
  const k = view.ar[0] / view.w, c = [view.w / 2, view.h / 2], h = ar.guide / 2; ar.quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [(c[0] + a * h) * k, (c[1] + b * h) * k]);
  setupUI('동그라미 네 개를 끌어서 면의 네 모서리에 맞춰 주세요.', '이 면으로 등록', register, '다시 찍기', beginCapture); const svg = $('pick'); svg.toggleAttribute('hidden', false); svg.setAttribute('viewBox', `0 0 ${view.ar[0]} ${view.ar[1]}`); svg.querySelectorAll('circle').forEach(e => e.remove());
  const draw = () => { svg.querySelector('polygon').setAttribute('points', ar.quad.join(' ')); svg.querySelectorAll('circle').forEach((e, i) => { e.setAttribute('cx', ar.quad[i][0]); e.setAttribute('cy', ar.quad[i][1]); }); };
  ar.quad.forEach((_, i) => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); e.setAttribute('r', 24 * k); svg.append(e); let g = null;
    e.onpointerdown = v => { e.setPointerCapture(v.pointerId); const [x, y] = at(v); g = [ar.quad[i][0] - x, ar.quad[i][1] - y]; loupe(i); }; e.onpointermove = v => { if (!g) return; const [x, y] = at(v); ar.quad[i] = [Math.max(0, Math.min(view.ar[0], x + g[0])), Math.max(0, Math.min(view.ar[1], y + g[1]))]; draw(); loupe(i); }; e.onpointerup = e.onpointercancel = () => { g = null; $('loupe').hidden = true; }; });
  const at = v => { const r = svg.getBoundingClientRect(); return [(v.clientX - r.left) * k, (v.clientY - r.top) * k]; }; draw();
}
function loupe(i) { const c = $('loupe'), x = c.getContext('2d'), [a, b] = ar.quad[i], r = 30 * view.ar[0] / view.w; c.hidden = false; x.fillStyle = '#10131f'; x.fillRect(0, 0, 132, 132); x.drawImage(shot, a - r, b - r, 2 * r, 2 * r, 0, 0, 132, 132); x.strokeStyle = '#ff5a45'; x.lineWidth = 2; x.beginPath(); x.moveTo(66, 40); x.lineTo(66, 92); x.moveTo(40, 66); x.lineTo(92, 66); x.stroke(); }
async function register() {
  $('act1').disabled = true; const k = small.width / view.ar[0], p = once('root'); ar.worker.postMessage({ type: 'root', buf: ar.still.slice(0), w: small.width, h: small.height, quad: ar.quad.map(q => q.map(v => v * k)) });
  const { ok } = await p; if (ar.stage !== 'corner') return; if (!ok) { beginCapture(); $('say').textContent = '무늬가 잘 안 보여요. 밝은 곳에서 조금 더 가까이 찍어 주세요.'; return; }
  buildScan(); setupUI('큐브를 조금씩 기울여 보세요.', '이대로 시작', playAR, '다시 찍기', beginCapture); $('dots').hidden = false; ar.stage = 'scan'; ar.frozen = false; ar.busy = false; ar.version = -1; $('act1').hidden = true;
}
function scanStep(m) {
  $('setupTitle').textContent = `큐브 등록 · 초당 ${Math.round(ar.fps)}장`; // 실제 휴대폰 속도를 확인하는 용도
  const n = m.mask.filter(Boolean).length; $('dots').replaceChildren(...COLORS.map((c, i) => { const e = document.createElement('i'); if (m.mask[i]) e.style.background = c; return e; })); pieces.scan.forEach((p, i) => { p.visible = m.mask[i]; });
  $('act1').hidden = n < 3; const t = !m.pose && performance.now() - ar.seenT > 600 ? '색이 칠해진 면을 다시 비춰 주세요.' : !m.fKnown ? '큐브를 여러 방향으로 조금씩 기울여 보세요.' : `천천히 돌려서 새 면을 보여 주세요. ${n}/6`; if ($('say').textContent !== t) $('say').textContent = t;
  if (n === 6 && m.settled) { tone(784); tone(1175, 0.1); playAR(); }
}
function playAR() { ar.stage = 'play'; ar.frozen = false; show('play'); newGame(level); }

// ---------- 흐름 ----------
const setMode = m => { mode = m; store.set('mode', m); document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m)); $('rescan').hidden = m !== 'ar' || !store.get('faces', null); };
function openLevels() {
  closeCamera(); show('levels'); setMode(mode); const best = store.get('best', {});
  $('list').replaceChildren(...LEVELS.map(([name, n], i) => { const li = document.createElement('li'), b = document.createElement('button'), t = document.createElement('b'), s = document.createElement('small'), r = best[i]; b.style.background = COLORS[i]; t.textContent = `${i + 1}. ${name}`; s.textContent = r ? `${'★'.repeat(r.n)}${'☆'.repeat(3 - r.n)} ${r.t.toFixed(1)}초` : `한 면 ${n}×${n}칸`; b.append(t, s); b.onclick = () => start(i); li.append(b); return li; }));
}
const start = i => { if (mode === 'ar') return startAR(i); show('play'); cube.visible = true; newGame(i); };
$('goAR').onclick = () => { setMode('ar'); openLevels(); }; $('go3D').onclick = () => { setMode('3d'); openLevels(); };
document.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => setMode(b.dataset.mode); });
document.querySelectorAll('.back').forEach(b => { b.onclick = () => { hint(''); if (b.dataset.to === 'home') goHome(); else openLevels(); }; });
$('retry').onclick = () => newGame(level); $('rescan').onclick = () => startAR(level, true);
function goHome() { closeCamera(); show('home'); game = null; const m = new Maze(3, 11); buildMaze(m); onFace(pieces.ball, m.cell(0, 1, 1), m, 0.09); cube.visible = true; view3D.R = G.expSO3([0.5, 0.62, 0.12]); }
document.addEventListener('visibilitychange', () => { last = ar.lastT = performance.now(); if (!document.hidden && ar.stream) video.play().catch(() => {}); });

let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  if (body.classList.contains('ar')) { if (ar.stream && !ar.frozen && video.readyState >= 2) { sizeCamera(); if (ar.stage === 'aim' || ar.stage === 'load') camCtx.drawImage(video, 0, 0, view.ar[0], view.ar[1]); else if (!ar.busy && (ar.stage === 'scan' || ar.stage === 'play')) { ar.busy = true; const buf = grab(); ar.worker.postMessage({ type: 'frame', id: ar.id, buf, w: small.width, h: small.height }, [buf]); } } return; }
  if (screen === 'levels') return;
  if (screen === 'home') { if (!matchMedia('(prefers-reduced-motion:reduce)').matches) view3D.turn([0, dt * 0.35, 0]); }
  else if ($('sheet').hidden) { const k = c => keys.has(c) ? 1 : 0, s = dt * 1.9; view3D.turn([s * (k('ArrowDown') - k('ArrowUp')), s * (k('ArrowLeft') - k('ArrowRight')), s * (k('KeyE') - k('KeyQ') + view3D.roll)]); advance(view3D, dt); hint(ballHint(view3D) || (game && game.time < 5 && level === 0 ? '큐브를 밀어서 돌리고, 아래 단추로 기울여요' : '')); }
  setPose(view3D); gl.render(scene, camera);
}
globalThis.__cube = { ar, view3D, get game() { return game; }, get screen() { return screen; } }; // 자동 시험에서 상태를 읽는 용도
goHome(); requestAnimationFrame(loop);
