// 머지큐브(또는 무늬가 많은 정육면체) 추적기.
// 사용자는 한 면만 등록한다. 나머지 면은 큐브를 돌리는 동안 이미 아는 면을 기준으로 스스로 배운다.
(function (root) {
  const G = root.Geo, S = 224, NAMES = 6, PRIOR = 0.25; // PRIOR: 일반 휴대폰 화각(0.78)으로 당기는 힘
  const popcnt = v => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

  class CubeTracker {
    constructor(cv) {
      this.cv = cv;
      this.orbFace = new cv.ORB(320, 1.25, 4, 12, 0, 2, cv.ORB_HARRIS_SCORE, 24, 8);
      this.orbFull = new cv.ORB(900, 1.2, 8, 20, 0, 2, cv.ORB_HARRIS_SCORE, 31, 12);
      this.matcher = new cv.BFMatcher(cv.NORM_HAMMING, false);
      this.none = new cv.Mat();
      this.gray = new cv.Mat(); this.prev = new cv.Mat();
      this.reset();
    }
    reset() {
      (this.faces || []).forEach(f => f && f.full.delete());
      this.faces = new Array(NAMES).fill(null);
      this.fRatio = 0.8; this.fKnown = false; this.keys = []; this.cand = {}; this.stage = 0; this.todo = []; this.fresh = null; this.lose(); this.version = 0;
    }
    lose() { this.pose = null; this.pts = null; this.misses = 0; this.good = 0; this.weak = 0; this.last = null; }
    get mask() { return this.faces.map(f => !!f); }

    // ---- 면 무늬 등록 ----
    describe(orb, mat) {
      const { cv } = this, kps = new cv.KeyPointVector(), d = new cv.Mat();
      orb.detectAndCompute(mat, this.none, kps, d);
      const n = kps.size(), xy = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { const p = kps.get(i).pt; xy[2 * i] = p.x; xy[2 * i + 1] = p.y; }
      kps.delete(); return { n, xy, d };
    }
    addFace(i, pixels) { // pixels: S×S 회색
      const { cv } = this, m = cv.matFromArray(S, S, cv.CV_8UC1, pixels), near = this.describe(this.orbFace, m), far = this.describe(this.orbFull, m);
      const face = { pixels: Uint8Array.from(pixels), xy: near.xy, n: near.n, desc: new Uint32Array(new Uint8Array(near.d.data).buffer), full: far.d, fullXY: far.xy, fullN: far.n, sharp: this.sharpness(m) };
      near.d.delete(); m.delete();
      if (face.n < 40 || face.fullN < 40) { face.full.delete(); return false; }
      if (this.faces[i]) this.faces[i].full.delete();
      this.faces[i] = face; this.version++; return true;
    }
    sharpness(m) {
      const { cv } = this, l = new cv.Mat(), a = new cv.Mat(), b = new cv.Mat();
      cv.Laplacian(m, l, cv.CV_16S); cv.meanStdDev(l, a, b); const v = b.data64F[0]; l.delete(); a.delete(); b.delete(); return v;
    }
    warp(src, quad, back) { // quad: 화면 px 네 점 (왼위, 오위, 오아래, 왼아래)
      const { cv } = this, a = cv.matFromArray(4, 1, cv.CV_32FC2, quad.flat()), b = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, S, 0, S, S, 0, S]);
      const M = cv.getPerspectiveTransform(a, b), out = new cv.Mat(); cv.warpPerspective(src, out, M, new cv.Size(S, S), cv.INTER_LINEAR);
      let H = null; if (back) { const m = cv.getPerspectiveTransform(b, a); H = Array.from(m.data64F); m.delete(); }
      a.delete(); b.delete(); M.delete(); return { out, H };
    }
    load(rgba, w, h) {
      const { cv } = this, m = cv.matFromImageData({ data: rgba, width: w, height: h });
      [this.prev, this.gray] = [this.gray, this.prev]; cv.cvtColor(m, this.gray, cv.COLOR_RGBA2GRAY); m.delete();
      this.w = w; this.h = h; this.cx = w / 2; this.cy = h / 2; this.f = this.fRatio * Math.max(w, h);
    }
    setRoot(rgba, w, h, quad) {
      this.reset(); this.load(rgba, w, h);
      const { out } = this.warp(this.gray, quad), ok = this.addFace(0, out.data); out.delete();
      return ok;
    }
    exportData() { return { S, fRatio: this.fRatio, fKnown: this.fKnown, stage: this.stage, faces: this.faces.map(f => f && f.pixels) }; }
    importData(d) {
      if (!d || d.S !== S) return false;
      this.reset(); d.faces.forEach((p, i) => p && this.addFace(i, p)); this.fRatio = d.fRatio; this.fKnown = d.fKnown; this.stage = 4 * (d.stage >= 4); return !!this.faces[0];
    }

    // ---- 처음 찾기 (화면 전체) ----
    detect() {
      const { cv, cx, cy, f } = this, cur = this.describe(this.orbFull, this.gray); let best = null;
      if (cur.n >= 20) for (let i = 0; i < NAMES; i++) {
        const F = this.faces[i]; if (!F) continue;
        const mm = new cv.DMatchVectorVector(); this.matcher.knnMatch(cur.d, F.full, mm, 2);
        const src = [], dst = [];
        for (let k = 0; k < mm.size(); k++) { const p = mm.get(k); if (p.size() > 1) { const a = p.get(0), b = p.get(1); if (a.distance < 70 && a.distance < 0.8 * b.distance) { src.push(F.fullXY[2 * a.trainIdx] / S, F.fullXY[2 * a.trainIdx + 1] / S); dst.push(cur.xy[2 * a.queryIdx], cur.xy[2 * a.queryIdx + 1]); } } p.delete(); }
        mm.delete();
        if (src.length < 20) continue;
        const A = cv.matFromArray(src.length / 2, 1, cv.CV_32FC2, src), B = cv.matFromArray(src.length / 2, 1, cv.CV_32FC2, dst), mk = new cv.Mat();
        const H = cv.findHomography(A, B, cv.RANSAC, 4, mk), inl = H.empty() ? 0 : cv.countNonZero(mk);
        if (inl >= 10 && (!best || inl > best.inl)) {
          const obj = [], img = [];
          for (let k = 0; k < mk.rows; k++) if (mk.data[k]) { obj.push(...G.facePoint(i, src[2 * k], src[2 * k + 1])); img.push(dst[2 * k], dst[2 * k + 1]); }
          const p0 = G.poseFromHomography(Array.from(H.data64F), i, f, cx, cy), opts = [p0, G.flipPose(p0, i)].filter(Boolean).map(p => G.refinePose(p, obj, img, f, cx, cy)).filter(p => p && p.t[2] > 0 && G.facing(p, i) > 0.1);
          for (const p of opts) { const e = G.reproj(p, obj, img, f, cx, cy, 6); if (e.inl.length >= 10 && (!best || best.face !== i || e.rms < best.rms)) best = { inl, rms: e.rms, pose: p, face: i }; }
        }
        A.delete(); B.delete(); mk.delete(); H.delete();
      }
      cur.d.delete(); return best && best.pose;
    }

    // ---- 움직임 예측 (이전 프레임의 점을 따라감) ----
    flow() {
      const { cv, pts } = this; if (!pts || pts.img.length < 16 || this.prev.empty() || this.prev.cols !== this.gray.cols || this.prev.rows !== this.gray.rows) return this.pose;
      const a = cv.matFromArray(pts.img.length / 2, 1, cv.CV_32FC2, pts.img), b = new cv.Mat(), st = new cv.Mat(), er = new cv.Mat();
      cv.calcOpticalFlowPyrLK(this.prev, this.gray, a, b, st, er, new cv.Size(17, 17), 3);
      const obj = [], img = []; for (let i = 0; i < st.rows; i++) if (st.data[i]) { obj.push(pts.obj[3 * i], pts.obj[3 * i + 1], pts.obj[3 * i + 2]); img.push(b.data32F[2 * i], b.data32F[2 * i + 1]); }
      a.delete(); b.delete(); st.delete(); er.delete();
      if (img.length < 16) return this.pose;
      const p = G.refinePose(this.pose, obj, img, this.f, this.cx, this.cy, 10, 20, 2);
      return p && p.t[2] > 0.5 && G.reproj(p, obj, img, this.f, this.cx, this.cy, 4).inl.length > 0.4 * img.length / 2 ? p : this.pose;
    }
    quad(pose, i) { return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => G.project(pose, this.f, this.cx, this.cy, G.facePoint(i, s, t)).slice(0, 2)); }
    inFrame(q, m) { return q.every(p => p[0] > m && p[1] > m && p[0] < this.w - m && p[1] < this.h - m); }

    // ---- 예상 위치에서 면을 펴서 무늬를 맞춘다 ----
    guided(pose, radius) {
      const obj = [], img = [], owner = [];
      for (let i = 0; i < NAMES; i++) {
        const F = this.faces[i]; if (!F || G.facing(pose, i) < 0.2) continue;
        const { out, H } = this.warp(this.gray, this.quad(pose, i), true), c = this.describe(this.orbFace, out); out.delete();
        const d = c.n ? new Uint32Array(new Uint8Array(c.d.data).buffer) : [];
        for (let a = 0; a < c.n; a++) {
          const x = c.xy[2 * a], y = c.xy[2 * a + 1]; let b1 = 999, b2 = 999, j1 = -1;
          for (let j = 0; j < F.n; j++) {
            const dx = F.xy[2 * j] - x, dy = F.xy[2 * j + 1] - y; if (dx * dx + dy * dy > radius * radius) continue;
            let h = 0; for (let k = 0; k < 8 && h < b2; k++) h += popcnt(d[8 * a + k] ^ F.desc[8 * j + k]);
            if (h < b1) { if (j1 < 0 || Math.hypot(F.xy[2 * j1] - F.xy[2 * j], F.xy[2 * j1 + 1] - F.xy[2 * j + 1]) > 3) b2 = b1; b1 = h; j1 = j; }
            else if (h < b2 && Math.hypot(F.xy[2 * j1] - F.xy[2 * j], F.xy[2 * j1 + 1] - F.xy[2 * j + 1]) > 3) b2 = h;
          }
          if (j1 >= 0 && b1 < 72 && b1 < 0.85 * b2) {
            const w = H[6] * x + H[7] * y + H[8];
            obj.push(...G.facePoint(i, F.xy[2 * j1] / S, F.xy[2 * j1 + 1] / S)); img.push((H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w); owner.push(i);
          }
        }
        c.d.delete();
      }
      return { obj, img, owner };
    }
    solveAt(pose, radius) {
      const m = this.guided(pose, radius); if (m.owner.length < 12) return null;
      const p = G.refinePose(pose, m.obj, m.img, this.f, this.cx, this.cy, 14, radius * 0.7, 1.2); if (!p || p.t[2] < 0.5) return null;
      const e = G.reproj(p, m.obj, m.img, this.f, this.cx, this.cy, 3), per = new Array(NAMES).fill(0); e.inl.forEach(i => per[m.owner[i]]++);
      let score = e.inl.length; // 보여야 하는데 안 보이는 면이 있으면 감점
      for (let i = 0; i < NAMES; i++) if (this.faces[i] && per[i] < 6 && G.facing(p, i) > 0.35 && this.inFrame(this.quad(p, i), 0)) score -= 0.35 * e.inl.length;
      return { pose: p, m, inl: e.inl, rms: e.rms, per, score, seen: per.map((n, i) => n >= 6 ? i : -1).filter(i => i >= 0) };
    }
    fit(pose, radius) {
      let a = this.solveAt(pose, radius); if (!a) return null;
      if (a.seen.length === 1) { // 한 면만 보이면 뒤집힌 해도 견줘 본다
        const q = G.flipPose(a.pose, a.seen[0]), b = q && this.solveAt(q, 9);
        if (b && G.rotAngle(a.pose.R, b.pose.R) > 0.05) {
          const da = G.rotAngle(a.pose.R, pose.R), db = G.rotAngle(b.pose.R, pose.R), cont = this.pose ? (db < da ? 1.08 : 0.93) : 1;
          if (b.score * cont / (0.6 + b.rms) > a.score / (0.6 + a.rms)) a = b;
        }
      }
      if (a.inl.length < 12 || a.inl.length < 0.3 * a.m.owner.length) return null;
      const obj = [], img = [], { m } = a;
      a.inl.forEach(i => { obj.push(m.obj[3 * i], m.obj[3 * i + 1], m.obj[3 * i + 2]); img.push(m.img[2 * i], m.img[2 * i + 1]); });
      return { pose: a.pose, obj, img, per: a.per, n: a.inl.length, rms: a.rms };
    }

    // ---- 카메라 화각 추정: 기울어진 장면을 모아 오차가 가장 작은 초점거리를 고른다 ----
    calibrate(r, prior = PRIOR) {
      const L = Math.max(this.w, this.h);
      if (this.keys.every(k => G.rotAngle(k.pose.R, r.pose.R) > 0.08)) this.keys.push({ pose: r.pose, obj: r.obj, img: r.img });
      if (this.keys.length < 7) return;
      const cost = q => this.keys.reduce((s, k) => { const f = q * L, p = G.refinePose({ R: k.pose.R, t: [k.pose.t[0], k.pose.t[1], k.pose.t[2] * q / this.fRatio] }, k.obj, k.img, f, this.cx, this.cy, 8, 3, 1.5); if (!p) return s + 9; const e = G.reproj(p, k.obj, k.img, f, this.cx, this.cy, 6); return s + e.rms * e.rms + 9 * (1 - e.inl.length / (k.img.length / 2)); }, 0) + ((q - 0.78) / 0.1) ** 2 * prior;
      let best = 0.8, bc = 1e9; const c = {};
      for (let q = 0.55; q < 1.5; q += 0.05) { const v = c[q.toFixed(2)] = cost(q); if (v < bc) { bc = v; best = q; } }
      const l = c[(best - 0.05).toFixed(2)], u = c[(best + 0.05).toFixed(2)]; if (l && u) best += 0.025 * (l - u) / (l + u - 2 * bc);
      const k = best / this.fRatio; this.fRatio = best; this.f = best * L; this.pose.t = [this.pose.t[0], this.pose.t[1], this.pose.t[2] * k]; this.fKnown = true; this.keys = []; this.version++; return true;
    }
    // ---- 다듬기: 여섯 면을 다 안 뒤, 두 면 이상 보이는 장면으로 화각과 무늬 위치를 한 번씩 더 맞춘다 ----
    polish(r, moved) {
      const strong = r.per.map((n, i) => n >= 25 ? i : -1).filter(i => i >= 0);
      if (strong.length < 2 || r.rms > 2) return;
      const step = this.stage || 0; if (step >= 4) return;
      if (step % 2 === 0) { if (this.calibrate(r, 0.02)) { this.stage = step + 1; this.todo = [0, 1, 2, 3, 4, 5]; } return; }
      if (moved > 6) return;
      const i = this.todo.find(i => strong.includes(i) && G.facing(r.pose, i) > 0.62), q = i !== undefined && this.quad(r.pose, i);
      if (!q || !this.inFrame(q, 3)) return;
      const { out } = this.warp(this.gray, q); if (this.sharpness(out) > 0.4 * this.faces[i].sharp && this.addFace(i, out.data)) { this.todo = this.todo.filter(k => k !== i); if (!this.todo.length) this.stage = step + 1; } out.delete();
    }
    // ---- 첫 면 바로잡기: 손으로 찍은 네 모서리는 조금씩 틀린다 ----
    // 여러 각도에서 본 장면이 모두 맞아떨어지도록 화각과 면의 찌그러짐(비율, 기울임, 원근 2개)을 함께 푼다.
    selfCalibrate(r) {
      const L = Math.max(this.w, this.h), { cx, cy, cv } = this;
      if (this.keys.every(k => G.rotAngle(k.pose.R, r.pose.R) > 0.07)) {
        const step = Math.max(1, Math.floor(r.n / 70)), obj = [], img = []; for (let i = 0; i < r.n; i += step) { obj.push(r.obj[3 * i], r.obj[3 * i + 1]); img.push(r.img[2 * i], r.img[2 * i + 1]); }
        this.keys.push({ pose: r.pose, obj, img, tilt: G.facing(r.pose, 0) });
      }
      if (this.keys.length < 9 || Math.min(...this.keys.map(k => k.tilt)) > 0.75) return;
      const fix = (p, a, b) => { const w = 1 + p[3] * a + p[4] * b; return [((1 + p[1]) * a + p[2] * b) / w, (p[2] * a + (1 - p[1]) * b) / w]; };
      const sig = [0.25, 0.04, 0.04, 0.06, 0.06], base = [0.78, 0, 0, 0, 0], q0 = this.fRatio;
      const evaluate = (p, poses, iters) => {
        const f = p[0] * L, res = [], out = [];
        for (const [n, k] of this.keys.entries()) {
          const N = k.img.length / 2, o = new Array(3 * N);
          for (let i = 0; i < N; i++) { const [a, b] = fix(p, k.obj[2 * i], k.obj[2 * i + 1]); o[3 * i] = a; o[3 * i + 1] = b; o[3 * i + 2] = -0.5; }
          const q = G.refinePose(poses[n], o, k.img, f, cx, cy, iters, 3, 1.5) || poses[n]; out.push(q);
          for (let i = 0; i < N; i++) { const z = G.project(q, f, cx, cy, [o[3 * i], o[3 * i + 1], -0.5]); for (let c = 0; c < 2; c++) { const e = z[c] - k.img[2 * i + c]; res.push(e / Math.sqrt(1 + e * e / 4)); } }
        }
        for (let c = 0; c < 5; c++) res.push(2 * (p[c] - base[c]) / sig[c]);
        return { res, out, cost: res.reduce((s, e) => s + e * e, 0) };
      };
      let p = [q0, 0, 0, 0, 0], cur = evaluate(p, this.keys.map(k => k.pose), 8);
      for (let it = 0, lam = 0.01; it < 6; it++) {
        const J = p.map((_, c) => { const d = p.slice(), h = c ? 0.004 : 0.01; d[c] += h; const e = evaluate(d, cur.out, 4).res; return e.map((v, i) => (v - cur.res[i]) / h); });
        const A = J.map((a, i) => J.map((b, j) => a.reduce((s, v, k) => s + v * b[k], 0) * (i === j ? 1 + lam : 1))), g = J.map(a => -a.reduce((s, v, k) => s + v * cur.res[k], 0));
        const d = G.solve(A, g, 5); if (!d) break;
        const np = p.map((v, i) => i ? Math.max(-0.12, Math.min(0.12, v + d[i])) : Math.max(0.5, Math.min(1.5, v + d[i]))), nx = evaluate(np, cur.out, 8);
        if (nx.cost < cur.cost) { const gain = cur.cost - nx.cost; p = np; cur = nx; lam *= 0.3; if (gain < 1e-3 * cur.cost) break; } else lam *= 20;
      }
      // 바로잡은 정사각형의 네 모서리가 원래 무늬 그림의 어디인지 거꾸로 찾아 그림을 다시 편다
      const quad = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([x, y]) => { const s = G.solve([[1 + p[1] - x * p[3], p[2] - x * p[4]], [p[2] - y * p[3], 1 - p[1] - y * p[4]]], [x, y], 2); return [(s[0] + .5) * S, (s[1] + .5) * S]; });
      const m = cv.matFromArray(S, S, cv.CV_8UC1, this.faces[0].pixels), { out } = this.warp(m, quad); this.addFace(0, out.data); m.delete(); out.delete();
      this.fRatio = p[0]; this.f = p[0] * L; this.fKnown = true; this.keys = []; this.pose = { R: r.pose.R, t: [r.pose.t[0], r.pose.t[1], r.pose.t[2] * p[0] / q0] }; this.pts = null; this.version++;
    }
    // ---- 새 면 배우기 ----
    learn(r, moved) {
      if (r.n < 28 || r.rms > 1.6) return;
      const c = this.faces.map((f, i) => f ? G.facing(r.pose, i) : -1);
      if (!this.fKnown) { this.selfCalibrate(r); return; }
      for (let i = 0; i < NAMES; i++) {
        if (this.faces[i]) continue;
        const face = G.facing(r.pose, i), q = this.quad(r.pose, i);
        if (face < 0.52 || !this.inFrame(q, 3)) { if (face < 0.4) delete this.cand[i]; continue; }
        const { out } = this.warp(this.gray, q), sh = this.sharpness(out), score = sh * face / (1 + moved / 4), k = this.cand[i] || (this.cand[i] = { n: 0, score: 0 });
        k.n++; if (score > k.score) { k.score = score; k.px = Uint8Array.from(out.data); } out.delete();
        if (k.n >= 6) { delete this.cand[i]; const known = this.faces.filter(Boolean), ref = known.reduce((s, f) => s + f.sharp, 0) / known.length; if (k.score > 0.2 * ref && this.addFace(i, k.px)) this.fresh = { i, ok: 0, bad: 0 }; }
      }
      const fr = this.fresh; // 방금 배운 면이 다음 장면에서도 맞는지 확인하고, 아니면 버린다
      if (fr && this.faces[fr.i] && G.facing(r.pose, fr.i) > 0.4) { r.per[fr.i] >= 8 ? fr.ok++ : fr.bad++; if (fr.ok >= 4) this.fresh = null; else if (fr.bad >= 6) { this.faces[fr.i].full.delete(); this.faces[fr.i] = null; this.version++; this.fresh = null; } }
    }

    process(rgba, w, h) {
      this.load(rgba, w, h);
      if (!this.faces.some(Boolean)) return this.result(null);
      let r = null; const before = this.pose;
      if (this.pose) { const p = this.flow(); r = this.fit(p, 12) || this.fit(p, 26); if (!r && ++this.misses > 2) this.lose(); }
      if (!r && (!this.pose || this.misses)) { const p = this.detect(); if (p) { r = this.fit(p, 14) || this.fit(p, 26); } }
      if (r && r.n < 70 && ++this.weak % 6 === 0) { // 맞는 점이 적으면 엉뚱한 자세에 붙은 것일 수 있어 처음부터 다시 찾아 견준다
        const p = this.detect(), r2 = p && this.fit(p, 14); if (r2 && r2.n > r.n * 1.3) r = r2;
      }
      if (r) {
        const moved = before ? Math.hypot(...[0, 1].map(k => this.f * (r.pose.t[k] / r.pose.t[2] - before.t[k] / before.t[2]))) + G.rotAngle(before.R, r.pose.R) * 60 : 99;
        this.misses = 0; this.good++; this.pose = r.pose;
        const step = Math.max(1, Math.ceil(r.n / 90)), obj = [], img = []; for (let i = 0; i < r.n; i += step) { obj.push(r.obj[3 * i], r.obj[3 * i + 1], r.obj[3 * i + 2]); img.push(r.img[2 * i], r.img[2 * i + 1]); }
        this.pts = { obj, img }; if (this.good > 2) this.faces.every(Boolean) && !this.fresh ? this.polish(r, moved) : this.learn(r, moved);
      }
      return this.result(r);
    }
    result(r) { return { pose: r && this.pose, fRatio: this.fRatio, fKnown: this.fKnown, mask: this.mask, inliers: r ? r.n : 0, rms: r ? r.rms : 0, version: this.version, settled: !this.fresh }; }
  }
  root.CubeTracker = CubeTracker;
})(typeof self !== 'undefined' ? self : globalThis);
