// 추적기를 화면과 따로 돌리는 워커. 앞에 opencv.js, geometry.js, tracker.js가 이어 붙은 채로 실행된다.
(async () => {
  let cv = self.cv; if (cv && cv.then) cv = await cv; if (!cv.Mat) await new Promise(r => { cv.onRuntimeInitialized = r; });
  const tr = new self.CubeTracker(cv);
  self.onmessage = e => {
    const m = e.data;
    try {
      if (m.type === 'frame') postMessage({ type: 'pose', id: m.id, ...tr.process(new Uint8ClampedArray(m.buf), m.w, m.h) });
      else if (m.type === 'root') postMessage({ type: 'root', ok: tr.setRoot(new Uint8ClampedArray(m.buf), m.w, m.h, m.quad) });
      else if (m.type === 'import') postMessage({ type: 'import', ok: tr.importData(m.data) });
      else if (m.type === 'export') postMessage({ type: 'export', data: tr.exportData() });
      else if (m.type === 'lose') tr.lose();
    } catch (err) { tr.lose(); postMessage({ type: 'pose', id: m.id, pose: null, mask: tr.mask, fRatio: tr.fRatio, error: String(err && err.message || err) }); }
  };
  postMessage({ type: 'ready' });
})().catch(e => postMessage({ type: 'fail', error: String(e && e.message || e) }));
