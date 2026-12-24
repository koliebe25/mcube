// 추적기를 화면과 따로 돌리는 워커. 앞에 인식 엔진이 이어 붙은 채로 실행된다.
// 머지큐브: opencv.js, geometry.js, tracker.js / 종이 큐브: js-aruco2, geometry.js, paper-tracker.js
(async () => {
  let cv = self.cv; if (cv && cv.then) cv = await cv; if (cv && !cv.Mat) await new Promise(r => { cv.onRuntimeInitialized = r; });
  const tr = self.PaperTracker ? new self.PaperTracker() : new self.CubeTracker(cv);
  let canvas, ctx; // 사진을 받아 숫자로 읽는 곳
  const pixels = m => { if (m.buf) return new Uint8ClampedArray(m.buf); if (!canvas || canvas.width !== m.w || canvas.height !== m.h) { canvas = new OffscreenCanvas(m.w, m.h); ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true }); } ctx.drawImage(m.image, 0, 0); m.image.close(); return ctx.getImageData(0, 0, m.w, m.h).data; };
  self.onmessage = e => {
    const m = e.data;
    try {
      if (m.type === 'extra') { if (tr.pose) tr.process(pixels(m), m.w, m.h, true); else m.image?.close(); } // 찾는 동안 움직인 만큼 따라잡는 중간 장면
      else if (m.type === 'frame') postMessage({ type: 'pose', id: m.id, ...tr.process(pixels(m), m.w, m.h) });
      else if (m.type === 'faces') postMessage({ type: 'faces', ok: tr.setFaces(m.data) });
      else if (m.type === 'lose') tr.lose();
    } catch (err) { tr.lose(); if (m.type === 'extra') return; postMessage({ type: 'pose', id: m.id, pose: null, fRatio: tr.fRatio, error: String(err && err.message || err) }); }
  };
  postMessage({ type: 'ready' });
})().catch(e => postMessage({ type: 'fail', error: String(e && e.message || e) }));
