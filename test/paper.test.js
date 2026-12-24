// 실행: node test/paper.test.js   [조건 번호]   (종이 큐브 추적기를 흔들리고 손가락에 가린 가상 영상으로 확인)
require('../js/geometry.js'); const { AR } = require('../vendor/js-aruco2/aruco.js'); globalThis.AR = AR; require('../js/paper-tracker.js');
const { makeScene, rng } = require('./synth.js'), G = globalThis.Geo, S = 480;
// 전개도와 같은 무늬를 그린다: 한 면 60, 무늬 46, 여백 7. 뒤 면만 위아래가 뒤집힌다
const codes = new AR.Dictionary('ARUCO_MIP_36h12').codeList, faces = []; // synth의 면 순서: 앞, 오른쪽, 뒤, 왼쪽, 위, 아래
for (let f = 0; f < 6; f++) { const id = [1, 5, 3, 4, 0, 2][f], p = new Uint8Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  let u = (x + .5) / S * 60 - 7, v = (y + .5) / S * 60 - 7; if (f === 2) { u = 46 - u; v = 46 - v; } const i = Math.floor(u / 5.75), j = Math.floor(v / 5.75);
  p[y * S + x] = i < 0 || j < 0 || i > 7 || j > 7 ? 245 : i > 0 && j > 0 && i < 7 && j < 7 && codes[id][(j - 1) * 6 + i - 1] === '1' ? 245 : 18; } faces.push(p); }
// [이름, 너비, 높이, 진짜 화각, 거리, 장면 간격, 잡음, 손가락이 무늬를 크게 가리는지]
const CASES = [['노트북 웹캠', 640, 480, 0.88, 3.6, 2, 10, false], ['휴대폰', 480, 640, 0.76, 2.9, 2, 10, false], ['멀리', 640, 480, 0.88, 5.5, 2, 10, false], ['느린 기기', 640, 480, 0.8, 3.6, 5, 16, false], ['무늬를 가림', 640, 480, 0.88, 3.1, 2, 10, true]];
// 전개도에서 맞닿은 변이 접은 큐브에서도 같은 자리인지: 위-앞-아래-뒤가 세로로, 왼쪽·오른쪽이 앞의 양옆
{ const at = globalThis.PaperTracker.at, near = (a, b) => { if (G.norm(G.add(a, G.scale(b, -1))) > 1e-9) throw new Error('전개도와 큐브가 어긋남'); };
  for (const s of [0, .3, 1]) { near(at(4, s, 1), at(0, s, 0)); near(at(0, s, 1), at(5, s, 0)); near(at(5, s, 1), at(2, s, 0)); near(at(3, 1, s), at(0, 0, s)); near(at(1, 0, s), at(0, 1, s)); } }
(async () => { const cv = await require('../vendor/opencv.js'); let ok = true;
  for (const [name, w, h, lens, far, step, noise, fingers] of process.argv[2] ? [CASES[+process.argv[2]]] : CASES) {
    const s = makeScene(cv, w, h, lens, { faces, size: S, hold: !fingers, fingers, after: 20, blur: 0.7, noise }), r0 = rng(far * 100 | 0), ph = [r0() * 6, r0() * 6, r0() * 6];
    const P = k => ({ R: G.mulM(G.expSO3([0.4 * Math.sin(k / 17 + ph[0]) + 0.3, 0.2 * Math.sin(k / 11 + ph[1]), 0.35 * Math.sin(k / 15 + ph[2])]), G.mulM(G.expSO3([k > 300 ? 2 * Math.PI * (k - 300) / 300 : 0, 0, 0]), G.expSO3([0, k < 300 ? 2 * Math.PI * k / 300 : 0, 0]))), t: [0.2 * Math.sin(k / 10), 0.12 * Math.sin(k / 14), far + 0.3 * Math.sin(k / 25)] });
    const shoot = k => { const a = s.frame(P(k), k), b = s.frame(P(k + 0.4), k + 7); for (let i = 0; i < a.length; i++) a[i] = (a[i] + b[i]) / 2; return a; }; // 흔들린 사진
    const tr = new globalThis.PaperTracker(); let lost = 0, bad = 0, n = 0, ms = 0; const err = [], px = [];
    for (let k = 0; k < 600; k += step) { const f = shoot(k), t = performance.now(), r = tr.process(f, w, h); ms += performance.now() - t; n++; if (process.env.LOG && !r.pose) console.log('lost', k, [0,1,2,3,4,5].map(i => G.facing(P(k), i).toFixed(2)).join(' '), tr.read(null).map(m => m.face)); if (!r.pose) { lost++; continue; } const real = P(k + 0.2), e = G.rotAngle(real.R, r.pose.R) * 57.3; err.push(e); if (e > 12) { bad++; if (process.env.LOG) console.log('bad', k, e.toFixed(0), r.score, r.rms.toFixed(2), r.inliers, [0,1,2,3,4,5].map(i => G.facing(real, i).toFixed(2)).join(' ')); }
      let m = 0; for (let i = 0; i < 6; i++) if (G.facing(real, i) > 0) { const a = G.project(real, lens * Math.max(w, h), w / 2, h / 2, G.facePoint(i, .5, .5)), b = G.project(r.pose, r.fRatio * Math.max(w, h), w / 2, h / 2, G.facePoint(i, .5, .5)); m = Math.max(m, Math.hypot(a[0] - b[0], a[1] - b[1])); } px.push(m); }
    const mid = (a, q) => +a.sort((x, y) => x - y)[Math.min(a.length - 1, a.length * q | 0)].toFixed(2), res = { lost: +(lost / n).toFixed(3), bad, deg: mid(err, .5), deg95: mid(err, .95), px: mid(px, .5), px95: mid(px, .95), ms: +(ms / n).toFixed(1), lens: +tr.fRatio.toFixed(3) };
    console.log(name, JSON.stringify(res)); ok = ok && res.lost < (fingers ? 0.2 : 0.05) && bad <= n * 0.01 && res.deg95 < 4;
  }
  const empty = new Uint8ClampedArray(640 * 480 * 4).map(() => Math.random() * 255), tr = new globalThis.PaperTracker(); if (tr.process(empty, 640, 480).pose) { ok = false; console.log('빈 화면에서 큐브를 봤다'); }
  console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1); })().catch(e => { console.error(e); process.exit(1); });
