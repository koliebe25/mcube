// 여섯 면의 무늬를 미리 아는 정육면체를 카메라 영상에서 찾아 자세를 구한다.
(function (root) {
  const G = root.Geo, S = 224, NAMES = 6, LENSES = [0.78, 1, 0.66];
  class CubeTracker {
    constructor(cv) {
      this.cv = cv;
      const orb = (n, scale, levels, edge, patch, fast) => { const o = new cv.ORB(n, scale, levels, edge, 0, 2); o.setPatchSize(patch); o.setFastThreshold(fast); return o; };
      this.orbFace = orb(400, 1.3, 3, 12, 24, 7);
      this.orbFull = orb(420, 1.25, 7, 16, 31, 9);
      this.orbView = orb(170, 1.25, 5, 12, 31, 9);
      this.matcher = new cv.BFMatcher(cv.NORM_HAMMING, false);
      this.none = new cv.Mat(); this.quick = new cv.TermCriteria(3, 10, 0.05); this.exact = new cv.TermCriteria(3, 14, 0.03);
      this.gray = new cv.Mat(); this.prev = new cv.Mat();
      this.faces = new Array(NAMES).fill(null); this.fRatio = 0.78; this.fKnown = false; this.keys = []; this.lose();
    }
    // data: { S, faces: [회색 224×224 여섯 장], fRatio } — fRatio는 전에 알아낸 카메라 화각
    setFaces(data) {
      if (data.S !== S) return false;
      this.faces.forEach(f => this.free(f)); this.faces = new Array(NAMES).fill(null); this.fRatio = data.fRatio || 0.78; this.fKnown = !!data.fRatio; this.keys = []; this.rounds = 0; this.lose();
      return data.faces.map((p, i) => this.addFace(i, p)).every(Boolean);
    }
    free(f) { if (f) { f.full.delete(); f.tpl.delete(); } }
    lose() { this.pose = null; this.pts = null; this.misses = 0; this.good = 0; this.turn = 0; this.vel = null; }

    // ---- 면 무늬 등록 ----
    describe(orb, mat) {
      const { cv } = this, kps = new cv.KeyPointVector(), d = new cv.Mat();
      orb.detectAndCompute(mat, this.none, kps, d);
      const n = kps.size(), xy = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { const p = kps.get(i).pt; xy[2 * i] = p.x; xy[2 * i + 1] = p.y; }
      kps.delete(); return { n, xy, d };
    }
    addFace(i, pixels) { // pixels: S×S 회색
      const { cv } = this, tpl = cv.matFromArray(S, S, cv.CV_8UC1, pixels), near = this.describe(this.orbFace, tpl), pts = [];
      near.d.delete();
      for (let gap = 16; gap >= 8 && pts.length < 48; gap -= 4) for (let k = 0; k < near.n && pts.length < 48; k++) { // 골고루 퍼진 뚜렷한 점들
        const x = near.xy[2 * k], y = near.xy[2 * k + 1]; if (pts.every(p => Math.hypot(p[0] - x, p[1] - y) > gap)) pts.push([x, y]); }
      if (pts.length < 22) { tpl.delete(); return false; }
      // 처음 찾을 때 비스듬한 면도 알아보도록, 네 방향으로 기울인 모습까지 외워 둔다
      const xy = [], ds = new cv.MatVector(), keep = [];
      for (const v of [null, [1, 0], [0, 1], [-1, 0], [0, -1]]) {
        let img = tpl, back = null;
        if (v) { const pose = { R: G.expSO3([v[0] * 0.85, v[1] * 0.85, 0]), t: [0, 0, 3.2] }, q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => G.project(pose, S * 2.4, S / 2, S / 2, [s - .5, t - .5, 0]).slice(0, 2)); const w = this.warp(tpl, [[0, 0], [S, 0], [S, S], [0, S]], false, q); img = w.out; back = w.H; }
        const c = this.describe(this.orbView, img); if (v) img.delete(); keep.push(c.d); if (!c.n) continue; ds.push_back(c.d);
        for (let k = 0; k < c.n; k++) { let x = c.xy[2 * k], y = c.xy[2 * k + 1]; if (back) { const z = back[6] * x + back[7] * y + back[8]; [x, y] = [(back[0] * x + back[1] * y + back[2]) / z, (back[3] * x + back[4] * y + back[5]) / z]; } xy.push(x, y); }
      }
      const full = new cv.Mat(); cv.vconcat(ds, full); ds.delete(); keep.forEach(d => d.delete());
      this.free(this.faces[i]); this.faces[i] = { pixels: Uint8Array.from(pixels), tpl, pts, full, fullXY: xy, sharp: this.sharpness(tpl), thumb: this.thumb(tpl) };
      return true;
    }
    // 32×32로 줄인 밝기 무늬. 흔들린 사진에서도 같은 면인지 비교할 수 있다
    thumb(m) {
      const { cv } = this, t = new cv.Mat(); cv.resize(m, t, new cv.Size(32, 32), 0, 0, cv.INTER_AREA); const v = Float32Array.from(t.data); t.delete();
      const a = v.reduce((s, x) => s + x, 0) / v.length, d = Math.sqrt(v.reduce((s, x) => s + (x - a) ** 2, 0) / v.length) || 1; return { v: v.map(x => (x - a) / d), mean: a, dev: d };
    }
    sharpness(m) {
      const { cv } = this, l = new cv.Mat(), a = new cv.Mat(), b = new cv.Mat();
      cv.Laplacian(m, l, cv.CV_16S); cv.meanStdDev(l, a, b); const v = b.data64F[0]; l.delete(); a.delete(); b.delete(); return v;
    }
    // src의 quad(네 점: 왼위, 오위, 오아래, 왼아래)를 n×n 정사각형(또는 to)으로 편다. H: 결과 → src
    warp(src, quad, area, to, n = S) {
      const { cv } = this, a = cv.matFromArray(4, 1, cv.CV_32FC2, quad.flat()), b = cv.matFromArray(4, 1, cv.CV_32FC2, (to || [[0, 0], [n, 0], [n, n], [0, n]]).flat());
      const M = cv.getPerspectiveTransform(a, b), out = new cv.Mat(); cv.warpPerspective(src, out, M, new cv.Size(n, n), area ? cv.INTER_AREA : cv.INTER_LINEAR);
      const m = cv.getPerspectiveTransform(b, a), H = Array.from(m.data64F); m.delete(); a.delete(); b.delete(); M.delete(); return { out, H };
    }
    load(rgba, w, h) {
      const { cv } = this, m = cv.matFromImageData({ data: rgba, width: w, height: h });
      [this.prev, this.gray] = [this.gray, this.prev]; cv.cvtColor(m, this.gray, cv.COLOR_RGBA2GRAY); m.delete();
      this.w = w; this.h = h; this.cx = w / 2; this.cy = h / 2; this.f = this.fRatio * Math.max(w, h);
    }
    // ---- 처음 찾기 (화면 전체) ----
    detect() {
      const { cv, cx, cy, f } = this, cur = this.describe(this.orbFull, this.gray); let found = null;
      const known = this.faces.map((x, i) => x ? i : -1).filter(i => i >= 0), look = known.length < 4 ? known : [0, 1, 2].map(k => known[(this.turn + k) % known.length]); this.turn += 3; // 느린 휴대폰을 위해 한 번에 세 면씩
      const tries = [];
      if (cur.n >= 20) for (const i of look) {
        const F = this.faces[i], mm = new cv.DMatchVectorVector(); this.matcher.knnMatch(cur.d, F.full, mm, 3);
        const src = [], dst = [];
        for (let k = 0; k < mm.size(); k++) { const p = mm.get(k), a = p.size() > 2 && p.get(0); if (a && a.distance < 75) {
          const at = j => [F.fullXY[2 * j], F.fullXY[2 * j + 1]], [x, y] = at(a.trainIdx); let rival = 999; // 다른 기울기에서 온 같은 점은 경쟁자가 아니다
          for (const q of [p.get(1), p.get(2)]) { const [u, v] = at(q.trainIdx); if (Math.hypot(u - x, v - y) > 8) { rival = q.distance; break; } }
          if (a.distance < 0.85 * rival) { src.push(x / S, y / S); dst.push(cur.xy[2 * a.queryIdx], cur.xy[2 * a.queryIdx + 1]); } } p.delete(); }
        mm.delete(); if (src.length < 16) continue;
        const A = cv.matFromArray(src.length / 2, 1, cv.CV_32FC2, src), B = cv.matFromArray(src.length / 2, 1, cv.CV_32FC2, dst), mk = new cv.Mat();
        const H = cv.findHomography(A, B, cv.RANSAC, 5, mk, 350, 0.99), inl = H.empty() ? 0 : cv.countNonZero(mk);
        if (inl >= 7) {
          const obj = [], img = []; for (let k = 0; k < mk.rows; k++) if (mk.data[k]) { obj.push(...G.facePoint(i, src[2 * k], src[2 * k + 1])); img.push(dst[2 * k], dst[2 * k + 1]); }
          const p0 = G.poseFromHomography(Array.from(H.data64F), i, f, cx, cy);
          for (const p of [p0, G.flipPose(p0, i)]) { const q = p && G.refinePose(p, obj, img, f, cx, cy); if (q && q.t[2] > 1 && q.t[2] < 15 && G.facing(q, i) > 0.1) tries.push({ pose: q, inl }); }
        }
        A.delete(); B.delete(); mk.delete(); H.delete();
      }
      cur.d.delete(); tries.sort((a, b) => b.inl - a.inl);
      for (const c of tries.slice(0, 4)) { const r = this.fit(c.pose, true); if (r && (!found || r.score > found.score)) found = r; if (found && found.sure && found.score > 0.5) break; }
      return found;
    }

    // ---- 움직임 예측 (이전 프레임의 점을 따라감) ----
    flow() {
      const { cv, pts } = this; if (!pts || pts.img.length < 16 || this.prev.empty() || this.prev.cols !== this.gray.cols || this.prev.rows !== this.gray.rows) return this.pose;
      // 큐브 둘레만 반으로 줄여서 본다. 정밀한 맞춤은 align이 하므로 여기서는 빠르기가 먼저다
      let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0; for (let i = 0; i < pts.img.length; i += 2) { x0 = Math.min(x0, pts.img[i]); x1 = Math.max(x1, pts.img[i]); y0 = Math.min(y0, pts.img[i + 1]); y1 = Math.max(y1, pts.img[i + 1]); }
      const m = 72; x0 = Math.max(0, Math.floor(x0 - m)); y0 = Math.max(0, Math.floor(y0 - m)); x1 = Math.min(this.w, Math.ceil(x1 + m)); y1 = Math.min(this.h, Math.ceil(y1 + m));
      const box = new cv.Rect(x0, y0, (x1 - x0) & ~1, (y1 - y0) & ~1), size = new cv.Size(box.width / 2, box.height / 2), half = img => { const r = img.roi(box), o = new cv.Mat(); cv.resize(r, o, size, 0, 0, cv.INTER_AREA); r.delete(); return o; };
      const was = half(this.prev), now = half(this.gray), a = cv.matFromArray(pts.img.length / 2, 1, cv.CV_32FC2, Array.from(pts.img, (v, i) => (v - (i & 1 ? y0 : x0) - 0.5) / 2)), b = new cv.Mat(), st = new cv.Mat(), er = new cv.Mat();
      cv.calcOpticalFlowPyrLK(was, now, a, b, st, er, new cv.Size(15, 15), 3, this.quick);
      const obj = [], img = []; for (let i = 0; i < st.rows; i++) if (st.data[i]) { obj.push(pts.obj[3 * i], pts.obj[3 * i + 1], pts.obj[3 * i + 2]); img.push(b.data32F[2 * i] * 2 + x0 + 0.5, b.data32F[2 * i + 1] * 2 + y0 + 0.5); }
      [a, b, st, er, was, now].forEach(m => m.delete());
      if (img.length < 16) return this.pose;
      const p = G.refinePose(this.pose, obj, img, this.f, this.cx, this.cy, 10, 20, 2);
      return p && p.t[2] > 0.5 && G.reproj(p, obj, img, this.f, this.cx, this.cy, 4).inl.length > 0.4 * img.length / 2 ? p : this.pose;
    }
    quad(pose, i) { return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => G.project(pose, this.f, this.cx, this.cy, G.facePoint(i, s, t)).slice(0, 2)); }
    inFrame(q, m) { return q.every(p => p[0] > m && p[1] > m && p[0] < this.w - m && p[1] < this.h - m); }

    // ---- 맞추기: 아는 무늬로 '지금 보여야 할 모습'을 그려 놓고, 실제 사진과 어긋난 만큼 자세를 고친다 ----
    // 비스듬하거나 흔들린 면도 같은 모양끼리 비교하므로 특징점 비교보다 잘 버틴다.
    look(pose) { // 면마다 실제 사진을 펴서 외운 무늬와 얼마나 닮았는지 (-1~1)
      return this.faces.map((F, i) => {
        const a = F ? G.facing(pose, i) : 0; if (a < 0.18) return null;
        const q = this.quad(pose, i); if (!q.every(p => p[0] > -40 && p[1] > -40 && p[0] < this.w + 40 && p[1] < this.h + 40)) return null;
        const { out } = this.warp(this.gray, q, false, null, 96), t = this.thumb(out); out.delete();
        let s = 0; for (let k = 0; k < 1024; k++) s += t.v[k] * F.thumb.v[k]; return { ncc: t.dev < 3 ? 0 : s / 1024, a, mean: t.mean, dev: t.dev, q };
      });
    }
    align(pose, seen) {
      const { cv } = this, vis = seen.map((v, i) => v && i).filter(i => i !== null && i !== false), all = vis.flatMap(i => seen[i].q); if (!all.length) return null;
      const x0 = Math.max(0, Math.floor(Math.min(...all.map(p => p[0])) - 16)), y0 = Math.max(0, Math.floor(Math.min(...all.map(p => p[1])) - 16)), x1 = Math.min(this.w, Math.ceil(Math.max(...all.map(p => p[0])) + 16)), y1 = Math.min(this.h, Math.ceil(Math.max(...all.map(p => p[1])) + 16));
      const W = x1 - x0, H = y1 - y0; if (W < 48 || H < 48) return null;
      const roi = this.gray.roi(new cv.Rect(x0, y0, W, H)), real = new cv.Mat(), made = new cv.Mat(); roi.copyTo(real); roi.copyTo(made); roi.delete();
      const obj = [], at = [], owner = [], src = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, S, 0, S, S, 0, S]);
      for (const i of vis) {
        const F = this.faces[i], v = seen[i], q = v.q.map(p => [p[0] - x0, p[1] - y0]), gain = Math.max(0.2, Math.min(2.5, v.dev / F.thumb.dev));
        const d = cv.matFromArray(4, 1, cv.CV_32FC2, q.flat()), M = cv.getPerspectiveTransform(src, d), lit = new cv.Mat(), w = new cv.Mat(), mk = new cv.Mat(H, W, cv.CV_8UC1, new cv.Scalar(0)), poly = cv.matFromArray(4, 1, cv.CV_32SC2, q.flat().map(Math.round));
        F.tpl.convertTo(lit, -1, gain, v.mean - gain * F.thumb.mean); cv.warpPerspective(lit, w, M, new cv.Size(W, H), cv.INTER_LINEAR); cv.fillConvexPoly(mk, poly, new cv.Scalar(255)); w.copyTo(made, mk);
        const h = M.data64F; for (const [x, y] of F.pts) { const z = h[6] * x + h[7] * y + h[8]; at.push((h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z); obj.push(...G.facePoint(i, x / S, y / S)); owner.push(i); }
        [d, M, lit, w, mk, poly].forEach(m => m.delete());
      }
      const a = cv.matFromArray(at.length / 2, 1, cv.CV_32FC2, at), b = new cv.Mat(), st = new cv.Mat(), er = new cv.Mat(); cv.calcOpticalFlowPyrLK(made, real, a, b, st, er, new cv.Size(19, 19), 2, this.exact);
      const o = [], im = [], ow = []; for (let i = 0; i < st.rows; i++) { const x = b.data32F[2 * i], y = b.data32F[2 * i + 1]; if (st.data[i] && x > 2 && y > 2 && x < W - 2 && y < H - 2) { o.push(obj[3 * i], obj[3 * i + 1], obj[3 * i + 2]); im.push(x + x0, y + y0); ow.push(owner[i]); } }
      [src, real, made, a, b, st, er].forEach(m => m.delete()); return { obj: o, img: im, owner: ow };
    }
    settle(pose, rounds) { // 그려 보고 고치기를 되풀이
      let m, p = pose, seen = this.look(p);
      for (let k = 0; k < rounds; k++) { m = this.align(p, seen); if (!m || m.owner.length < 14) return null; p = G.refinePose(p, m.obj, m.img, this.f, this.cx, this.cy, 12, k ? 4 : 10, 1.2); if (!p || p.t[2] < 0.8) return null; seen = this.look(p); }
      const e = G.reproj(p, m.obj, m.img, this.f, this.cx, this.cy, 2.5), per = new Array(NAMES).fill(0); e.inl.forEach(i => per[m.owner[i]]++);
      let s = 0, w = 0, top = 0; seen.forEach((v, i) => { if (v && this.inFrame(v.q, -8)) { s += v.a * v.ncc; w += v.a; if (v.a > 0.3 && per[i] >= 8) top = Math.max(top, v.ncc); } });
      return { pose: p, m, inl: e.inl, rms: e.rms, per, seen, score: w ? s / w : 0, top };
    }
    fit(pose, fresh) {
      let a = this.settle(pose, fresh ? 3 : 1); if (!fresh && (!a || a.rms > 1.1 || a.inl.length < 0.6 * a.m.owner.length)) a = this.settle(a ? a.pose : pose, 2); // 잘 안 맞을 때만 더 다듬는다
      const main = a ? a.per.indexOf(Math.max(...a.per)) : -1, solo = a && a.per.filter(n => n >= 9).length < 2;
      if (solo && (fresh || this.good < 6 || this.good % 3 === 0)) { // 한 면만 보이면 뒤집힌 해도 견줘 본다
        const q = G.flipPose(a.pose, main), b = q && G.rotAngle(q.R, a.pose.R) > 0.12 && this.settle(q, 2);
        if (b && G.rotAngle(a.pose.R, b.pose.R) > 0.1) { const va = a.score - 0.08 * a.rms + 0.2 * a.inl.length / a.m.owner.length, vb = b.score - 0.08 * b.rms + 0.2 * b.inl.length / b.m.owner.length; a.margin = Math.abs(va - vb); if (vb > va + (fresh ? 0 : 0.02)) { b.margin = a.margin; a = b; } } else a.margin = 1;
      }
      if (!a || a.inl.length < 12 || a.inl.length < 0.3 * a.m.owner.length || a.top < (fresh ? 0.5 : 0.4) || a.score < 0.25) return null;
      const obj = [], img = [], { m } = a; a.inl.forEach(i => { obj.push(m.obj[3 * i], m.obj[3 * i + 1], m.obj[3 * i + 2]); img.push(m.img[2 * i], m.img[2 * i + 1]); });
      return { pose: a.pose, obj, img, per: a.per, n: a.inl.length, rms: a.rms, seen: a.seen, score: a.score, sure: !solo || a.margin > 0.02 };
    }

    // ---- 카메라 화각 추정: 기울어진 장면을 모아 오차가 가장 작은 초점거리를 고른다 ----
    calibrate(r) {
      const L = Math.max(this.w, this.h);
const strong = r.per.filter((n, i) => n >= 14 && G.facing(r.pose, i) > 0.38); if (strong.length < 2 || r.rms > 1.4) return; // 두 면 이상 넉넉히 보여야 화각이 정확히 정해진다
      if (this.keys.every(k => G.rotAngle(k.pose.R, r.pose.R) > 0.12)) this.keys.push({ pose: r.pose, obj: r.obj, img: r.img });
      if (this.keys.length < 8) return;
      const cost = q => this.keys.reduce((s, k) => { const f = q * L, p = G.refinePose({ R: k.pose.R, t: [k.pose.t[0], k.pose.t[1], k.pose.t[2] * q / this.fRatio] }, k.obj, k.img, f, this.cx, this.cy, 8, 3, 1.5); if (!p) return s + 9; const e = G.reproj(p, k.obj, k.img, f, this.cx, this.cy, 6); return s + e.rms * e.rms + 9 * (1 - e.inl.length / (k.img.length / 2)); }, 0) + ((q - 0.78) / 0.1) ** 2 * 0.02;
      let best = 0.8, bc = 1e9; const c = {};
      for (let q = 0.55; q < 1.5; q += 0.05) { const v = c[q.toFixed(2)] = cost(q); if (v < bc) { bc = v; best = q; } }
      const l = c[(best - 0.05).toFixed(2)], u = c[(best + 0.05).toFixed(2)]; if (l && u) best += 0.025 * (l - u) / (l + u - 2 * bc);
      const k = best / this.fRatio; this.fRatio = best; this.f = best * L; this.pose.t = [this.pose.t[0], this.pose.t[1], this.pose.t[2] * k]; this.keys = []; this.fKnown = ++this.rounds >= 3; // 세 번 다시 재서 확정한다
    }
    process(rgba, w, h, follow) { // follow: 이미 찾은 큐브를 따라가기만 하고 새로 찾지는 않는다
      this.load(rgba, w, h);
      if (!this.faces.some(Boolean)) return this.result(null);
      let r = null; const before = this.pose; this.found = false;
      if (this.pose) {
        r = this.fit(this.flow());
        if (!r && this.vel) r = this.fit({ R: G.mulM(this.vel.R, this.pose.R), t: G.add(this.pose.t, this.vel.t) }); // 하던 움직임을 계속했다고 보고 다시
        if (!r && ++this.misses > 1) this.lose();
      }
      if (!r && !this.pose && !follow) {
        r = this.detect(); this.found = !!r;
        if (!r && !this.rounds && !this.fKnown) this.fRatio = LENSES[(LENSES.indexOf(this.fRatio) + 1) % LENSES.length]; // 못 찾으면 다른 화각으로도 찾아본다
      }
      if (r) {
        this.vel = before && !this.misses ? { R: G.mulM(r.pose.R, G.transpose(before.R)), t: G.add(r.pose.t, G.scale(before.t, -1)) } : null;
        this.misses = 0; this.good++; this.pose = r.pose;
        this.pts = { obj: r.obj, img: r.img }; if (!this.fKnown && r.sure) this.calibrate(r);
      }
      return this.result(r);
    }
    result(r) { return { pose: r && this.pose, fRatio: this.fRatio, fKnown: this.fKnown, inliers: r ? r.n : 0, rms: r ? r.rms : 0, score: r ? r.score : 0, found: !!r && this.found }; }
  }
  root.CubeTracker = CubeTracker;
})(typeof self !== 'undefined' ? self : globalThis);
