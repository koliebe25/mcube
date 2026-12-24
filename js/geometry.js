// 큐브와 카메라 계산에 쓰는 작은 수학 도구. 워커, 화면, 시험 코드가 함께 쓴다.
// 카메라 좌표: x 오른쪽, y 아래, z 앞. 큐브 한 변 = 1, 중심 = 원점.
(function (root) {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => Math.hypot(a[0], a[1], a[2]);
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const unit = a => scale(a, 1 / (norm(a) || 1));
  // 3x3 행렬은 행 우선 배열 9개
  const mulV = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  const mulM = (a, b) => { const r = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[j + 3] + a[i * 3 + 2] * b[j + 6]; return r; };
  const transpose = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  const expSO3 = w => {
    const th = norm(w);
    if (th < 1e-9) return [1, -w[2], w[1], w[2], 1, -w[0], -w[1], w[0], 1];
    const [x, y, z] = scale(w, 1 / th), c = Math.cos(th), s = Math.sin(th), C = 1 - c;
    return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
  };
  const rotAngle = (a, b) => { const r = mulM(transpose(a), b); return Math.acos(Math.max(-1, Math.min(1, (r[0] + r[4] + r[8] - 1) / 2))); };
  const orthonormalize = m => {
    const x = unit([m[0], m[3], m[6]]); let y = [m[1], m[4], m[7]];
    y = unit(add(y, scale(x, -dot(x, y)))); const z = cross(x, y);
    return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  };

  // 면마다 바깥 방향 n, 바깥에서 봤을 때 오른쪽 u, 아래쪽 v
  const FACES = [[[0, 0, -1], [1, 0, 0]], [[1, 0, 0], [0, 0, 1]], [[0, 0, 1], [-1, 0, 0]], [[-1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0]], [[0, 1, 0], [1, 0, 0]]]
    .map(([n, u]) => ({ n, u, v: cross(u, n).map(x => x + 0) }));
  // 면 위의 위치 (s, t는 0~1)를 큐브 좌표로
  const facePoint = (f, s, t) => { const F = FACES[f]; return [0, 1, 2].map(i => 0.5 * F.n[i] + (s - 0.5) * F.u[i] + (t - 0.5) * F.v[i]); };
  const project = (pose, f, cx, cy, X) => { const p = add(mulV(pose.R, X), pose.t); return [f * p[0] / p[2] + cx, f * p[1] / p[2] + cy, p[2]]; };
  // 면이 카메라를 향하는 정도 (1 = 정면, 0 이하 = 안 보임)
  const facing = (pose, f) => { const n = mulV(pose.R, FACES[f].n), c = add(pose.t, scale(n, 0.5)); return -dot(n, unit(c)); };

  function solve(A, b, n) { // 부분 피벗 가우스 소거
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      if (Math.abs(A[p][i]) < 1e-12) return null;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) { const k = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= k * A[i][c]; b[r] -= k * b[i]; }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
    return x;
  }
  // 점 대응(obj 3개씩, img 2개씩)으로 자세를 다듬는다. 튀는 점은 Cauchy 가중치로 눌러 준다.
  function refinePose(pose, obj, img, f, cx, cy, iters = 12, k0 = 8, k1 = 1.5) {
    let { R, t } = pose; const N = img.length / 2;
    for (let it = 0; it < iters; it++) {
      const k = Math.max(k1, k0 * Math.pow(0.6, it)), H = Array.from({ length: 6 }, () => new Array(6).fill(0)), g = new Array(6).fill(0);
      for (let i = 0; i < N; i++) {
        const q = mulV(R, [obj[3 * i], obj[3 * i + 1], obj[3 * i + 2]]), x = q[0] + t[0], y = q[1] + t[1], z = q[2] + t[2];
        if (z < 0.1) continue;
        const iz = 1 / z, ex = f * x * iz + cx - img[2 * i], ey = f * y * iz + cy - img[2 * i + 1], w = 1 / (1 + (ex * ex + ey * ey) / (k * k));
        const a = f * iz, bx = -f * x * iz * iz, by = -f * y * iz * iz;
        const Jx = [bx * q[1], a * q[2] - bx * q[0], -a * q[1], a, 0, bx], Jy = [-a * q[2] + by * q[1], -by * q[0], a * q[0], 0, a, by];
        for (let r = 0; r < 6; r++) { g[r] -= w * (Jx[r] * ex + Jy[r] * ey); for (let c = r; c < 6; c++) H[r][c] += w * (Jx[r] * Jx[c] + Jy[r] * Jy[c]); }
      }
      for (let r = 0; r < 6; r++) { for (let c = 0; c < r; c++) H[r][c] = H[c][r]; H[r][r] = H[r][r] * 1.001 + 1e-6; }
      const d = solve(H, g, 6); if (!d || d.some(v => !isFinite(v))) return null;
      R = mulM(expSO3(d.slice(0, 3)), R); t = add(t, d.slice(3));
      if (it > 5 && norm(d) < 1e-6) break;
    }
    return { R: orthonormalize(R), t };
  }
  function reproj(pose, obj, img, f, cx, cy, thr) {
    const inl = []; let s = 0; const N = img.length / 2;
    for (let i = 0; i < N; i++) {
      const p = project(pose, f, cx, cy, [obj[3 * i], obj[3 * i + 1], obj[3 * i + 2]]), e = p[2] > 0 ? Math.hypot(p[0] - img[2 * i], p[1] - img[2 * i + 1]) : 1e9;
      if (e < thr) { inl.push(i); s += e * e; }
    }
    return { inl, rms: inl.length ? Math.sqrt(s / inl.length) : 1e9 };
  }
  // 면 하나의 호모그래피(면 s,t 0~1 → 화면 px)에서 큐브 자세를 구한다
  function poseFromHomography(H, face, f, cx, cy) {
    const col = j => { const z = H[6 + j]; return [(H[j] - cx * z) / f, (H[3 + j] - cy * z) / f, z]; };
    let a = col(0), b = col(1), c = add(add(scale(a, 0.5), scale(b, 0.5)), col(2));
    let k = 2 / (norm(a) + norm(b)); if (c[2] < 0) k = -k;
    a = unit(scale(a, k)); b = scale(b, k); c = scale(c, k);
    b = unit(add(b, scale(a, -dot(a, b)))); const w = cross(a, b), F = FACES[face], m = scale(F.n, -1);
    const R = mulM([a[0], b[0], w[0], a[1], b[1], w[1], a[2], b[2], w[2]], [...F.u, ...F.v, ...m]);
    return { R, t: add(c, scale(mulV(R, F.n), -0.5)) };
  }
  // 평면 하나만 보일 때 생기는 '뒤집힌' 두 번째 해의 출발점
  function flipPose(pose, face) {
    const n = mulV(pose.R, FACES[face].n), c = add(pose.t, scale(n, 0.5)), v = scale(unit(c), -1), ax = cross(n, v), s = norm(ax);
    if (s < 0.02) return null;
    const R = mulM(expSO3(scale(ax, 2 * Math.atan2(s, dot(n, v)) / s)), pose.R);
    return { R, t: add(c, scale(mulV(R, FACES[face].n), -0.5)) };
  }
  root.Geo = { dot, cross, norm, scale, add, unit, mulV, mulM, transpose, expSO3, rotAngle, orthonormalize, FACES, facePoint, project, facing, refinePose, reproj, solve, poseFromHomography, flipPose };
})(typeof self !== 'undefined' ? self : globalThis);
