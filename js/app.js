import * as THREE from '../vendor/three.module.js';
const G = globalThis.Geo, { Maze, Ball, axis, DIRS } = globalThis.MazeKit, $ = id => document.getElementById(id), body = document.body;
const COLORS = ['#ff6b57', '#36c9a0', '#8b6cf0', '#3fa9f5', '#ff8fc0', '#9ad13c'];
const GLOWS = ['#26d9ff', '#b57aff', '#ff9d2e', '#ff66b8', '#ffe14a', '#6f95ff']; // 네온 스타일의 단계별 빛 색
const LEVELS = [['첫 구르기', 2, 1], ['모서리 넘기', 3, 2], ['빙글 골목', 3, 3], ['여섯 마을', 4, 5], ['깊은 골목', 4, 4], ['큐브 박사', 5, 6]];
const PAPER = body.dataset.cube === 'paper', MY_CUBE = PAPER ? '종이 큐브' : '머지큐브'; // paper-cube.html은 종이 큐브용
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('cube.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('cube.' + k, JSON.stringify(v)); } catch { /* 저장이 막힌 브라우저에서도 놀 수는 있다 */ } } };

// ---------- 화면 ----------
let mode = store.get('mode', '3d'), level = 0, look = store.get('look', 'neon'), screen = 'home';
const show = s => { screen = s; body.dataset.screen = s; body.classList.toggle('ar', s === 'play' && mode === 'ar'); $('fps').hidden = true; $('flip').hidden = !(PAPER && s === 'play' && mode === 'ar'); layout(); };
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
const onFace = (obj, c, m, lift) => { const f = m.face(c), F = G.FACES[f], [x, y] = m.center(c); obj.position.set(...[0, 1, 2].map(i => (m.size.H + lift) * F.n[i] + x * F.u[i] + y * F.v[i])); obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V(F.n)); };
const starShape = (() => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.45 : 1, a = i * Math.PI / 5; s[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r); } s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 }).center(); })();
const ballTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#1d2340'; x.fillRect(0, 0, 128, 64); x.fillStyle = '#ffc531'; x.fillRect(0, 26, 128, 12); x.fillStyle = '#fff'; for (const [a, b] of [[20, 12], [84, 12], [52, 52], [116, 52]]) { x.beginPath(); x.arc(a, b, 5, 0, 7); x.fill(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();

