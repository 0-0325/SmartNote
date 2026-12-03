# 손글씨 메모 → 객체 씬 그래프

iPad·태블릿에서 쓴 브레인스토밍 메모 이미지를 글 한 덩어리(캡션)로 줄이지 않고, 다시 편집할 수 있는 **객체 단위**로 저장합니다. Figma·Excalidraw가 문서를 저장하는 방식과 같습니다.

## 객체 종류

| type | 무엇 | 저장하는 것 |
|---|---|---|
| `text` | 글자 한 덩어리 | 읽은 글자, 위치, 색, 글자 크기, **원래 손글씨 획**(`ink`, SVG path) |
| `shape` | 원·사각형·마름모·삼각형 | 맞춘 도형(타원은 `cx, cy, rx, ry`), 안에 든 객체(`children`), 원래 획 |
| `connector` | 두 객체를 잇는 선 | `from`/`to`(붙은 객체와 테두리 위 끝점), `single`/`double`/`dashed`, 두 줄 간격, 화살표 머리, 선에 붙은 설명 글(`label`) |
| `path` | 휜 화살표·물결선·밑줄 같은 자유 획 | 원래 모양 그대로의 SVG path(`d`), 역할(`arrow`, `squiggle` …), 머리 방향, 꼬리가 닿은 객체(`fromId`)·가리키는 객체(`toId`) |
| `sticker` | 그림 | 잘라낸 이미지(PNG data URL)와 짧은 캡션 |

객체 사이의 관계는 `relations`에 따로 둡니다: `contains`(도형 → 글), `connects`(연결선 → 양 끝), `points_to`(화살표 → 대상), `labels`(글 → 그 글이 설명하는 대상), `annotates`.
메모 전체 요약(`caption`)은 검색용으로 덧붙인 색인이고, 저장의 본체는 객체와 관계입니다.

스키마 정의: [`shared/scene.ts`](../shared/scene.ts)

## 처리 순서

```
이미지 ──▶ ① 비전 단계 (Claude, 구조화 출력)
              "무엇이 대략 어디에": 객체 종류, 읽은 글자, 대략의 상자, 관계
         ──▶ ② 픽셀 보정 (결정적 코드)
              "정확히 어떤 모양": 원본 잉크에서 타원 맞춤, 연결선 끝점을 도형 테두리에 붙임,
              획 중심선 → SVG path, 색·굵기 측정, 그림 영역 잘라내기
         ──▶ SceneDoc (JSON)  ──▶ SVG로 다시 그리기 (clean / ink)
```

- 모델은 의미(분류·글자·관계)를, 코드는 기하(좌표·곡선)를 맡습니다. 모델이 준 좌표가 조금 어긋나도 ②가 실제 잉크를 따라가므로 모양이 원본과 맞습니다.
- ②는 색이 다른 잉크를 섞지 않습니다. 검은 원 위를 지나는 빨간 화살표도 따로 떼어 냅니다.
- 어느 객체에도 속하지 않은 큰 잉크 덩어리가 남으면 경고로 알려 줍니다(모델이 놓친 표시).

### 일치도와 원본 조각(누끼)

도형이나 선으로 나타내기 어려운 그림(상자 안에 그린 장면, 사람, 아이콘 등)을 억지로 도형으로 바꾸면 내용이 사라집니다. 그래서 ② 뒤에 객체마다 **일치도**를 잽니다 (`server/scene/fidelity.ts`).

- 정밀도: 객체를 다시 그린 선 위의 점 가운데 원본 잉크 근처(4px)에 있는 비율
- 재현율: 객체 영역 안의 원본 잉크 가운데, 그 영역에 걸친 객체들이 덮는 비율 (글·그림은 상자 전체가 덮는 것으로 셈)
- 일치도 = 둘 가운데 낮은 값. 객체마다 `fidelity`(0~1)로 저장합니다. 글자는 재지 않습니다.

일치도가 기준(기본 0.55, `--fidelity`로 바꿈, 0이면 끔)보다 낮은 **도형과 자유 획**은 그 영역을 원본에서 잘라 배경(종이)을 투명하게 지운 PNG로 `sticker`를 만들고 `reason: "low_fidelity"`를 붙입니다. 영역 안에 통째로 든 객체는 스티커에 담기고(`absorbed`), 그 글자는 `caption`에 들어가 검색됩니다. 다른 객체가 가리키던 관계는 스티커로 옮겨집니다.
연결선과 화살표는 무엇과 무엇을 잇는지가 본체라 자르지 않고 일치도만 적습니다.

