// 큐브 여섯 면을 하나로 잇는 미로와 공의 움직임. 화면이나 카메라와는 상관없는 순수 계산이다.
(function (root) {
  const { FACES, dot, mulV, transpose } = root.Geo;
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // 면 위에서 본 오른쪽, 아래, 왼쪽, 위
  const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const axis = (f, d) => { const F = FACES[f], [a, b] = DIRS[d]; return [0, 1, 2].map(i => a * F.u[i] + b * F.v[i]); };
  // 면 f에서 방향 d로 모서리를 넘으면 어느 면인가
  const NEXT = FACES.map((_, f) => DIRS.map((_, d) => { const a = axis(f, d); return FACES.findIndex(F => dot(F.n, a) > 0.9); }));

  class Maze {
    // carved = false: 겉면 위에 벽을 세운 미로 / true: 겉면을 파내 길을 만든 미로
    constructor(n, seed, carved = false, loops = 0.06) {
      this.n = n; this.carved = carved; const N = n, total = 6 * N * N, r = rng(seed);
      this.nb = Array.from({ length: total }, (_, c) => DIRS.map((_, d) => this.neighbor(c, d)));
      this.open = Array.from({ length: total }, () => [false, false, false, false]);
      const seen = new Uint8Array(total), stack = [Math.floor(r() * total)]; seen[stack[0]] = 1;
      while (stack.length) { // 깊이 우선으로 길을 파되 가끔 다른 곳에서 가지를 친다
        const k = r() < 0.75 ? stack.length - 1 : Math.floor(r() * stack.length), c = stack[k], ds = [0, 1, 2, 3].filter(d => !seen[this.nb[c][d]]);
        if (!ds.length) { stack.splice(k, 1); continue; }
        const d = ds[Math.floor(r() * ds.length)]; this.carve(c, d); seen[this.nb[c][d]] = 1; stack.push(this.nb[c][d]);
      }
      for (let c = 0; c < total; c++) for (let d = 0; d < 2; d++) if (!this.open[c][d] && r() < loops) this.carve(c, d);
      if (carved) { const wt = 1 / (n + 1 + 1.5 * n), wp = 1.5 * wt; this.size = { H: 0.5 - wt, pitch: wt + wp, wall: wt / 2, depth: wt, r: 0.36 * wp }; }
      else this.size = { H: 0.5, pitch: 1 / n, wall: 0.09 / n, depth: 0, r: 0.27 / n }; // H: 바닥까지의 높이, pitch: 칸 간격, wall: 벽 두께의 절반, r: 구슬 반지름
      const far = from => { const D = this.dist(from); return D.indexOf(Math.max(...D)); };
      this.start = far(0); // 두 번 멀리 가기: 서로 가장 먼 두 칸을 출발과 도착으로 삼는다
      const D = this.dist(this.start); this.goal = D.indexOf(Math.max(...D)); this.length = D[this.goal];
      this.stars = []; const ends = [...Array(total).keys()].filter(c => c !== this.start && c !== this.goal).sort((a, b) => this.open[a].filter(Boolean).length - this.open[b].filter(Boolean).length || D[b] - D[a]);
      for (const c of ends) { if (this.stars.length === 3) break; if (this.stars.every(s => this.face(s) !== this.face(c)) && this.face(c) !== this.face(this.start)) this.stars.push(c); }
    }
    face(c) { return Math.floor(c / (this.n * this.n)); }
    cell(f, x, y) { return f * this.n * this.n + y * this.n + x; }
    xy(c) { const N = this.n, k = c % (N * N); return [k % N, Math.floor(k / N)]; }
    center(c) { const o = (this.n - 1) / 2; return this.xy(c).map(v => (v - o) * this.size.pitch); }
    neighbor(c, d) {
      const N = this.n, f = this.face(c), k = c % (N * N), x = k % N + DIRS[d][0], y = Math.floor(k / N) + DIRS[d][1];
      if (x >= 0 && y >= 0 && x < N && y < N) return this.cell(f, x, y);
      const g = NEXT[f][d], [a, b] = this.xy(c).map(v => (v + 0.5) / N - 0.5), F = FACES[f], h = 0.5 - 0.5 / N;
      const p = [0, 1, 2].map(i => 0.5 * F.n[i] + a * F.u[i] + b * F.v[i]), G = FACES[g];
      const s = Math.max(-h, Math.min(h, this.edge(f, g, dot(p, G.u), G.u, h))), t = Math.max(-h, Math.min(h, this.edge(f, g, dot(p, G.v), G.v, h)));
      return this.cell(g, Math.round((s + 0.5) * N - 0.5), Math.round((t + 0.5) * N - 0.5));
    }
    edge(f, g, val, ax, h) { const k = dot(FACES[f].n, ax); return k > 0.9 ? h : k < -0.9 ? -h : val; }
    carve(c, d) { const o = this.nb[c][d]; this.open[c][d] = true; this.open[o][this.nb[o].indexOf(c)] = true; }
    dist(from) { const D = new Array(this.open.length).fill(-1), q = [from]; D[from] = 0; for (const c of q) for (let d = 0; d < 4; d++) { const o = this.nb[c][d]; if (this.open[c][d] && D[o] < 0) { D[o] = D[c] + 1; q.push(o); } } return D; }
  }

  // 공: 면 f 위의 (x, y), 속도 (vx, vy). 단위는 큐브 한 변 = 1
  class Ball {
    constructor(maze) { this.maze = maze; this.r = maze.size.r; this.reset(maze.start); }
    reset(c) { this.f = this.maze.face(c); [this.x, this.y] = this.maze.center(c); this.vx = this.vy = 0; this.hit = 0; }
    get cell() { const N = this.maze.n, q = v => Math.max(0, Math.min(N - 1, Math.floor(v / this.maze.size.pitch + N / 2))); return this.maze.cell(this.f, q(this.x), q(this.y)); }
    position(lift = this.r) { const F = FACES[this.f]; return [0, 1, 2].map(i => (this.maze.size.H + lift) * F.n[i] + this.x * F.u[i] + this.y * F.v[i]); }
    // R: 큐브 → 카메라 회전. 중력은 늘 화면 아래쪽이다.
    step(R, dt) {
      const down = mulV(transpose(R), [0, 1, 0]); let left = Math.min(dt, 0.1);
      while (left > 1e-6) { const h = Math.min(left, 1 / 240); left -= h; this.sub(down, h); }
    }
    sub(down, h) {
      const F = FACES[this.f], G = 1.7, ax = G * dot(down, F.u), ay = G * dot(down, F.v), damp = Math.exp(-1.5 * h);
      this.vx = (this.vx + ax * h) * damp; this.vy = (this.vy + ay * h) * damp;
      const sp = Math.hypot(this.vx, this.vy), max = 1.1; if (sp > max) { this.vx *= max / sp; this.vy *= max / sp; }
      this.x += this.vx * h; this.y += this.vy * h; this.collide(); this.crossEdge();
    }
    collide() {
      const m = this.maze, N = m.n, { pitch, wall: w } = m.size, h = pitch / 2, [cx, cy] = m.xy(this.cell);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= N || y >= N) continue;
        const c = m.cell(this.f, x, y), [a, b] = m.center(c);
        for (let d = 0; d < 4; d++) {
          const gx = a + DIRS[d][0] * h, gy = b + DIRS[d][1] * h;
          if (!m.open[c][d]) { const ex = DIRS[d][0] ? w : h + w, ey = DIRS[d][1] ? w : h + w; this.push(gx - ex, gy - ey, gx + ex, gy + ey); }
        }
        if (m.carved && x < N - 1 && y < N - 1) this.push(a + h - w, b + h - w, a + h + w, b + h + w); // 파낸 미로에는 칸 사이 기둥이 늘 남는다
      }
    }
    push(x0, y0, x1, y1) {
      const px = Math.max(x0, Math.min(x1, this.x)), py = Math.max(y0, Math.min(y1, this.y)); let dx = this.x - px, dy = this.y - py; const d = Math.hypot(dx, dy);
      if (d >= this.r || d < 1e-9) return;
      dx /= d; dy /= d; this.x = px + dx * this.r; this.y = py + dy * this.r;
      const vn = this.vx * dx + this.vy * dy; if (vn < 0) { if (vn < -0.25) this.hit = Math.max(this.hit, -vn); this.vx -= 1.25 * vn * dx; this.vy -= 1.25 * vn * dy; }
    }
    crossEdge() {
      const H = this.maze.size.H, o = Math.max(Math.abs(this.x), Math.abs(this.y)); if (o <= H) return;
      const d = Math.abs(this.x) > Math.abs(this.y) ? (this.x > 0 ? 0 : 2) : (this.y > 0 ? 1 : 3), F = FACES[this.f];
      if (!this.maze.open[this.cell][d]) { this.x = Math.max(-H, Math.min(H, this.x)); this.y = Math.max(-H, Math.min(H, this.y)); return; }
      const g = NEXT[this.f][d], T = FACES[g], out = axis(this.f, d), over = o - H;
      const p = [0, 1, 2].map(i => H * F.n[i] + this.x * F.u[i] + this.y * F.v[i] - over * out[i] - over * F.n[i]);
      const along = [0, 1, 2].map(i => this.vx * F.u[i] + this.vy * F.v[i]), vo = dot(along, out), v = along.map((q, i) => q - vo * out[i] - vo * F.n[i]);
      this.f = g; this.x = dot(p, T.u); this.y = dot(p, T.v); this.vx = dot(v, T.u); this.vy = dot(v, T.v);
    }
  }
  root.MazeKit = { Maze, Ball, DIRS, NEXT, axis };
})(typeof self !== 'undefined' ? self : globalThis);
