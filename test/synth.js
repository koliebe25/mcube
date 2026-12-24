// 시험용 가상 큐브: 머지큐브와 비슷한 밀도의 무늬를 직접 그려 만든다 (실제 머지큐브 그림은 쓰지 않는다).
const T = 400;
function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function texture(cv, seed) {
  const r = rng(seed * 977 + 5), m = new cv.Mat(T, T, cv.CV_8UC1, new cv.Scalar(38)), c = () => new cv.Scalar(150 + r() * 50);
  const p = () => new cv.Point(Math.floor(r() * T), Math.floor(r() * T));
  for (let i = 0; i < 70; i++) { const a = p(), h = r() < .5, l = 15 + r() * 60; cv.line(m, a, new cv.Point(a.x + (h ? l : 0), a.y + (h ? 0 : l)), c(), 3 + Math.floor(r() * 5)); }
  for (let i = 0; i < 70; i++) cv.circle(m, p(), 3 + Math.floor(r() * 8), c(), r() < .5 ? -1 : 3);
  for (let i = 0; i < 25; i++) { const a = p(); cv.line(m, a, new cv.Point(a.x + 30 * (r() - .5) * 2, a.y + 30 * (r() - .5) * 2), c(), 4); }
  cv.circle(m, new cv.Point(200, 200), 45, new cv.Scalar(180), 9);
  cv.rectangle(m, new cv.Point(4, 4), new cv.Point(T - 4, T - 4), new cv.Scalar(170), 6);
  return m;
}
// 실제 큐브 무늬 파일(data/cube-faces.json, 저장소에는 없음)이 있으면 그것을, 없으면 그린 무늬를 쓴다
function loadFaces(cv) {
  try { const d = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../data/cube-faces.json'))); return { S: 224, faces: d.faces.map(f => new Uint8Array(Buffer.from(f, 'base64'))) }; } catch { /* 아래에서 만든다 */ }
  return { S: 224, faces: [1, 2, 3, 4, 5, 6].map(s => { const t = texture(cv, s), o = new cv.Mat(); cv.resize(t, o, new cv.Size(224, 224), 0, 0, cv.INTER_AREA); const p = new Uint8Array(o.data); t.delete(); o.delete(); return p; }) };
}
function makeScene(cv, w, h, fRatio, opt = {}) {
  const G = globalThis.Geo, f = fRatio * Math.max(w, h), tex = loadFaces(cv).faces.map(p => { const a = cv.matFromArray(224, 224, cv.CV_8UC1, p), b = new cv.Mat(); cv.resize(a, b, new cv.Size(T, T), 0, 0, cv.INTER_CUBIC); b.convertTo(b, -1, 0.62, 30); a.delete(); return b; }), r = rng(42);
  const bg = new cv.Mat(h, w, cv.CV_8UC1, new cv.Scalar(120));
  for (let i = 0; i < 60; i++) cv.rectangle(bg, new cv.Point(r() * w, r() * h), new cv.Point(r() * w, r() * h), new cv.Scalar(r() * 255), r() < .3 ? -1 : 2);
  cv.GaussianBlur(bg, bg, new cv.Size(5, 5), 0);
  return { f, frame(pose, k = 0) {
    const im = new cv.Mat(); bg.copyTo(im); const src = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, T, 0, T, T, 0, T]);
    for (let i = 0; i < 6; i++) {
      const a = G.facing(pose, i); if (a <= 0.02) continue;
      const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => G.project(pose, f, w / 2, h / 2, G.facePoint(i, s, t)).slice(0, 2));
      const d = cv.matFromArray(4, 1, cv.CV_32FC2, q.flat()), M = cv.getPerspectiveTransform(src, d), lit = new cv.Mat(), out = new cv.Mat(), mk = new cv.Mat(h, w, cv.CV_8UC1, new cv.Scalar(0));
      tex[i].convertTo(lit, -1, 0.55 + 0.45 * a, 12); cv.warpPerspective(lit, out, M, new cv.Size(w, h), cv.INTER_AREA);
      const poly = cv.matFromArray(4, 1, cv.CV_32SC2, q.flat().map(Math.round)); cv.fillConvexPoly(mk, poly, new cv.Scalar(255)); out.copyTo(im, mk);
      [d, M, lit, out, mk, poly].forEach(x => x.delete());
    }
    if (opt.fingers) { const c = G.project(pose, f, w / 2, h / 2, [-.5, .1, -.3]), e = G.project(pose, f, w / 2, h / 2, [.5, .2, -.2]); for (const [p, s] of [[c, 1], [e, -1]]) cv.ellipse(im, new cv.Point(p[0], p[1]), new cv.Size(h * .09, h * .035), s * 15, 0, 360, new cv.Scalar(165), -1); }
    if (opt.blur) cv.GaussianBlur(im, im, new cv.Size(3, 3), opt.blur);
    const rgba = new cv.Mat(); cv.cvtColor(im, rgba, cv.COLOR_GRAY2RGBA); const d = new Uint8ClampedArray(rgba.data); im.delete(); rgba.delete(); src.delete();
    const rr = rng(k + 1), nz = opt.noise || 0; if (nz) for (let i = 0; i < d.length; i += 4) { const v = d[i] + (rr() + rr() - 1) * nz; d[i] = d[i + 1] = d[i + 2] = v; }
    return d; } };
}
module.exports = { makeScene, loadFaces, rng };
