/**
 * Magic Pen: 사용자가 Magic Pen으로 두른 영역과, 그 옆에 손으로 쓴 지시를 받아
 * 영역 안의 객체를 어떻게 고칠지(지울 것, 새로 넣을 것, 그림에서 지울 부분)를 정한다.
 * 서버·브라우저 공용. Node/DOM API 없음.
 */

export const MAGIC_PROMPT = `당신은 필기 노트 앱의 Magic Pen 편집기입니다.
사용자가 Magic Pen으로 노트의 한 영역을 둘렀고, 무엇을 원하는지 손으로 써 두었습니다.
지시를 읽고 그 영역을 지시대로 고친 결과를 JSON으로 돌려줍니다.

받는 것
- 첫 번째 이미지: 두른 영역을 그린 그림. 이미지 크기와, 이미지 왼쪽 위가 노트 페이지의 어느 좌표인지, 1px이 페이지 몇 단위인지가 메시지에 있습니다.
- 두 번째 이미지(있으면): 사용자가 Magic Pen으로 쓴 지시 손글씨. 지시 손글씨는 노트 내용이 아니므로 결과에 넣지 않습니다.
- 객체 목록(JSON): 영역에 걸친 노트 객체. id, 종류(stroke 손글씨 획, text 타이핑 글, image 그림·누끼, table 표), 페이지 좌표 bbox, 글 내용, 누끼에 담긴 객체 요약.
  inLoop는 객체가 두른 선 안에 (대부분) 들어오는지입니다. 그림(image)이 두른 선보다 크면 사용자는 그 그림의 일부만 두른 것입니다.

해야 할 것
1. instruction: 지시 손글씨를 읽은 그대로 적습니다. 지시가 없으면 "정리"로 보고, 손으로 그린 도형·화살표·표·글을 깔끔한 도형·텍스트·표로 바꿉니다.
2. remove: 결과에서 없어질 객체 id. 고친 모양으로 새로 넣는 객체의 원래 것은 반드시 넣습니다. 지시와 상관없는 객체는 넣지 않습니다.
3. add: 새로 넣을 객체. 좌표는 모두 노트 페이지 좌표입니다. 원래 있던 자리와 크기, 색을 되도록 지킵니다.
   - text: x, y(글 상자 왼쪽 위), w(상자 너비), text, fontSize, color. 여러 줄은 \\n. 개조식은 "- ", "1. ", 들여쓰기는 앞 공백 두 칸씩.
   - rect / ellipse / diamond / triangle: x, y, w, h, color, strokeWidth
   - line / arrow: points에 [[x1,y1],[x2,y2]] (arrow는 끝점 쪽에 머리), color, strokeWidth
   - polyline: points에 꼭짓점들 (꺾은선, 곡선 근사)
   - table: x, y, rows, cols, cells(행마다 문자열 배열), colWidth, rowHeight, fontSize, color
4. clearInLoop: 그림(image)의 일부만 둘렀고, 그 부분을 새 객체로 바꿔 넣었으면 true. 앱이 그림에서 두른 선 안쪽 픽셀을 지웁니다. (예: 누끼 안의 제목 글자만 두르고 "글로"라고 쓰면 → 그 글자를 text로 add 하고 clearInLoop true. 그림은 remove에 넣지 않습니다.)
   그림 전체를 바꿔 넣었으면 그림 id를 remove에 넣고 clearInLoop는 false로 둡니다.
5. message: 무엇을 했는지 한국어 한 문장.

원칙
- 글자는 보이는 그대로 옮깁니다. 고치라는 지시가 없으면 맞춤법도 고치지 않습니다. 원문의 번호(①②, 1. 등)는 지키되, 개조식 정렬 지시가 있으면 번호와 들여쓰기를 고르게 맞춥니다.
- 정렬·배치 지시(개조식으로 정렬, 왼쪽 맞춤, 세로로 등)는 여러 객체를 remove 하고 정리한 객체로 add 합니다. 내용의 위계(큰 제목 → 항목 → 하위 항목)를 들여쓰기로 드러냅니다.
- 할 수 없는 지시면 remove·add를 비우고 message에 까닭을 씁니다.
- color는 #rrggbb. 손글씨 검정은 #2b2b2b.`;

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const nullable = <T extends object>(s: T) => ({ anyOf: [s, { type: "null" }] });

