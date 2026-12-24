// 시험용 가상 큐브 영상을 만든다.
const T = 400;
function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// 큐브 무늬 파일(data/cube-faces.json, 저장소에는 없음)을 읽는다. 없으면 null
function loadFaces() {
  const p = require('path').join(__dirname, '../data/cube-faces.json'), fs = require('fs'); if (!fs.existsSync(p)) return null;
  return { S: 224, faces: JSON.parse(fs.readFileSync(p)).faces.map(f => new Uint8Array(Buffer.from(f, 'base64'))) };
}
function makeScene(cv, w, h, fRatio, opt = {}) {
  const G = globalThis.Geo, f = fRatio * Math.max(w, h), N = opt.size || 224, tex = (opt.faces || loadFaces().faces).map(p => { const a = cv.matFromArray(N, N, cv.CV_8UC1, p), b = new cv.Mat(); cv.resize(a, b, new cv.Size(T, T), 0, 0, cv.INTER_CUBIC); b.convertTo(b, -1, 0.62, 30); a.delete(); return b; }), r = rng(42);
  const bg = new cv.Mat(h, w, cv.CV_8UC1, new cv.Scalar(120));
  for (let i = 0; i < 60; i++) cv.rectangle(bg, new cv.Point(r() * w, r() * h), new cv.Point(r() * w, r() * h), new cv.Scalar(r() * 255), r() < .3 ? -1 : 2);
  cv.GaussianBlur(bg, bg, new cv.Size(5, 5), 0);
  return { f, frame(pose, k = 0) {
    const im = new cv.Mat(); bg.copyTo(im); const src = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, T, 0, T, T, 0, T]);
    // 양옆 면을 손가락으로 잡은 모습. 그 면이 뒤에 있으면 큐브에 가려진다
    const hold = front => { if (opt.hold) for (const [x, i] of [[-.58, 3], [.58, 1]]) { if (G.facing(pose, i) > 0 !== front) continue; const p = G.project(pose, f, w / 2, h / 2, [x, .05, 0]), z = f / p[2]; cv.ellipse(im, new cv.Point(p[0], p[1]), new cv.Size(z * .17, z * .14), 0, 0, 360, new cv.Scalar(165), -1); } };
    hold(false);
    for (let i = 0; i < 6; i++) {
      const a = G.facing(pose, i); if (a <= 0.02) continue;
      const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => G.project(pose, f, w / 2, h / 2, G.facePoint(i, s, t)).slice(0, 2));
      const d = cv.matFromArray(4, 1, cv.CV_32FC2, q.flat()), M = cv.getPerspectiveTransform(src, d), lit = new cv.Mat(), out = new cv.Mat(), mk = new cv.Mat(h, w, cv.CV_8UC1, new cv.Scalar(0));
      tex[i].convertTo(lit, -1, 0.55 + 0.45 * a, 12); cv.warpPerspective(lit, out, M, new cv.Size(w, h), cv.INTER_AREA);
      const poly = cv.matFromArray(4, 1, cv.CV_32SC2, q.flat().map(Math.round)); cv.fillConvexPoly(mk, poly, new cv.Scalar(255)); out.copyTo(im, mk);
      [d, M, lit, out, mk, poly].forEach(x => x.delete());
    }
    hold(true);
    if (opt.fingers && k >= (opt.after || 0)) { const c = G.project(pose, f, w / 2, h / 2, [-.5, .1, -.3]), e = G.project(pose, f, w / 2, h / 2, [.5, .2, -.2]); for (const [p, s] of [[c, 1], [e, -1]]) cv.ellipse(im, new cv.Point(p[0], p[1]), new cv.Size(h * .09, h * .035), s * 15, 0, 360, new cv.Scalar(165), -1); }
    if (opt.blur) cv.GaussianBlur(im, im, new cv.Size(3, 3), opt.blur);
    const rgba = new cv.Mat(); cv.cvtColor(im, rgba, cv.COLOR_GRAY2RGBA); const d = new Uint8ClampedArray(rgba.data); im.delete(); rgba.delete(); src.delete();
    const rr = rng(k + 1), nz = opt.noise || 0; if (nz) for (let i = 0; i < d.length; i += 4) { const v = d[i] + (rr() + rr() - 1) * nz; d[i] = d[i + 1] = d[i + 2] = v; }
    return d; } };
}
module.exports = { makeScene, loadFaces, rng };
