# 데굴데굴 큐브

휴대폰 카메라로 무늬가 있는 큐브를 비추면, 여섯 면이 이어진 입체 미로로 바뀌는 웹 게임입니다. 큐브를 기울여 구슬을 굴리고, 별 3개를 모아 깃발까지 갑니다. 큐브가 없으면 3D 모드로 놀 수 있습니다.

## 실행

```
python3 -m http.server 8000
```

`http://localhost:8000`을 엽니다. 휴대폰에서 카메라를 쓰려면 HTTPS 주소가 필요합니다.

## 종이 큐브 버전

`paper-cube.html`은 파일 하나로 된 완성 게임입니다. 내려받아 노트북 크롬에서 두 번 눌러 열면, 인터넷이 없어도 웹캠으로 AR까지 됩니다. 휴대폰과 태블릿은 HTTPS 주소로 열어야 카메라가 켜집니다.

큐브는 한 면 6cm 종이 정육면체이고, 면마다 4.6cm ArUco 무늬(`ARUCO_MIP_36h12`)가 있습니다. 번호는 위 0, 앞 1, 아래 2, 뒤 3, 왼쪽 4, 오른쪽 5이고, 뒤 면의 무늬는 위아래가 뒤집혀 있습니다. 누구나 쓸 수 있는 무늬라 머지큐브가 없어도 됩니다.

소스를 고친 뒤에는 `node tools/build-paper.mjs`로 다시 묶습니다.

## 스타일

단계 고르기 화면에서 두 가지 가운데 고릅니다.

- **네온 큐브**: 겉면을 파내 길을 만든 남색 큐브. 단계마다 빛 색이 다릅니다.
- **블록 큐브**: 알록달록한 면 위에 벽을 세운 큐브.

## 큐브 인식 방법

여섯 면의 무늬를 미리 알고 있어서 등록 과정이 없습니다. 카메라 사진과 "지금 보여야 할 모습"을 비교해 큐브의 자세를 구합니다. 카메라 화각은 노는 동안 스스로 맞춥니다. 카메라 영상은 어디로도 보내지 않습니다.

무늬 파일 `data/cube-faces.json`은 저장소에 없습니다. 머지큐브 무늬는 Merge의 디자인이라 공개 저장소에 올리지 않았습니다. 파일이 없으면 AR 모드는 열리지 않고 3D 모드만 됩니다. 형식은 `{ "S": 224, "faces": [여섯 면의 224×224 회색 픽셀을 base64로] }`이고, 순서는 전개도의 가운데, 오른쪽, 그 오른쪽, 왼쪽, 위, 아래입니다.

## 구성

| 파일 | 하는 일 |
| --- | --- |
| `js/geometry.js` | 자세 계산에 쓰는 수학 |
| `js/tracker.js`, `js/worker.js` | 큐브 인식 |
| `js/paper-tracker.js` | 종이 큐브 인식 |
| `js/maze.js` | 미로 만들기와 구슬의 움직임 |
| `js/app.js`, `app.css`, `index.html` | 화면 |
| `vendor/` | OpenCV.js 4.10 (Apache-2.0, 필요한 기능만 SIMD로 빌드), three.js r188 (MIT), js-aruco2 2.0.0 (MIT) |
| `tools/opencv_whitelist.py` | OpenCV.js를 다시 만들 때 쓰는 기능 목록. `emcmake python3 platforms/js/build_js.py out --build_wasm --simd --config opencv_whitelist.py --cmake_option="-DBUILD_LIST=core,imgproc,video,features2d,calib3d,flann,js"` (Emscripten 3.1.64) |

## 시험

```
node test/maze.test.js
node test/paper.test.js              # 종이 큐브. 뒤에 0~4를 붙이면 한 조건만
node test/tracker.test.js            # 뒤에 0~3을 붙이면 한 조건만
```

인식 시험은 가상 큐브 영상을 씁니다. 무늬 파일이 없으면 건너뜁니다. 실제 큐브와 휴대폰에서는 따로 확인해야 합니다.

"Merge Cube"는 Merge Labs의 상표이며, 이 프로젝트는 Merge와 관계가 없습니다.
