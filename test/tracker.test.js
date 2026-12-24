// 실행: node test/tracker.test.js [조건 번호]
// 휴대폰처럼 느리고(띄엄띄엄 찍힘) 흔들리고 어둡고 손가락에 가린 가상 큐브 영상으로 추적기를 확인한다.
require('../js/geometry.js'); require('../js/tracker.js');
const { makeScene, loadFaces, rng } = require('./synth.js'), G = globalThis.Geo;
// [건너뛰는 장면 수, 대비, 거리, 움직임 번호]
const CASES = [[2, 0.6, 3.1, 1], [4, 0.4, 3.1, 2], [4, 0.4, 3.6, 4], [6, 0.5, 3.3, 5]];
async function run(cv, [step, contrast, size, seed]) {
  const w = 480, h = 640, s = makeScene(cv, w, h, 0.8, { fingers: true, blur: 0.8 }), r0 = rng(seed * 31), ph = [r0() * 6, r0() * 6, r0() * 6], nr = rng(9);
  const P = k => { const e = Math.min(1, k / 25), a = k < 300 ? 2 * Math.PI * k / 300 : 0, b = k >= 300 ? 2 * Math.PI * (k - 300) / 300 : 0, w3 = [(0.35 * Math.sin(k / 17 + ph[0]) + 0.3) * e, 0.15 * Math.sin(k / 9 + ph[1]) * e, 0.25 * Math.sin(k / 19 + ph[2]) * e];
    return { R: G.mulM(G.expSO3(w3), G.mulM(G.expSO3([b, 0, 0]), G.expSO3([0, a, 0]))), t: [0.15 * Math.sin(k / 10) * e, 0.12 * Math.sin(k / 14) * e, size + 0.3 * Math.sin(k / 25) * e] }; };
  const camera = k => { const n = 3, acc = new Float32Array(w * h), o = new Uint8ClampedArray(4 * w * h); for (let j = 0; j < n; j++) { const f = s.frame(P(k + j * 0.35)); for (let i = 0; i < acc.length; i++) acc[i] += f[4 * i] / n; } for (let i = 0; i < acc.length; i++) { o[4 * i] = o[4 * i + 1] = o[4 * i + 2] = 95 + (acc[i] - 95) * contrast + (nr() + nr() - 1) * 16; o[4 * i + 3] = 255; } return o; };
  const tr = new globalThis.CubeTracker(cv); if (!tr.setFaces(loadFaces())) throw new Error('faces'); let lost = 0, n = 0, ms = 0; const err = [];
  for (let k = 0; k < 600; k += step) { const f = camera(k), t = performance.now(), r = tr.process(f, w, h); ms += performance.now() - t; n++; if (r.pose) err.push(G.rotAngle(P(k + 0.35).R, r.pose.R) * 57.3); else lost++; }
  err.sort((a, b) => a - b); const res = { lost: +(lost / n).toFixed(3), errMed: +err[err.length >> 1].toFixed(2), err95: +err[Math.floor(err.length * 0.95)].toFixed(2), ms: +(ms / n).toFixed(1), lens: +tr.fRatio.toFixed(3) };
  console.log([step, contrast, size, seed].join(' '), JSON.stringify(res)); return res.lost < 0.12 && res.errMed < 2 && res.err95 < 6;
}
if (!loadFaces()) { console.log('SKIP: data/cube-faces.json 파일이 없어 인식 시험을 건너뜁니다'); process.exit(0); }
(async () => { const cv = await require('../vendor/opencv.js'); let ok = true; for (const c of process.argv[2] ? [CASES[+process.argv[2]]] : CASES) ok = await run(cv, c) && ok; console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1); })().catch(e => { console.error(e); process.exit(1); });
