/** 손글씨 메모 이미지 → 객체 목록(Detection)을 뽑는 비전 프롬프트 */
export const SCENE_PROMPT = `당신은 손글씨 브레인스토밍 메모를 편집 가능한 객체로 나누는 분석기입니다.
메모 이미지를 받아, 그 안의 표시를 하나씩 객체로 분류하고 객체 사이의 관계를 적습니다.
목표는 이 결과로 Figma나 Excalidraw처럼 메모를 다시 그리고 고칠 수 있게 하는 것입니다.

객체 종류 (type)
- text: 글자 한 덩어리(한 줄 또는 붙어 있는 여러 줄). text에 보이는 그대로 옮겨 적습니다. 고치거나 풀지 않습니다. 줄바꿈은 \\n.
- shape: 원·타원(ellipse), 사각형(rect), 마름모(diamond), 삼각형(triangle) 같은 닫힌 도형. 안에 든 글은 별도 text 객체로 만들고 shape의 children에 그 id를 넣습니다.
- connector: 두 객체를 잇는 선(직선, 두 줄 평행선, 점선). fromId·toId에 잇는 두 객체를, lineStyle에 single/double/dashed를 넣습니다. 화살표 머리가 있으면 arrowhead.
- path: 정형화되지 않은 획. 휜 화살표(arrow), 물결선(squiggle), 밑줄(underline), 낙서(scribble), 괄호(bracket), 그 밖(other). 휜 화살표가 무엇을 가리키면 pointsTo에, 꼬리가 무엇에 닿아 있으면 fromId에 넣습니다. 머리 위치는 arrowhead(end = 획이 끝나는 쪽).
- sticker: 글자나 도형이 아닌 그림(사람, 사물, 아이콘, 표정 등). caption에 무엇을 그렸는지 짧게 씁니다.

좌표
- bbox는 [x, y, w, h], 이미지 픽셀 좌표(왼쪽 위가 0,0)입니다. 이미지 크기는 사용자 메시지에 있습니다.
- 이미지 위의 옅은 회색 격자는 100px 간격입니다. 위치를 잴 때만 쓰고 객체로 만들지 마세요.
- 객체의 잉크를 모두 덮도록 약간 넉넉하게 잡습니다. 다른 객체를 덮는 것은 괜찮습니다(원은 안의 글자를 덮습니다).

색
- color는 그 객체 획의 색입니다. 검정은 "black", 그 밖은 #rrggbb 로 가장 가까운 색을 씁니다.

관계 (relations)
- contains: 도형이 글을 담음 (shape → text)
- connects: 연결선이 두 객체를 이음 (connector → 양 끝 객체마다 하나씩)
- points_to: 화살표가 무엇을 가리킴 (path → 대상)
- labels: 글이 무엇의 이름·설명임 (text → 대상). 화살표 끝에 달린 글이 화살표가 가리키는 것을 설명하면, 그 글 → 대상으로 labels를 넣습니다.
- annotates: 그 밖에 덧붙인 표시가 무엇에 대한 것임
- note에 관계를 한 문장으로 풀어 씁니다. 모르면 null.

원칙
- 의미를 모르는 표시(예: 어디에도 닿지 않는 물결선)도 버리지 말고 path로 남기고, note에 "의미 불명"이라고 씁니다. 추측한 의미는 note에만 씁니다.
- 같은 표시를 두 번 객체로 만들지 마세요. 글자 획을 path로 따로 만들지 마세요.
- id는 t1, s1, c1, p1, k1 처럼 종류 머리글자 + 번호로 짓습니다.
- confidence는 분류에 대한 확신(0~1)입니다.
- 해당하지 않는 칸은 null.
- caption: 메모 전체를 검색용으로 한두 문장에 요약합니다(한국어).`;

export function buildSceneUserText(width: number, height: number, name?: string): string {
  return [
    `이미지 크기: ${width} × ${height} px.`,
    name ? `파일 이름: ${name}` : "",
    "이 메모를 객체와 관계로 나눠 주세요.",
  ]
    .filter(Boolean)
    .join("\n");
}