const shared = new Set([box, starShape]);
function clearCube() { cube.traverse(o => { if (o.isMesh && !shared.has(o.geometry)) o.geometry.dispose(); if (o.material) { if (o.material.map && o.material.map !== ballTex && o.material.map !== haloTex) o.material.map.dispose(); o.material.dispose(); } }); cube.clear(); pieces = null; }
function buildBlock(m) {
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
// ---------- 네온 스타일 ----------
const haloTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fff'); g.addColorStop(0.25, '#ffffff80'); g.addColorStop(1, '#fff0'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const steel = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(46, 40, 4, 64, 64, 66); g.addColorStop(0, '#ffffff'); g.addColorStop(0.22, '#e3e8ee'); g.addColorStop(0.6, '#8d97a5'); g.addColorStop(0.86, '#414b5b'); g.addColorStop(1, '#9fb4c8'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const fx = { time: { value: 0 }, px: { value: 1 }, hit: { value: new THREE.Vector3() }, age: { value: 9 }, kick: { value: 0 }, hitT: -1e9, on: true, slow: 0.016, frames: 0, dim: 1, pop(at) { this.hit.value.copy(at); this.hitT = performance.now(); } };
const stone = glow => new THREE.ShaderMaterial({
  uniforms: { glow: { value: new THREE.Color(glow) }, face: { value: new THREE.Vector3() }, floorAt: { value: 0.4 }, time: { value: 0 }, ball: { value: new THREE.Vector3(9, 9, 9) }, only: { value: 0 }, hit: fx.hit, age: fx.age },
  vertexShader: `attribute vec2 at; attribute vec2 size; attribute vec4 sides; attribute vec4 corners; varying vec2 vAt; varying vec2 vSize; varying vec4 vSides; varying vec4 vCorners; varying vec3 vPos; varying vec3 vN; varying vec3 vView;
    void main() { vAt = at; vSize = size; vSides = sides; vCorners = corners; vPos = position; vN = normal; vView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 glow; uniform vec3 face; uniform vec3 ball; uniform float floorAt; uniform float time; uniform float only; uniform vec3 hit; uniform float age; varying vec2 vAt; varying vec2 vSize; varying vec4 vSides; varying vec4 vCorners; varying vec3 vPos; varying vec3 vN; varying vec3 vView;
    float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float noise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
    void main() {
      float d = 9.0; vec2 a = vAt, b = vSize - vAt; // 빛나는 모서리까지의 거리
      if (vSides.x > 0.5) d = min(d, a.x); if (vSides.y > 0.5) d = min(d, b.x); if (vSides.z > 0.5) d = min(d, a.y); if (vSides.w > 0.5) d = min(d, b.y);
      if (vCorners.x > 0.5) d = min(d, length(a)); if (vCorners.y > 0.5) d = min(d, length(vec2(b.x, a.y))); if (vCorners.z > 0.5) d = min(d, length(b)); if (vCorners.w > 0.5) d = min(d, length(vec2(a.x, b.y)));
      vec3 p = vPos + 3.0; float n = noise(p * 14.0) * 0.6 + noise(p * 37.0) * 0.4, up = dot(vPos, vN), low = 1.0 - smoothstep(floorAt - 0.002, 0.499, up);
      // 빛의 흐름: 모서리를 따라 흐르는 물결 + 구슬에서 퍼져 나가는 파동
      float flow = pow(0.5 + 0.5 * sin(dot(vPos, vec3(7.0, 9.0, 8.0)) - time * 1.7 + 3.0 * noise(p * 3.0)), 5.0), away = length(vPos - ball), ring = fract(time * 0.28) * 1.9, wave = exp(-pow((away - ring) / 0.07, 2.0)) * (1.0 - ring / 1.9) * smoothstep(0.1, 0.45, ring);
      // 별을 먹으면 그 자리에서 큐브 전체로 퍼지는 큰 물결
      float gone = (length(vPos - hit) - age * 1.25) / 0.11, burst = age < 1.7 ? (exp(-gone * gone) + 0.35 * smoothstep(-5.0, 0.0, gone) * step(gone, 0.0)) * (1.0 - age / 1.7) : 0.0;
      float power = 0.8 + 0.9 * flow + 1.6 * wave + 3.0 * burst;
      // 돌 속에 박힌 반짝이
      vec3 cell = floor(p * 26.0), q = fract(p * 26.0) - 0.5; float h = hash(cell + 0.37), spark = step(0.88, h) * smoothstep(0.30, 0.0, length(q - (vN * dot(q, vN)))) * pow(0.5 + 0.5 * sin(time * (1.5 + 3.0 * h) + h * 90.0), 6.0);
      float w = max(fwidth(d), 0.0008), line = 1.0 - smoothstep(0.0045, 0.0045 + 1.5 * w, d), halo = exp(-d / 0.010) * 0.42 + exp(-d / 0.035) * 0.11;
      if (only > 0.5) { gl_FragColor = vec4(glow * ((1.0 - smoothstep(0.008, 0.016, d)) * power + spark * 0.9 + wave * 0.12 + burst * 0.30), 1.0); return; }
      vec3 base = mix(vec3(0.006, 0.010, 0.030), vec3(0.030, 0.048, 0.115), n) * (0.45 + 0.8 * max(0.0, dot(vView, normalize(vec3(-0.35, 0.5, 0.8)))));
      base *= mix(1.0, 0.4, low); float on = step(0.9, dot(vN, face)); base += on * mix(glow * 0.030 + 0.008, glow * 0.012, low);
      gl_FragColor = vec4(base + glow * (halo * power + spark * 2.4 + wave * (0.10 + 0.12 * n) + burst * (0.30 + 0.35 * n)) + mix(glow, vec3(1.0), clamp(0.45 + 0.35 * (power - 0.8), 0.0, 0.95)) * line * min(1.6, 0.75 + 0.4 * power), 1.0);
      #include <colorspace_fragment>
    }` });
// 큐브를 잘게 나눠 길 자리를 비우고, 남은 겉면만 그린다. 꺾이는 모서리에 빛 표시를 남긴다.
function carvedGeometry(m) {
  const n = m.n, K = 2 * n + 1, wt = m.size.depth, wp = m.size.pitch - wt, cut = [-0.5]; for (let i = 0; i < K; i++) cut.push(cut[i] + (i % 2 ? wp : wt)); cut[K] = 0.5;
  const empty = new Uint8Array(K * K * K), id = p => p[0] + K * (p[1] + K * p[2]), solid = p => p.every(v => v >= 0 && v < K) && !empty[id(p)];
  const voxel = (f, a, b) => { const F = G.FACES[f]; return [0, 1, 2].map(i => F.n[i] > 0.5 ? K - 1 : F.n[i] < -0.5 ? 0 : (F.u[i] + F.v[i] > 0 ? (F.u[i] ? a : b) : K - 1 - (F.u[i] ? a : b))); };
  for (let c = 0; c < m.open.length; c++) { const f = m.face(c), [x, y] = m.xy(c); empty[id(voxel(f, 2 * x + 1, 2 * y + 1))] = 1; for (let d = 0; d < 4; d++) if (m.open[c][d]) empty[id(voxel(f, 2 * x + 1 + DIRS[d][0], 2 * y + 1 + DIRS[d][1]))] = 1; }
  const A = { position: [], normal: [], at: [], size: [], sides: [], corners: [] }, index = [], plus = (p, k, s) => { const q = p.slice(); q[k] += s; return q; };
  for (let x = 0; x < K; x++) for (let y = 0; y < K; y++) for (let z = 0; z < K; z++) { const p = [x, y, z]; if (!solid(p) || p.every(v => v > 1 && v < K - 2)) continue;
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { if (solid(plus(p, k, s))) continue;
      const i = (k + 1) % 3, j = (k + 2) % 3, flat = q => solid(q) && !solid(plus(q, k, s)), N = [0, 0, 0]; N[k] = s;
      const l = flat(plus(p, i, -1)), r = flat(plus(p, i, 1)), t = flat(plus(p, j, -1)), b = flat(plus(p, j, 1)), dg = (a, c) => flat(plus(plus(p, i, a), j, c)), size = [cut[p[i] + 1] - cut[p[i]], cut[p[j] + 1] - cut[p[j]]];
      const sides = [!l, !r, !t, !b].map(Number), corners = [!(l && t && dg(-1, -1)), !(r && t && dg(1, -1)), !(r && b && dg(1, 1)), !(l && b && dg(-1, 1))].map(Number), v0 = A.position.length / 3;
      for (const [a, c] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const q = [0, 0, 0]; q[k] = cut[p[k] + (s > 0 ? 1 : 0)]; q[i] = cut[p[i] + a]; q[j] = cut[p[j] + c]; A.position.push(...q); A.normal.push(...N); A.at.push(a * size[0], c * size[1]); A.size.push(...size); A.sides.push(...sides); A.corners.push(...corners); }
      index.push(...(s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map(v => v + v0)); } }
  const g = new THREE.BufferGeometry(), dim = { position: 3, normal: 3, at: 2, size: 2, sides: 4, corners: 4 }; for (const key in A) g.setAttribute(key, new THREE.Float32BufferAttribute(A[key], dim[key])); g.setIndex(index); return g;
}
// 떠다니는 반짝이 점들. 별처럼 십자로 빛나며 깜빡인다
function sparkles(count, place, color, size) {
  const g = new THREE.BufferGeometry(), pos = [], seed = []; for (let i = 0; i < count; i++) { pos.push(...place()); seed.push(Math.random()); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, premultipliedAlpha: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time: fx.time, color: { value: new THREE.Color(color) }, size: { value: size }, px: fx.px, kick: fx.kick },
    vertexShader: `attribute float seed; uniform float time; uniform float size; uniform float px; uniform float kick; varying float vA; void main() { vec3 p = position * (1.0 + 0.22 * kick) + 0.05 * sin(time * (0.3 + seed * 0.5) + seed * vec3(40.0, 70.0, 90.0)); vec4 v = modelViewMatrix * vec4(p, 1.0); vA = 0.12 + pow(0.5 + 0.5 * sin(time * (0.8 + 2.2 * seed) + seed * 50.0), 4.0); gl_Position = projectionMatrix * v; vA += kick * (0.3 + seed); gl_PointSize = size * px * (0.35 + seed * seed) * (0.5 + 0.5 * vA) * projectionMatrix[1][1] / -v.z; }`,
    fragmentShader: `uniform vec3 color; varying float vA; void main() { vec2 q = abs(gl_PointCoord - 0.5) * 2.0; float r = length(q), core = exp(-r * r * 26.0), ray = (exp(-q.x * 22.0) * exp(-q.y * 4.5) + exp(-q.y * 22.0) * exp(-q.x * 4.5)) * (1.0 - smoothstep(0.6, 1.0, r)); gl_FragColor = vec4((mix(color, vec3(1.0), core) * (core * 1.4 + ray * 0.8)) * vA, 0.0); }` }));
  m.frustumCulled = false; return m;
}
// 빛 번짐: 빛나는 부분만 작게 한 번 더 그려 흐리게 만든 뒤 화면에 더한다. 작은 그림이라 휴대폰에서도 가볍다
const still = matchMedia('(prefers-reduced-motion:reduce)');
const bloom = (() => {
  const rt = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }), src = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), a = [rt(), rt()], b = [rt(), rt()], cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), vs = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const blur = new THREE.ShaderMaterial({ depthTest: false, uniforms: { t: { value: null }, d: { value: new THREE.Vector2() } }, vertexShader: vs, fragmentShader: 'uniform sampler2D t; uniform vec2 d; varying vec2 u; void main() { vec3 c = texture2D(t, u).rgb * 0.2270; c += (texture2D(t, u + d * 1.3846).rgb + texture2D(t, u - d * 1.3846).rgb) * 0.3162; c += (texture2D(t, u + d * 3.2308).rgb + texture2D(t, u - d * 3.2308).rgb) * 0.0703; gl_FragColor = vec4(c, 1.0); }' });
  const mix = new THREE.ShaderMaterial({ depthTest: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { t: { value: a[1].texture }, v: { value: b[1].texture } }, vertexShader: vs, fragmentShader: 'uniform sampler2D t; uniform sampler2D v; varying vec2 u; void main() { gl_FragColor = vec4(texture2D(t, u).rgb * 0.55 + texture2D(v, u).rgb * 1.0, 1.0); }' });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur), stage = new THREE.Scene(); quad.frustumCulled = false; stage.add(quad);
  const pass = (mat, to) => { quad.material = mat; gl.setRenderTarget(to); gl.render(stage, cam); }, soften = (from, [h, v], k) => { blur.uniforms.t.value = from.texture; blur.uniforms.d.value.set(k / h.width, 0); pass(blur, h); blur.uniforms.t.value = h.texture; blur.uniforms.d.value.set(0, k / h.height); pass(blur, v); };
  return { size(w, h) { const set = (t, k) => t.setSize(Math.max(8, Math.round(w / k)), Math.max(8, Math.round(h / k))); set(src, 2); a.forEach(t => set(t, 4)); b.forEach(t => set(t, 12)); },
    draw() { fx.px.value /= 2; pieces.stone.uniforms.only.value = 1; pieces.ball.visible = false; gl.shadowMap.autoUpdate = false; gl.setRenderTarget(src); gl.setClearColor(0, 1); gl.clear(); gl.render(scene, camera); gl.setClearColor(0, 0); fx.px.value *= 2; pieces.stone.uniforms.only.value = 0; pieces.ball.visible = true;
      soften(src, a, 1); soften(a[1], b, 1); gl.autoClear = false; pass(mix, null); gl.autoClear = true; gl.shadowMap.autoUpdate = true; } };
})();
const deep = new THREE.Group(); scene.add(deep); // 큐브 뒤 먼 우주의 별
function draw() {
  if (pieces?.stone) { if (!still.matches) { fx.time.value = performance.now() / 1000 % 3600; const a = fx.age.value = Math.min(9, (performance.now() - fx.hitT) / 1000); fx.kick.value = Math.min(1, a * 8) * Math.exp(-a * 2.2); } pieces.stone.uniforms.time.value = fx.time.value; pieces.stone.uniforms.ball.value.copy(pieces.ball.position); deep.rotation.z = fx.time.value * 0.006; }
  deep.visible = !!pieces?.stone && !body.classList.contains('ar'); gl.setRenderTarget(null); gl.render(scene, camera); if (pieces?.stone && fx.on && cube.visible) bloom.draw();
}
// 느린 휴대폰이면 선명도를 낮추고, 그래도 느리면 빛 번짐을 끈다
function watchSpeed(dt) { if (look !== 'neon' || document.hidden) return; fx.slow = fx.slow * 0.97 + Math.min(dt, 0.1) * 0.03; if (++fx.frames > 90 && fx.slow > 0.038) { fx.frames = 0; fx.slow = 0.016; if (fx.dim > 0.6) { fx.dim = 0.6; layout(); } else fx.on = false; } }
// 성운 배경 그림
function paintSky(glow) {
  const c = $('sky'), W = c.width = Math.min(900, innerWidth), H = c.height = Math.round(W * innerHeight / innerWidth), x = c.getContext('2d'), col = new THREE.Color(glow), hsl = col.getHSL({}); x.fillStyle = '#03050f'; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'lighter';
  let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) { const t = i / 25, px = W * (t * 1.3 - 0.15 + (rnd() - 0.5) * 0.35), py = H * (0.78 - t * 0.6 + (rnd() - 0.5) * 0.4), R = Math.max(W, H) * (0.10 + rnd() * 0.24), hue = (hsl.h * 360 + (rnd() - 0.4) * 90 + 360) % 360, g = x.createRadialGradient(px, py, 0, px, py, R); g.addColorStop(0, `hsla(${hue},85%,45%,${0.07 + rnd() * 0.08})`); g.addColorStop(1, 'hsla(0,0%,0%,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.6})`; const z = rnd() < 0.08 ? 1.6 : 0.8; x.fillRect(rnd() * W, rnd() * H, z, z); }
}
function buildNeon(m, glow) {
  clearCube(); const wp = m.size.pitch - m.size.depth, body3 = new THREE.Mesh(carvedGeometry(m), stone(glow)); body3.material.uniforms.floorAt.value = m.size.H; cube.add(body3);
  deep.children.forEach(o => { o.geometry.dispose(); o.material.dispose(); }); deep.clear(); paintSky(glow);
  const R = Math.random, shell = () => { const v = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(0.72 + R() * 0.45); return v.toArray(); };
  cube.add(sparkles(70, shell, glow, 0.17)); deep.add(sparkles(110, () => [(R() - 0.5) * 16, (R() - 0.5) * 16, -9 - R() * 4], '#dfeaff', 0.5));
  const flat = (color, opacity, map) => new THREE.MeshBasicMaterial({ color, map, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(m.size.r, 32, 20), new THREE.MeshMatcapMaterial({ matcap: steel })); cube.add(ball); const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: glow, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending })); aura.scale.setScalar(m.size.r * 5); ball.add(aura);
  const stars = m.stars.map(c => { const g = new THREE.Group(), q = new THREE.Mesh(starShape, new THREE.MeshBasicMaterial({ color: '#49ff7c' })), h = new THREE.Mesh(new THREE.PlaneGeometry(wp * 1.9, wp * 1.9), flat('#2dff66', 0.75, haloTex)); q.scale.setScalar(0.24 * wp); h.position.z = 0.1 * wp; g.add(q, h); onFace(g, c, m, 0.3 * wp); cube.add(g); return g; });
  const goal = new THREE.Group(), ring = new THREE.Mesh(new THREE.TorusGeometry(0.33 * wp, 0.06 * wp, 12, 40), new THREE.MeshBasicMaterial({ color: '#ffffff' })), halo = new THREE.Mesh(new THREE.PlaneGeometry(wp * 2, wp * 2), flat(glow, 1, haloTex)); halo.position.z = 0.04 * wp; ring.position.z = 0.08 * wp; goal.add(halo, ring); onFace(goal, m.goal, m, 0.005); cube.add(goal);
  if (mode === 'ar' && screen === 'play') cube.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#050a18', side: THREE.BackSide }))); // 파낸 틈으로 진짜 큐브가 비치지 않게 막는다
  pieces = { ball, stars, goal, shown: null, stone: body3.material, halo };
}
const buildMaze = (m, i) => { const glow = GLOWS[i]; body.style.setProperty('--glow', glow); if (m.carved) buildNeon(m, glow); else buildBlock(m); };