예시: `examples/scene/sketch-box.png` — 상자 안의 낙서를 비전 단계가 빈 사각형으로만 잡은 경우(시험용으로 손으로 쓴 비전 결과). 사각형의 일치도는 0.52라 원본 조각 `k1`로 바뀌고, 옆의 빈 원은 1.0으로 그대로 남습니다. `frontier.png`의 객체는 모두 0.97 이상이라 바뀌지 않습니다.
- 의미를 모르는 표시(예: 혼자 있는 물결선)도 버리지 않고 `path`로 남기고 `note`에 "의미 불명"이라고 적습니다.

| 파일 | 역할 |
|---|---|
| `shared/scene.ts` | 스키마, 모델 출력 JSON Schema, 검사 |
| `shared/scenePrompts.ts` | 비전 프롬프트 |
| `shared/sceneSvg.ts` | 씬 그래프 → SVG (서버·브라우저 공용) |
| `server/scene/detect.ts` | ① Claude 호출 |
| `server/scene/raster.ts`, `refine.ts` | ② 잉크 추출, 연결 요소, 세선화, 획 추적, 타원 맞춤 |
| `server/scene/cli.ts` | 명령줄 실행 |
| `server/index.ts` `/api/scene` | 앱에서 쓰는 API (`{ image: base64 PNG, name? }` → `{ scene, warnings }`) |

## 실행

```bash
# 모델을 불러서 (ANTHROPIC_API_KEY 필요)
npm run scene -- memo.png --out out/ --save-detection out/memo.detection.json

# 저장해 둔 비전 결과로 (모델 호출 없이, 재현·시험용)
npm run scene -- examples/scene/frontier.png --detection examples/scene/frontier.detection.json
```

결과: `<이름>.scene.json`, `<이름>.clean.svg`(도형·타이핑 글자), `<이름>.ink.svg`(원래 손글씨 획), `<이름>.boxes.svg`(객체 상자 표시).

## 예시: `examples/scene/frontier.png`

| 객체 | 종류 | 내용 |
|---|---|---|
| s1 | shape(ellipse) | 원, 안에 t1 |
| t1 | text | `frontier` / `ex) claude` / `gpt` |
| s2 | shape(ellipse) | 원, 안에 t2 |
| t2 | text | `저가` / `모델` |
| c1 | connector(double) | s1 ↔ s2, 두 줄 선 |
| p1 | path(arrow) | c1 위에서 출발해 t3을 가리키는 빨간 휜 화살표 |
| t3 | text | `기업 내부모델` (빨강), c1의 설명(`labels`) |
| p2 | path(squiggle) | 분홍 물결선, 의미 불명 |

> 이 예시의 비전 결과(`frontier.detection.json`)는 API를 호출한 결과가 아니라, 개발 중 Claude가 이미지를 보고 같은 스키마로 직접 작성한 것입니다(개발 환경에 API 키가 없었음). 픽셀 보정과 SVG 렌더링은 실제 코드가 돌린 결과입니다. 키가 있는 곳에서 `--save-detection`으로 실제 모델 결과를 받아 견주어 보세요.

## 한계와 다음 단계

- **PNG보다 원본 획이 낫다.** SmartNote 노트의 `StrokeObj`나 iPad PencilKit 데이터는 이미 벡터 획이라, 세선화 없이 획 단위로 묶으면 더 정확합니다(겹친 획도 분리됨). 다음 단계로 `StrokeObj[] → 씬 그래프` 경로를 붙이는 것이 좋습니다.
- 도형은 축에 나란한 타원과 사각형 계열만 맞춥니다. 기울어진 타원·자유 다각형은 `other`로 남깁니다.
- 글자와 도형 테두리가 닿아 있으면 닿은 부분이 도형 쪽으로 갈 수 있습니다(예: 원 아래 `gpt`).
- 비전 단계의 좌표 정확도는 모델에 달려 있습니다. 위치를 잡기 쉽게 100px 격자를 옅게 그려 보냅니다.
