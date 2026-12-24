// 실행: node test/tracker.test.js [clean|realistic|portrait]   (가상 큐브로 등록 → 면 학습 → 추적 정확도 확인)
const path = require('path'); require('../js/geometry.js'); require('../js/tracker.js');
const { makeScene } = require('./synth.js'), G = globalThis.Geo;
const load = async () => { const m = require('../vendor/opencv.js'); const c = await m; return c.Mat ? c : new Promise(r => { c.onRuntimeInitialized = () => r(c); }); };
// 손으로 큐브를 돌리는 움직임: 옆으로 한 바퀴, 위아래로 한 바퀴
const path3 = k => { const a = k < 260 ? 2 * Math.PI * k / 260 : 0, b = k >= 260 ? 2 * Math.PI * (k - 260) / 260 : 0; const wob = [0.45 * Math.sin(k / 17) + .35, 0.12 * Math.sin(k / 11), 0.25 * Math.sin(k / 23)];
  return { R: G.mulM(G.expSO3(wob.map(x => x * Math.min(1, k / 20))), G.mulM(G.expSO3([b, 0, 0]), G.expSO3([0, a, 0]))), t: [.12 * Math.sin(k / 13), .1 * Math.cos(k / 19) - .1, 3.1 + .4 * Math.sin(k / 29)] }; };
async function run(cv, name, w, h, fr, opt) {
  const s = makeScene(cv, w, h, fr, opt), tr = new globalThis.CubeTracker(cv), p0 = path3(0), f0 = s.frame(p0);
  const quad = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b], i) => { const p = G.project(p0, s.f, w / 2, h / 2, G.facePoint(0, a, b)); return [p[0] + [1, -1, 1, -1][i] * (opt.tap || 0), p[1] + [-1, 1, 1, -1][i] * (opt.tap || 0)]; });
  console.assert(tr.setRoot(f0, w, h, quad), 'root');
  let found = 0, tot = 0, ang = [], px = [], ms = [], learned = {};
  for (let k = 0; k < 1040 * 1; k++) {
    const P = path3(k % 520), fr2 = s.frame(P, k), t = performance.now(), r = tr.process(fr2, w, h); ms.push(performance.now() - t);
    const nf = r.mask.filter(Boolean).length; if (!learned[nf]) learned[nf] = k;
    if (process.env.V && k % 20 === 0) console.log(k, nf, r.fRatio.toFixed(2), r.pose ? (G.rotAngle(P.R, r.pose.R) * 57.3).toFixed(1) : '-', r.inliers);
    if (k >= 520) { tot++; if (r.pose) { found++; ang.push(G.rotAngle(P.R, r.pose.R) * 57.3); let e = 0; for (let c = 0; c < 8; c++) { const X = [c & 1 ? .5 : -.5, c & 2 ? .5 : -.5, c & 4 ? .5 : -.5], a = G.project(P, s.f, w / 2, h / 2, X), b = G.project(r.pose, r.fRatio * Math.max(w, h), w / 2, h / 2, X); e = Math.max(e, Math.hypot(a[0] - b[0], a[1] - b[1])); } px.push(e); } }
  }
  const q = (a, p) => +[...a].sort((x, y) => x - y)[Math.floor(a.length * p)]?.toFixed(2);
  console.log(name, JSON.stringify({ found: +(found / tot).toFixed(3), f: [fr, +tr.fRatio.toFixed(3)], learned, angMed: q(ang, .5), ang95: q(ang, .95), pxMed: q(px, .5), px95: q(px, .95), msMed: q(ms, .5), ms95: q(ms, .95) }));
  return found / tot > .9 && q(px, .5) < 12 && tr.mask.every(Boolean);
}
load().then(async cv => { let ok = true;
  const C = { clean: [640, 480, .78, {}], realistic: [640, 480, .72, { fingers: true, noise: 22, blur: 1, tap: 3 }], portrait: [480, 640, .95, { fingers: true, noise: 14, blur: .8, tap: 2 }] };
  for (const k of process.argv[2] ? [process.argv[2]] : Object.keys(C)) ok = await run(cv, k, ...C[k]) && ok;
  console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1); }).catch(e => { console.error(e); process.exit(1); });