function newGame(i) { level = i; const m = new Maze(LEVELS[i][1], LEVELS[i][2], look === 'neon'); buildMaze(m, i); game = { m, ball: new Ball(m), got: [false, false, false], time: 0, done: false }; $('name').textContent = `${i + 1}단계`; hud(); view3D.reset(m); }
const hud = () => { const n = game.got.filter(Boolean).length; $('stars').textContent = '★'.repeat(n) + '☆'.repeat(3 - n); $('stars').setAttribute('aria-label', `별 ${n}개`); };
const setPose = p => { const { R, t } = p; cube.matrix.set(R[0], R[1], R[2], t[0], -R[3], -R[4], -R[5], -t[1], -R[6], -R[7], -R[8], -t[2], 0, 0, 0, 1); cube.matrixWorldNeedsUpdate = true; sun.position.set(t[0] - 1.1, -t[1] + 2, -t[2] + 2.4); sun.target.position.set(t[0], -t[1], -t[2]); };
const spin = new THREE.Quaternion();
function advance(pose, dt) { // 게임 시간을 dt만큼 진행
  const g = game; if (!g || g.done) return; const b = g.ball, from = V(b.position()), f0 = b.f; g.time += dt; b.step(pose.R, dt);
  const to = V(b.position()), mv = to.clone().sub(from), len = mv.length(); if (len > 1e-6) { spin.setFromAxisAngle(V(G.FACES[f0].n).cross(mv).normalize(), len / b.r); pieces.ball.quaternion.premultiply(spin); }
  pieces.shown = pieces.shown ? pieces.shown.lerp(to, 1 - Math.exp(-dt * 28)) : to; pieces.ball.position.copy(pieces.shown);
  if (b.hit) { tone(150 + 60 * b.hit, 0, 0.06, Math.min(0.1, b.hit * 0.12), 'sine'); b.hit = 0; }
  const near = c => b.f === g.m.face(c) && Math.hypot(b.x - g.m.center(c)[0], b.y - g.m.center(c)[1]) < 0.36 * g.m.size.pitch;
  g.m.stars.forEach((c, i) => { pieces.stars[i].children[0].rotation[look === 'neon' ? 'z' : 'y'] += dt * 2.2; if (!g.got[i] && near(c)) { g.got[i] = true; pieces.stars[i].visible = false; fx.pop(pieces.stars[i].position); hud(); tone(784); tone(1175, 0.09); navigator.vibrate?.(30); } });
  if (pieces.stone) { pieces.stone.uniforms.face.value.set(...G.FACES[b.f].n); pieces.halo.material.opacity = 0.75 + 0.25 * Math.sin(g.time * 4); }
  if (near(g.m.goal)) { fx.pop(pieces.ball.position); win(); }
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
  view.w = w; view.h = h; $('view').style.width = w + 'px'; $('view').style.height = h + 'px'; const dpr = Math.min(devicePixelRatio, ar ? 1.5 : 2) * fx.dim; gl.setPixelRatio(dpr); gl.setSize(w, h, false); fx.px.value = h * dpr / 2; bloom.size(w, h); if (!ar) view3D.fit();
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
const video = Object.assign(document.createElement('video'), { playsInline: true, muted: true }), shots = [document.createElement('canvas'), document.createElement('canvas')], small = globalThis.OffscreenCanvas ? new OffscreenCanvas(8, 8) : document.createElement('canvas'), camCtx = $('cam').getContext('2d'), smallCtx = small.getContext('2d', { alpha: false, willReadFrequently: !small.transferToImageBitmap });
const ar = { stream: null, worker: null, ready: null, busy: false, fresh: false, frameT: 0, pose: null, lastT: 0, seenT: 0, id: 0, on: false };
const faces = async () => { const r = await fetch('data/cube-faces.json'); if (!r.ok) throw new Error('큐브 무늬 파일이 없어요'); const d = await r.json(); return { S: d.S, faces: d.faces.map(s => Uint8Array.from(atob(s), c => c.charCodeAt(0))), fRatio: store.get('lens', null) }; };
function loadEngine(tell) {
  ar.tell = tell; return ar.ready ||= (async () => {
    const data = PAPER ? { fRatio: store.get('lens', null) } : await faces(), names = PAPER ? ['vendor/js-aruco2/cv.js', 'vendor/js-aruco2/aruco.js', 'js/geometry.js', 'js/paper-tracker.js', 'js/worker.js'] : ['vendor/opencv.js', 'js/geometry.js', 'js/tracker.js', 'js/worker.js'], packed = $('engine'), parts = packed ? [packed.textContent] : []; let got = 0; const total = PAPER ? 7e4 : 4.86e6;
    if (!packed) for (const n of names) { const r = await fetch(n); if (!r.ok) throw new Error(n + ' ' + r.status); const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; ar.tell(Math.min(99, Math.round(100 * got / total))); } parts.push('\n;\n'); }
    ar.worker = new Worker(URL.createObjectURL(new Blob(parts, { type: 'text/javascript' })));
    await new Promise((ok, no) => { ar.worker.onerror = e => no(new Error(e.message || 'worker')); ar.worker.onmessage = ({ data: m }) => { if (m.type === 'ready') ar.worker.postMessage({ type: 'faces', data }); else if (m.type === 'faces') m.ok ? ok() : no(new Error('faces')); else if (m.type === 'fail') no(new Error(m.error)); }; setTimeout(() => no(new Error('timeout')), 60000); });
    ar.worker.onerror = null; ar.worker.onmessage = onWorker;
  })().catch(e => { ar.worker?.terminate(); ar.worker = ar.ready = null; throw e; });
}
// 나를 보는 카메라는 거울처럼 뒤집어야 손과 화면이 같은 쪽으로 움직인다
let mirrored = false; const setMirror = on => { mirrored = on; $('view').classList.toggle('mirror', on); };
$('flip').onclick = () => { setMirror(!mirrored); store.set('mirror', mirrored); };
async function openCamera() {
  if (ar.stream?.active) return;
  ar.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
  video.srcObject = ar.stream; await video.play(); { const side = ar.stream.getVideoTracks()[0]?.getSettings().facingMode; setMirror(PAPER && (store.get('mirror', null) ?? side !== 'environment')); } if (!video.videoWidth) await new Promise(r => { video.onloadedmetadata = r; }); sizeCamera(); watchCamera(ar.stream); const st = ar.stream; navigator.wakeLock?.request('screen').then(l => { if (ar.stream === st) ar.lock = l; else l.release(); }).catch(() => {}); // 답을 기다리느라 게임이 멈추지 않게 한다
}
function sizeCamera() { const w = video.videoWidth, h = video.videoHeight; if (view.ar && view.ar[0] === w && view.ar[1] === h) return; view.ar = [w, h]; for (const c of [...shots, $('cam')]) { c.width = w; c.height = h; } const k = Math.min(1, 640 / Math.max(w, h)); small.width = Math.round(w * k); small.height = Math.round(h * k); layout(); }
function closeCamera() { setMirror(false); ar.on = false; ar.stream?.getTracks().forEach(t => t.stop()); ar.stream = null; ar.pose = null; ar.lock?.release?.(); ar.lock = null; }
// 늘 가장 새로 찍힌 장면만 보낸다. 줄을 세우지 않으므로 화면이 뒤처지지 않는다
function send() {
  const shot = shots.find(c => c !== ar.sent); shot.getContext('2d').drawImage(video, 0, 0, shot.width, shot.height); ar.fresh = false; ar.busy = true; ar.sent = shot; ar.sentT = ar.frameT;
  ar.extraT = ar.frameT; post('frame', shot);
}
function post(type, picture) {
  const m = { type, id: ar.id, w: small.width, h: small.height }; smallCtx.drawImage(picture, 0, 0, small.width, small.height);
  if (small.transferToImageBitmap) { m.image = small.transferToImageBitmap(); ar.worker.postMessage(m, [m.image]); } // 사진을 숫자로 바꾸는 일도 워커에 맡긴다
  else { m.buf = smallCtx.getImageData(0, 0, small.width, small.height).data.buffer; ar.worker.postMessage(m, [m.buf]); }
}
function onFrame() { // 카메라가 새 장면을 찍을 때마다
  const now = performance.now(); ar.camFps = (ar.camFps || 30) * 0.95 + 50 / Math.max(5, now - ar.frameT); ar.frameT = now; ar.fresh = true; sizeCamera();
  if (ar.preview || (ar.on && !ar.pose)) camCtx.drawImage(video, 0, 0, view.ar[0], view.ar[1]); // 큐브를 찾는 동안에는 카메라 화면을 그대로 보여 준다
  if (ar.on && !ar.busy) send();
  else if (ar.on && !ar.pose && now - ar.extraT > 90) { ar.extraT = now; post('extra', video); } // 처음 찾는 데는 시간이 걸리므로, 그사이 장면도 보내 두면 찾자마자 지금 위치까지 따라잡는다
}
function watchCamera(stream) { if (!video.requestVideoFrameCallback) return; const next = () => { if (ar.stream !== stream) return; video.requestVideoFrameCallback(next); onFrame(); }; video.requestVideoFrameCallback(next); }
function onWorker({ data: m }) {
  if (m.type !== 'pose') return; ar.busy = false; if (m.error) console.warn('tracker', m.error); if (m.id !== ar.id || !ar.on) return;
  const shot = ar.sent, dt = Math.min(0.1, Math.max(0.001, (ar.sentT - ar.lastT) / 1000)), now = ar.lastT = ar.sentT, shown = performance.now(); ar.delay = (ar.delay || 50) * 0.9 + 0.1 * (shown - now); ar.info = m; ar.fps = (ar.fps || 15) * 0.9 + 0.1 / Math.max(dt, 0.01);
  if (m.pose && !m.found || ar.pose) camCtx.drawImage(shot, 0, 0); setLens(m.fRatio); if (ar.fresh) send();
  if (m.found) { hint(''); return; } // 처음 찾은 장면은 이미 지나간 것이라, 바로 다음 장면부터 붙인다
  if (m.pose) { // 인식 결과와 같은 순간의 사진을 배경으로 써서 큐브가 밀려 보이지 않게 한다
    const o = ar.pose, d = o ? G.rotAngle(o.R, m.pose.R) * 12 + Math.hypot(...m.pose.t.map((v, i) => v - o.t[i])) * 12 : 9, a = Math.min(1, 0.5 + d);
    ar.pose = o && a < 1 ? { t: o.t.map((v, i) => v + a * (m.pose.t[i] - v)), R: G.orthonormalize(o.R.map((v, i) => v + a * (m.pose.R[i] - v))) } : m.pose; ar.seenT = now;
    if (m.fKnown && !ar.lensSaved) { ar.lensSaved = true; store.set('lens', m.fRatio); }
  } else if (now - ar.seenT > 250) ar.pose = null;
  cube.visible = !!ar.pose; if (ar.pose) setPose(ar.pose); if (m.pose && $('sheet').hidden) advance(ar.pose, dt);
  hint(ar.pose ? ballHint(ar.pose) : `${MY_CUBE}를 화면 가운데에 비춰 주세요${PAPER && now - ar.seenT > 4000 ? '. 양옆을 잡고 까만 무늬가 다 보이게 해요' : ''}`); $('fps').hidden = false; $('fps').textContent = `초당 ${Math.round(ar.fps)}장 (카메라 ${Math.round(ar.camFps)}장) · 반응 ${(ar.delay / 1000).toFixed(2)}초`; draw();
}
const ballHint = pose => game && !game.done && G.facing(pose, game.ball.f) < 0.12 ? '구슬은 다른 면에 있어요. 큐브를 돌려 보세요' : '';

