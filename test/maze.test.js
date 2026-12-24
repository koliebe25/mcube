// 실행: node test/maze.test.js   (미로가 모두 이어지는지, 공이 벽을 뚫지 않고 끝까지 갈 수 있는지 확인)
require('../js/geometry.js'); require('../js/maze.js'); const G = globalThis.Geo, { Maze, Ball, axis } = globalThis.MazeKit, assert = require('assert');
for (const carved of [false, true]) for (const n of [2, 3, 4, 5]) for (let seed = 1; seed <= 25; seed++) {
  const m = new Maze(n, seed, carved); assert.strictEqual(m.stars.length, 3); assert(!m.stars.includes(m.goal) && !m.stars.includes(m.start));
  m.nb.forEach((a, c) => a.forEach((o, d) => { const b = m.nb[o].indexOf(c); assert(b >= 0, 'neighbor symmetric'); assert.strictEqual(m.open[c][d], m.open[o][b]); }));
  assert(m.dist(m.start).every(x => x >= 0), 'connected');
  // 큐브를 돌려 가며 실제로 공을 굴려 별과 도착점까지 간다
  const b = new Ball(m); let t = 0, prev = b.cell;
  for (const target of [...m.stars, m.goal]) { const D = m.dist(target);
    while (b.cell !== target) {
      const c = b.cell, d = [0, 1, 2, 3].find(d => m.open[c][d] && D[m.nb[c][d]] === D[c] - 1), F = G.FACES[b.f], a = axis(b.f, d), [x, y] = m.center(c);
      const vel = [0, 1, 2].map(i => b.vx * F.u[i] + b.vy * F.v[i]), off = [0, 1, 2].map(i => (x - b.x) * F.u[i] + (y - b.y) * F.v[i]), side = off.map((o, i) => o - G.dot(off, a) * a[i]);
      const want = G.unit([0, 1, 2].map(i => 0.35 * a[i] + 6 * side[i] - 1.0 * vel[i])); // 이 방향이 화면 아래가 되도록 큐브를 돌린다
      const z = F.n.map(v => -v), xx = G.cross(want, z), R = [...xx, ...want, ...z]; b.step(R, 1 / 60); t += 1 / 60;
      const now = b.cell; if (now !== prev) { const k = m.nb[prev].indexOf(now); assert(k >= 0 && m.open[prev][k], `walked through a wall n=${n} seed=${seed}`); prev = now; }
      assert(t < 400, `stuck n=${n} seed=${seed}`);
    } }
  // 마구 흔들어도 벽을 뚫지 않는다
  for (let k = 0; k < 1500; k++) { b.step(G.expSO3([Math.sin(k / 9) * 3, Math.cos(k / 13) * 3, Math.sin(k / 7) * 3]), 1 / 30 * (1 + k % 3)); const now = b.cell; assert(isFinite(b.x) && Math.max(Math.abs(b.x), Math.abs(b.y)) <= m.size.H + 1e-4); if (now !== prev) prev = now; }
}
for (const [n, s] of [[2, 1], [3, 2], [3, 3], [4, 4], [4, 5], [5, 6]]) console.log('n', n, 'path', new Maze(n, s).length);
console.log('PASS');