export const MAGIC_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["instruction", "remove", "add", "clearInLoop", "message"],
  properties: {
    instruction: str,
    remove: { type: "array", items: str },
    clearInLoop: { type: "boolean" },
    message: str,
    add: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "x", "y", "w", "h", "points", "text", "fontSize", "color", "strokeWidth", "rows", "cols", "cells", "colWidth", "rowHeight"],
        properties: {
          kind: { type: "string", enum: ["text", "rect", "ellipse", "diamond", "triangle", "line", "arrow", "polyline", "table"] },
          x: nullable(num),
          y: nullable(num),
          w: nullable(num),
          h: nullable(num),
          points: nullable({ type: "array", items: { type: "array", items: num } }),
          text: nullable(str),
          fontSize: nullable(num),
          color: nullable(str),
          strokeWidth: nullable(num),
          rows: nullable(num),
          cols: nullable(num),
          cells: nullable({ type: "array", items: { type: "array", items: str } }),
          colWidth: nullable(num),
          rowHeight: nullable(num),
        },
      },
    },
  },
} as const;

export type MagicKind = "text" | "rect" | "ellipse" | "diamond" | "triangle" | "line" | "arrow" | "polyline" | "table";

export interface MagicAdd {
  kind: MagicKind;
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
  points: number[][] | null;
  text: string | null;
  fontSize: number | null;
  color: string | null;
  strokeWidth: number | null;
  rows: number | null;
  cols: number | null;
  cells: string[][] | null;
  colWidth: number | null;
  rowHeight: number | null;
}

export interface MagicEdit {
  instruction: string;
  remove: string[];
  add: MagicAdd[];
  clearInLoop: boolean;
  message: string;
}

/** 영역 이미지와 객체 목록을 설명하는 사용자 메시지 */
export function buildMagicUserText(a: {
  imageW: number;
  imageH: number;
  originX: number;
  originY: number;
  unit: number;
  loop: [number, number][];
  objects: unknown[];
  hasInstructionImage: boolean;
  typedInstruction?: string;
}): string {
  return [
    `영역 이미지 크기: ${a.imageW} × ${a.imageH} px. 이미지 왼쪽 위 = 페이지 (${Math.round(a.originX)}, ${Math.round(a.originY)}), 이미지 1px = 페이지 ${a.unit.toFixed(3)} 단위.`,
    `두른 선(페이지 좌표, 줄임): ${JSON.stringify(a.loop.map(([x, y]) => [Math.round(x), Math.round(y)]))}`,
    a.hasInstructionImage ? "두 번째 이미지가 지시 손글씨입니다." : "지시 손글씨가 없습니다.",
    a.typedInstruction ? `사용자가 키보드로 쓴 지시: ${a.typedInstruction}` : "",
    `객체 목록:\n${JSON.stringify(a.objects)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** 모델 출력(JSON 문자열, 코드 블록이 섞여 있어도 됨)을 읽는다 */
export function parseMagicEdit(text: string): MagicEdit {
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  if (s < 0 || e < s) throw new Error("Magic Pen 결과를 읽지 못했습니다.");
  const raw = JSON.parse(text.slice(s, e + 1)) as Partial<MagicEdit>;
  return {
    instruction: String(raw.instruction ?? ""),
    remove: Array.isArray(raw.remove) ? raw.remove.map(String) : [],
    add: Array.isArray(raw.add) ? (raw.add as MagicAdd[]) : [],
    clearInLoop: Boolean(raw.clearInLoop),
    message: String(raw.message ?? ""),
  };
}