async function startAR(i) {
  if (!store.get('safe', false)) { if (!await ask('주변을 살펴 주세요', 'AR로 놀 때는 앉아서, 앞에 물건이나 사람이 없는 곳에서 해요.\n어린이는 어른과 함께해 주세요.\n카메라 영상은 이 기기 안에서만 쓰고 보내지 않아요.', '알겠어요', '그만')) return; store.set('safe', true); }
  show('play'); newGame(i); cube.visible = false; draw(); hint('카메라를 준비하고 있어요'); const id = ++ar.id, gone = () => ar.id !== id || screen !== 'play' || mode !== 'ar';
  const fail = async (title, text) => { closeCamera(); openLevels(); if (await ask(title, text, '3D로 놀기', '닫기')) { setMode('3d'); start(i); } };
  try { await openCamera(); } catch (e) { return fail('카메라가 필요해요', e.name === 'NotFoundError' ? '이 기기에서 카메라를 찾지 못했어요.' : PAPER ? '카메라를 열 수 없어요. 노트북 크롬에서 이 파일을 열고, 주소창 옆에서 카메라를 허용해 주세요.\n태블릿은 파일이 아니라 https로 시작하는 주소로 열어야 해요.' : '카메라를 열 수 없어요. 크롬에서 이 페이지를 열고 카메라를 허용해 주세요.\nClaude 앱 안에서는 카메라가 열리지 않아요.'); }
  if (gone()) return closeCamera(); ar.preview = true;
  try { await loadEngine(p => { if (!gone()) hint(p < 99 ? `인식 엔진을 불러오고 있어요. ${p}%` : '큐브 무늬를 익히고 있어요'); }); } catch (e) { console.error(e); return fail('인식 엔진을 못 불러왔어요', '인터넷 연결을 확인하고 다시 해 주세요.\n(' + e.message + ')'); }
  if (gone()) return closeCamera(); ar.preview = false; ar.busy = false; ar.fresh = false; ar.lastT = performance.now(); ar.worker.postMessage({ type: 'lose' }); ar.on = true;
}

