// 종이 큐브용 게임을 파일 하나로 묶는다. 실행: node tools/build-paper.mjs (esbuild를 npx로 내려받는다)
// 결과 paper-cube.html은 인터넷 없이, 저장한 파일을 두 번 눌러도 열린다.
import { execFileSync } from 'node:child_process'; import { readFileSync as read, writeFileSync } from 'node:fs';
const safe = s => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const app = execFileSync('npx', ['-y', 'esbuild@0.25.0', 'js/app.js', '--bundle', '--minify', '--format=iife', '--charset=utf8', '--legal-comments=inline'], { maxBuffer: 1e8 }).toString();
const engine = ['vendor/js-aruco2/cv.js', 'vendor/js-aruco2/aruco.js', 'js/geometry.js', 'js/paper-tracker.js', 'js/worker.js'].map(f => read(f, 'utf8')).join('\n;\n');
const put = (s, a, b) => { if (!s.includes(a)) throw new Error('없음: ' + a); return s.replace(a, () => b); };
let h = read('index.html', 'utf8');
h = put(h, '<link rel="stylesheet" href="app.css">', `<style>\n${read('app.css', 'utf8')}</style>`);
h = put(h, '<body ', '<body data-cube="paper" '); h = put(h, '<title>데굴데굴 큐브</title>', '<title>데굴데굴 종이 큐브</title>'); h = put(h, '무늬 큐브', '종이 큐브');
h = put(h, '별 3개를 모아 깃발까지 가요.', '별 3개를 모아 도착점까지 가요.');
h = put(h, '<script src="js/geometry.js"></script>', `<script>${safe(read('js/geometry.js', 'utf8'))}</script>`); h = put(h, '<script src="js/maze.js"></script>', `<script>${safe(read('js/maze.js', 'utf8'))}</script>`);
h = put(h, '<script type="module" src="js/app.js"></script>', `<script type="text/plain" id="engine">${safe(engine)}</script>\n<script>${safe(app)}</script>`);
writeFileSync('paper-cube.html', h); console.log('paper-cube.html', Math.round(h.length / 1024) + 'KB');
