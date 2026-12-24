// 종이 큐브 추적기. 여섯 면에 ArUco 무늬(ARUCO_MIP_36h12, 0~5번)가 있는 정육면체를 카메라 영상에서 찾는다.
// 순서: 무늬를 읽어 대강의 자세를 구하고(js-aruco2), 무늬 테두리의 흑백 경계에 자세를 정밀하게 맞춘다.
// 무늬를 못 읽은 장면(흔들림, 손가락)에서는 직전 자세에서 테두리만 다시 맞춰 이어 간다.
(function (root) {
  const G = root.Geo, A = 7 / 60, B = 53 / 60, CELL = (B - A) / 8;
  // 무늬 번호 → geometry.js의 면 번호. 뒤 면은 전개도를 접으면 위아래가 뒤집힌다
  const FACE_OF = [4, 0, 5, 2, 3, 1], ID_OF = FACE_OF.reduce((o, f, id) => { o[f] = id; return o; }, []);
  const at = (face, s, t) => face === 2 ? G.facePoint(face, 1 - s, 1 - t) : G.facePoint(face, s, t);
  const homography = (from, to) => { // 네 점 대응
    const M = [], b = []; from.forEach(([s, t], i) => { const { x, y } = to[i]; M.push([s, t, 1, 0, 0, 0, -s * x, -t * x], [0, 0, 0, s, t, 1, -s * y, -t * y]); b.push(x, y); });
    const h = G.solve(M, b, 8); return h && [...h, 1];
  };
  // 경계선 맞춤: 점마다 '선에서 벗어난 거리'만 줄인다. 선을 따라 미끄러지는 오차는 세지 않는다
  function refineLines(pose, m, f, cx, cy, iters, k0) {
    let { R, t } = pose;
    for (let it = 0; it < iters; it++) {
      const k = Math.max(0.8, k0 * 0.6 ** it), H = Array.from({ length: 6 }, () => new Array(6).fill(0)), g = new Array(6).fill(0);
      for (const { X, x: u, y: v, nx, ny } of m) {
        const q = G.mulV(R, X), x = q[0] + t[0], y = q[1] + t[1], z = q[2] + t[2]; if (z < 0.1) continue;
        const e = nx * (f * x / z + cx - u) + ny * (f * y / z + cy - v), w = 1 / (1 + e * e / (k * k)), a = nx * f / z, b = ny * f / z, c = -(a * x + b * y) / z;
        const J = [c * q[1] - b * q[2], a * q[2] - c * q[0], b * q[0] - a * q[1], a, b, c];
        for (let r = 0; r < 6; r++) { g[r] -= w * J[r] * e; for (let s = r; s < 6; s++) H[r][s] += w * J[r] * J[s]; }
      }
      for (let r = 0; r < 6; r++) { for (let c = 0; c < r; c++) H[r][c] = H[c][r]; H[r][r] = H[r][r] * 1.001 + 1e-3; }
      const d = G.solve(H, g, 6); if (!d || d.some(v => !isFinite(v))) return null;
      R = G.mulM(G.expSO3(d.slice(0, 3)), R); t = G.add(t, d.slice(3)); if (G.norm(d) < 1e-6) break;
    }
    return { R: G.orthonormalize(R), t };
  }
  const lineError = (pose, m, f, cx, cy) => { let s = 0, n = 0; for (const p of m) { const q = G.project(pose, f, cx, cy, p.X), e = p.nx * (q[0] - p.x) + p.ny * (q[1] - p.y); if (Math.abs(e) < 2.5) { s += e * e; n++; } } return { n, rms: n ? Math.sqrt(s / n) : 9 }; };

  class PaperTracker {
    constructor() { this.reader = new root.AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12', maxHammingDistance: 4 }); this.codes = this.reader.dictionary.codeList; this.setFaces({}); }
    setFaces(data) { this.fRatio = data.fRatio || 0.8; this.fKnown = !!data.fRatio; this.keys = []; this.rounds = 0; this.lose(); return true; }
    lose() { this.pose = null; this.vel = null; this.misses = 0; }
    load(rgba, w, h) {
      if (!this.gray || this.gray.length !== w * h) this.gray = new Uint8Array(w * h);
      const g = this.gray; for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
      this.rgba = rgba; this.w = w; this.h = h; this.cx = w / 2; this.cy = h / 2; this.f = this.fRatio * Math.max(w, h);
    }
    light(x, y) { // 부드럽게 읽은 밝기. 화면 밖이면 -1
      const { w, h, gray: g } = this; x -= 0.5; y -= 0.5; if (!(x >= 0 && y >= 0 && x < w - 1 && y < h - 1)) return -1;
      const i = x | 0, j = y | 0, a = x - i, b = y - j, k = j * w + i; return (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + w] * (1 - a) + g[k + w + 1] * a) * b;
    }
    see(pose, face, s, t) { const p = G.project(pose, this.f, this.cx, this.cy, at(face, s, t)); return p; }
    // 큐브가 있을 자리만 잘라서 무늬를 읽으면 빠르다
    region(pose) {
      if (!pose) return [0, 0, this.w, this.h]; let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
      for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) { const p = G.project(pose, this.f, this.cx, this.cy, [x, y, z]); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
      const m = 0.2 * Math.max(x1 - x0, y1 - y0); x0 = Math.max(0, Math.floor(x0 - m)); y0 = Math.max(0, Math.floor(y0 - m)); x1 = Math.min(this.w, Math.ceil(x1 + m)); y1 = Math.min(this.h, Math.ceil(y1 + m));
      return x1 - x0 > 40 && y1 - y0 > 40 ? [x0, y0, x1 - x0, y1 - y0] : [0, 0, this.w, this.h];
    }
    read(near) { // 무늬 읽기 → [{ face, corners }]
      const [x0, y0, w, h] = this.region(near); let data = this.rgba;
      if (w !== this.w || h !== this.h) { data = new Uint8ClampedArray(4 * w * h); for (let y = 0; y < h; y++) data.set(this.rgba.subarray(4 * ((y + y0) * this.w + x0), 4 * ((y + y0) * this.w + x0 + w)), 4 * w * y); }
      const best = {}; for (const m of this.reader.detectImage(w, h, data)) if (m.id < 6 && !(best[m.id]?.hammingDistance <= m.hammingDistance)) best[m.id] = m;
      return Object.values(best).map(m => ({ face: FACE_OF[m.id], corners: m.corners.map(c => ({ x: c.x + x0 + 0.5, y: c.y + y0 + 0.5 })) }));
    }
    guess(marks, near) { // 읽은 무늬들의 모서리로 자세 후보를 만든다
      const obj = [], img = [], Q = [[A, A], [B, A], [B, B], [A, B]], out = []; for (const m of marks) m.corners.forEach((c, i) => { obj.push(...at(m.face, ...Q[i])); img.push(c.x, c.y); });
      for (const m of marks) {
        const H = homography(m.face === 2 ? Q.map(([s, t]) => [1 - s, 1 - t]) : Q, m.corners); if (!H) continue; const p = G.poseFromHomography(H, m.face, this.f, this.cx, this.cy);
        for (const q of [p, G.flipPose(p, m.face)]) { const r = q && G.refinePose(q, obj, img, this.f, this.cx, this.cy, 12, 12, 2); if (r && r.t[2] > 0.8 && r.t[2] < 25 && marks.some(k => G.facing(r, k.face) > 0.05)) out.push(r); }
      }
      if (near) out.push(near); return out;
    }
    edges(pose, reach) { // 보이는 무늬의 테두리마다 안쪽이 검고 바깥이 흰 경계를 찾는다
      const out = [];
      for (let face = 0; face < 6; face++) {
        if (G.facing(pose, face) < 0.12) continue;
        for (let side = 0; side < 4; side++) for (let k = 0; k < 11; k++) {
          const u = A + (B - A) * (k + 0.5) / 11, st = side === 0 ? [u, A] : side === 1 ? [B, u] : side === 2 ? [u, B] : [A, u], d = [[0, -1], [1, 0], [0, 1], [-1, 0]][side];
          const p = this.see(pose, face, ...st), a = this.see(pose, face, st[0] + (side % 2 ? 0 : 0.01), st[1] + (side % 2 ? 0.01 : 0)), o = this.see(pose, face, st[0] + d[0] * 0.05, st[1] + d[1] * 0.05);
          let nx = a[1] - p[1], ny = p[0] - a[0]; const l = Math.hypot(nx, ny); if (l < 1e-6) continue; nx /= l; ny /= l; let gap = nx * (o[0] - p[0]) + ny * (o[1] - p[1]); if (gap < 0) { nx = -nx; ny = -ny; gap = -gap; }
          const lim = Math.min(reach, Math.max(2, gap * 1.6)), n = Math.ceil(lim) * 2 + 1, v = []; let bi = 0, bv = 0; // gap: 무늬 폭의 5%쯤. 옆 경계로 건너뛰지 않게 찾는 폭을 묶는다
          for (let i = 0; i < n + 4; i++) v.push(this.light(p[0] + nx * (i - (n + 3) / 2) * lim * 2 / (n - 1), p[1] + ny * (i - (n + 3) / 2) * lim * 2 / (n - 1)));
          const s = i => v[i + 1] < 0 || v[i + 3] < 0 || v[i] < 0 || v[i + 4] < 0 ? 0 : (v[i + 3] + v[i + 4]) - (v[i] + v[i + 1]);
          for (let i = 0; i < n; i++) if (s(i) > bv) { bv = s(i); bi = i; } if (bv < 36) continue;
          const L = bi ? s(bi - 1) : bv, R = bi < n - 1 ? s(bi + 1) : bv, sub = L + R - 2 * bv < -1e-6 ? 0.5 * (L - R) / (L + R - 2 * bv) : 0, e = (bi + sub + 2 - (n + 3) / 2) * lim * 2 / (n - 1);
          out.push({ X: at(face, ...st), x: p[0] + nx * e, y: p[1] + ny * e, nx, ny, face });
        }
      }
      return out;
    }
    match(pose, face) { // 칸마다 검정·하양이 외운 무늬와 맞는 비율. 0.5면 우연, 1이면 완전히 같음
      const read = (x, y) => { const p = this.see(pose, face, A + CELL * (x + 0.5), A + CELL * (y + 0.5)); return this.light(p[0], p[1]); };
      const ink = [], paper = []; for (let i = 0; i < 8; i += 1) { for (const v of [read(i, 0), read(i, 7), read(0, i), read(7, i)]) if (v >= 0) ink.push(v); for (const v of [read(i, -0.75), read(i, 7.75), read(-0.75, i), read(7.75, i)]) if (v >= 0) paper.push(v); }
      if (ink.length < 20 || paper.length < 20) return 0; const mid = a => a.sort((x, y) => x - y)[a.length >> 1], lo = mid(ink), hi = mid(paper); if (hi - lo < 14) return 0;
      const code = this.codes[ID_OF[face]]; let ok = 0; for (let i = 0; i < 36; i++) ok += (read(i % 6 + 1, (i / 6 | 0) + 1) > (lo + hi) / 2) === (code[i] === '1'); return ok / 36;
    }
    fit(pose, reach) {
      let p = pose, m; for (const r of [reach, Math.max(3, reach / 2), 2.5]) { m = this.edges(p, r); if (m.length < 16) return null; p = refineLines(p, m, this.f, this.cx, this.cy, 5, r); if (!p || p.t[2] < 0.8) return null; }
      const e = lineError(p, m, this.f, this.cx, this.cy), seen = []; for (let i = 0; i < 6; i++) if (G.facing(p, i) > 0.22) { const s = this.match(p, i); if (s) seen.push({ face: i, s }); }
      const top = Math.max(0, ...seen.map(x => x.s)), sum = seen.reduce((a, x) => a + G.facing(p, x.face) * (x.s - 0.6), 0); if (top < 0.77 || sum <= 0 || e.n < 14 || e.n < 0.4 * m.length) return null;
      return { pose: p, m, n: e.n, rms: e.rms, score: top, cost: e.rms + 1.5 * (1 - e.n / m.length) - sum, faces: seen.filter(x => x.s > 0.85).map(x => x.face) };
    }
    calibrate(r) { // 두 면 이상 보이는 장면을 모아 카메라 화각을 알아낸다
      if (r.faces.filter(i => G.facing(r.pose, i) > 0.35).length < 2 || r.rms > 1) return;
      if (this.keys.every(k => G.rotAngle(k.pose.R, r.pose.R) > 0.12)) this.keys.push({ pose: r.pose, m: r.m }); if (this.keys.length < 8) return;
      const L = Math.max(this.w, this.h), cost = q => this.keys.reduce((s, k) => { const p = refineLines({ R: k.pose.R, t: [k.pose.t[0], k.pose.t[1], k.pose.t[2] * q / this.fRatio] }, k.m, q * L, this.cx, this.cy, 10, 3); if (!p) return s + 9; const e = lineError(p, k.m, q * L, this.cx, this.cy); return s + e.rms ** 2 + 6 * (1 - e.n / k.m.length); }, 0) + ((q - 0.8) / 0.1) ** 2 * 0.01;
      let best = 0.8, bc = 1e9; for (let q = 0.5; q < 1.5; q += 0.05) { const v = cost(q); if (v < bc) { bc = v; best = q; } }
      const l = cost(best - 0.05), u = cost(best + 0.05); if (l + u - 2 * bc > 1e-9) best += Math.max(-0.05, Math.min(0.05, 0.025 * (l - u) / (l + u - 2 * bc)));
      this.pose = { R: this.pose.R, t: [this.pose.t[0], this.pose.t[1], this.pose.t[2] * best / this.fRatio] }; this.fRatio = best; this.keys = []; this.fKnown = ++this.rounds >= 3;
    }
    process(rgba, w, h, follow) {
      this.load(rgba, w, h); const before = this.pose, next = before && this.vel ? { R: G.mulM(this.vel.R, before.R), t: G.add(before.t, this.vel.t) } : before; let r = null;
      const choose = (list, reach) => { for (const p of list) { const q = this.fit(p, reach); if (!q) continue; if (q.score < 0.91 && !(before && G.rotAngle(q.pose.R, next.R) < 0.35)) continue; if (before) q.cost += 0.6 * Math.min(1, G.rotAngle(q.pose.R, next.R)); if (!r || q.cost < r.cost) r = q; } };
      if (!(follow && !before)) {
        let marks = this.read(before); if (marks.length) choose(this.guess(marks), 4);
        if (!r && before) choose([next, before], 16);
        if (!r && before && !follow) { marks = this.read(null); if (marks.length) choose(this.guess(marks), 4); }
      }
      if (!r) { this.vel = null; if (before && ++this.misses > 3) this.lose(); return this.result(null); }
      const dt = before && !this.misses; this.vel = dt ? { R: G.mulM(r.pose.R, G.transpose(before.R)), t: G.add(r.pose.t, G.scale(before.t, -1)) } : null;
      this.misses = 0; this.pose = r.pose; if (!this.fKnown) this.calibrate(r); return this.result(r);
    }
    result(r) { return { pose: r && this.pose, fRatio: this.fRatio, fKnown: this.fKnown, inliers: r ? r.n : 0, rms: r ? r.rms : 0, score: r ? r.score : 0, found: false }; }
  }
  root.PaperTracker = PaperTracker; root.PaperTracker.at = at;
})(typeof self !== 'undefined' ? self : globalThis);