// ---------- 흐름 ----------
const setMode = m => { mode = m; store.set('mode', m); document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m)); };
const setLook = l => { look = l; store.set('look', l); body.dataset.style = l; document.querySelectorAll('[data-look]').forEach(b => b.setAttribute('aria-pressed', b.dataset.look === l)); };
function openLevels() {
  closeCamera(); show('levels'); setMode(mode); body.style.removeProperty('--glow'); const best = store.get('best', {});
  $('list').replaceChildren(...LEVELS.map(([name, n], i) => { const li = document.createElement('li'), b = document.createElement('button'), t = document.createElement('b'), s = document.createElement('small'), r = best[i]; if (look === 'neon') b.style.setProperty('--glow', GLOWS[i]); else b.style.background = COLORS[i]; t.textContent = `${i + 1}. ${name}`; s.textContent = r ? `${'★'.repeat(r.n)}${'☆'.repeat(3 - r.n)} ${r.t.toFixed(1)}초` : `한 면 ${n}×${n}칸`; b.append(t, s); b.onclick = () => start(i); li.append(b); return li; }));
}
const start = i => { if (mode === 'ar') return startAR(i); show('play'); cube.visible = true; newGame(i); };
$('goAR').onclick = () => { setMode('ar'); openLevels(); }; $('go3D').onclick = () => { setMode('3d'); openLevels(); };
document.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => setMode(b.dataset.mode); });
document.querySelectorAll('[data-look]').forEach(b => { b.onclick = () => { setLook(b.dataset.look); openLevels(); }; });
document.querySelectorAll('.back').forEach(b => { b.onclick = () => { hint(''); if (b.dataset.to === 'home') goHome(); else openLevels(); }; });
$('retry').onclick = () => newGame(level);
function goHome() { closeCamera(); show('home'); game = null; const m = new Maze(3, 11, look === 'neon'); buildMaze(m, 0); onFace(pieces.ball, m.cell(0, 1, 1), m, m.size.r); cube.visible = true; view3D.R = G.expSO3([0.5, 0.62, 0.12]); }
document.addEventListener('visibilitychange', () => { last = ar.lastT = performance.now(); if (!document.hidden && ar.stream) video.play().catch(() => {}); });

let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop); watchSpeed((now - last) / 1000); const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  if (body.classList.contains('ar')) {
    if (ar.stream && video.readyState > 1 && !video.requestVideoFrameCallback && video.currentTime !== ar.at) { ar.at = video.currentTime; onFrame(); }
    return;
  }
  if (screen === 'levels') return;
  if (screen === 'home') { if (!matchMedia('(prefers-reduced-motion:reduce)').matches) view3D.turn([0, dt * 0.35, 0]); }
  else if ($('sheet').hidden) { const k = c => keys.has(c) ? 1 : 0, s = dt * 1.9; view3D.turn([s * (k('ArrowDown') - k('ArrowUp')), s * (k('ArrowLeft') - k('ArrowRight')), s * (k('KeyE') - k('KeyQ') + view3D.roll)]); advance(view3D, dt); hint(ballHint(view3D) || (game && game.time < 5 && level === 0 ? '큐브를 밀어서 돌리고, 아래 단추로 기울여요' : '')); }
  setPose(view3D); draw();
}
globalThis.__cube = { ar, fx, view3D, get game() { return game; }, get screen() { return screen; } }; // 자동 시험에서 상태를 읽는 용도
setLook(look); goHome(); requestAnimationFrame(loop);
