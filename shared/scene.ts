/**
 * 손글씨 메모 씬 그래프 (Scene Graph) 스키마.
 *
 * 메모 이미지를 글 한 덩어리(캡션)로 줄이지 않고, 다시 편집할 수 있는 객체 단위로 저장한다.
 * Figma·Excalidraw가 문서를 저장하는 방식과 같은 생각이다.
 *
 *   text       읽은 글자 + 위치·색. 원래 손글씨 획도 벡터(ink)로 함께 보관
 *   shape      원·사각형 같은 도형. 안에 든 글은 children
 *   connector  두 객체를 잇는 선 (from → to). 끝점은 도형 테두리에 붙는다
 *   path       휜 화살표·물결선처럼 정형화되지 않는 획. 원래 모양을 SVG path로 그대로
 *   sticker    그림. 잘라낸 이미지 + 검색용 짧은 캡션
 *
 * 좌표는 모두 원본 이미지의 픽셀 좌표(왼쪽 위 원점)다.
 * 이 파일은 서버·브라우저 양쪽에서 쓰므로 Node/DOM API에 기대지 않는다.
 */

export const SCENE_VERSION = 1;

export type Vec2 = [number, number];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SceneBase {
  id: string;
  /** 객체를 감싸는 사각형 */
  bbox: Box;
  /** 획의 대표 색 (#rrggbb) */
  color: string;
  /** 추정한 획 굵기(px) */
  strokeWidth: number;
  /** 분류 확신도 0~1 (모델이 준 값) */
  confidence: number;
  /** 모델이 붙인 짧은 설명. 검색·접근성용 */
  note?: string;
  /** 일치도 0~1: 다시 그린 모양이 원본 잉크와 얼마나 맞나 (shared/raster/fidelity.ts). 글자는 재지 않는다 */
  fidelity?: number;
}

export interface SceneText extends SceneBase {
  type: "text";
  text: string;
  /** 글자 크기 추정(px). 타이핑 글자로 다시 그릴 때 쓴다 */
  fontSize: number;
  /** 원래 손글씨 획의 중심선 (SVG path d). 손글씨 그대로 다시 그릴 때 쓴다 */
  ink: string;
}

export type ShapeKind = "ellipse" | "rect" | "diamond" | "triangle" | "other";

export interface SceneShape extends SceneBase {
  type: "shape";
  kind: ShapeKind;
  /** ellipse면 맞춘 타원, 그 밖에는 꼭짓점 */
  geometry: { cx: number; cy: number; rx: number; ry: number } | { points: Vec2[] };
  /** 도형 안에 든 객체 (주로 text) */
  children: string[];
  /** 손으로 그린 원래 획 (SVG path d) */
  ink: string;
}

export interface ConnectorEnd {
  /** 붙은 객체. 허공에서 끝나면 null */
  id: string | null;
  /** 끝점 좌표 (붙은 도형의 테두리 위) */
  point: Vec2;
}

export interface SceneConnector extends SceneBase {
  type: "connector";
  from: ConnectorEnd;
  to: ConnectorEnd;
  /** double = 평행한 두 줄 */
  style: "single" | "double" | "dashed";
  /** double일 때 두 줄 사이 간격(px) */
  gap: number;
  arrowheads: { start: boolean; end: boolean };
  /** 선 위에 붙은 글 */
  label: string | null;
  ink: string;
}

export type PathRole = "arrow" | "squiggle" | "underline" | "scribble" | "bracket" | "other";

export interface ScenePath extends SceneBase {
  type: "path";
  role: PathRole;
  /** 원래 획 모양 그대로 (SVG path d, 중심선) */
  d: string;
  /** role이 arrow일 때 머리가 있는 쪽 */
  arrowhead: "start" | "end" | "both" | null;
  /** 화살표 꼬리 쪽에 닿은 객체 */
  fromId: string | null;
  /** 화살표가 가리키는 객체 */
  toId: string | null;
}

export interface SceneSticker extends SceneBase {
  type: "sticker";
  /** 잘라낸 그림 (data:image/png;base64,…). 일치도 때문에 바뀐 것은 배경을 지운 누끼 PNG */
  image: string;
  caption: string;
  /** 왜 그림으로 남겼나: 모델이 그림이라고 함 / 기본 누끼(도형·그림은 모두) / 일치도가 기준보다 낮음 */
  reason?: "model" | "cutout" | "low_fidelity";
  /** 이 그림 영역에 담긴 객체 요약 (검색용) */
  absorbed?: { id: string; type: SceneObjectType; text?: string; note?: string }[];
  /** 담긴 원래 객체. 매직펜이 이것으로 도형을 되살린다 (shared/sceneEdit.ts) */
  vector?: SceneObject[];
}

export type SceneObject = SceneText | SceneShape | SceneConnector | ScenePath | SceneSticker;
export type SceneObjectType = SceneObject["type"];

export type RelationKind = "contains" | "connects" | "points_to" | "labels" | "annotates";

export interface SceneRelation {
  kind: RelationKind;
  from: string;
  to: string;
  /** 관계에 대한 짧은 설명 (예: "화살표가 연결선에 '기업 내부모델'이라는 설명을 붙인다") */
  note?: string;
}

export interface SceneDoc {
  version: typeof SCENE_VERSION;
  source: { name: string; width: number; height: number };
  /** 검색용 한두 문장 요약. 저장의 본체가 아니라 덧붙인 색인이다 */
  caption: string;
  objects: SceneObject[];
  relations: SceneRelation[];
  generator: { model: string; pipeline: string; createdAt: string };
}

/* ------------------------------------------------------------------ */
/* 비전 모델이 돌려주는 1차 결과 (의미). 좌표는 대략이고, 정밀한 기하는  */
/* 서버의 refine 단계가 원본 픽셀에서 다시 잰다.                         */
/* ------------------------------------------------------------------ */

export interface DetectedObject {
  id: string;
  type: SceneObjectType;
  /** [x, y, w, h] 대략의 위치 */
  bbox: [number, number, number, number];
  /** 획 색 이름 또는 #hex (예: "black", "red", "#e0245e") */
  color: string;
  confidence: number;
  note: string | null;
  /** text: 읽은 글자 */
  text: string | null;
  /** shape: 도형 종류 */
  shapeKind: ShapeKind | null;
  /** shape: 안에 든 객체 id */
  children: string[] | null;
  /** connector: 잇는 두 객체 */
  fromId: string | null;
  toId: string | null;
  /** connector: 선 모양 */
  lineStyle: "single" | "double" | "dashed" | null;
  /** path: 역할 */
  pathRole: PathRole | null;
  /** path(arrow)·connector: 머리가 있는 쪽 */
  arrowhead: "start" | "end" | "both" | null;
  /** path(arrow): 가리키는 객체 */
  pointsTo: string | null;
  /** sticker: 그림 캡션 */
  caption: string | null;
}

export interface Detection {
  caption: string;
  objects: DetectedObject[];
  relations: { kind: RelationKind; from: string; to: string; note: string | null }[];
}

const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });
const str = { type: "string" };

/** Claude 구조화 출력(output_config.format)에 넘기는 JSON Schema */
export const DETECTION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["caption", "objects", "relations"],
  properties: {
    caption: str,
    objects: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "id", "type", "bbox", "color", "confidence", "note", "text", "shapeKind", "children",
          "fromId", "toId", "lineStyle", "pathRole", "arrowhead", "pointsTo", "caption",
        ],
        properties: {
          id: str,
          type: { type: "string", enum: ["text", "shape", "connector", "path", "sticker"] },
          bbox: { type: "array", items: { type: "number" } },
          color: str,
          confidence: { type: "number" },
          note: nullable(str),
          text: nullable(str),
          shapeKind: nullable({ type: "string", enum: ["ellipse", "rect", "diamond", "triangle", "other"] }),
          children: nullable({ type: "array", items: str }),
          fromId: nullable(str),
          toId: nullable(str),
          lineStyle: nullable({ type: "string", enum: ["single", "double", "dashed"] }),
          pathRole: nullable({ type: "string", enum: ["arrow", "squiggle", "underline", "scribble", "bracket", "other"] }),
          arrowhead: nullable({ type: "string", enum: ["start", "end", "both"] }),
          pointsTo: nullable(str),
          caption: nullable(str),
        },
      },
    },
    relations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "from", "to", "note"],
        properties: {
          kind: { type: "string", enum: ["contains", "connects", "points_to", "labels", "annotates"] },
          from: str,
          to: str,
          note: nullable(str),
        },
      },
    },
  },
} as const;

/** 모델 결과를 가볍게 검사한다. 문제 목록을 돌려준다 (빈 배열이면 통과) */
export function checkDetection(det: Detection): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const o of det.objects) {
    if (ids.has(o.id)) problems.push(`id 중복: ${o.id}`);
    ids.add(o.id);
    if (!Array.isArray(o.bbox) || o.bbox.length !== 4 || o.bbox.some((n) => !Number.isFinite(n)))
      problems.push(`${o.id}: bbox는 [x, y, w, h] 숫자 넷이어야 함`);
    if (o.type === "text" && !o.text) problems.push(`${o.id}: text 객체인데 글자가 없음`);
    if (o.type === "shape" && !o.shapeKind) problems.push(`${o.id}: shape 객체인데 shapeKind가 없음`);
    if (o.type === "connector" && (!o.fromId || !o.toId)) problems.push(`${o.id}: connector는 fromId·toId가 필요함`);
    if (o.type === "path" && !o.pathRole) problems.push(`${o.id}: path 객체인데 pathRole이 없음`);
    if (o.type === "sticker" && !o.caption) problems.push(`${o.id}: sticker 객체인데 caption이 없음`);
  }
  const ref = (id: string | null | undefined, where: string) => {
    if (id && !ids.has(id)) problems.push(`${where}: 없는 객체 ${id}를 가리킴`);
  };
  for (const o of det.objects) {
    ref(o.fromId, `${o.id}.fromId`);
    ref(o.toId, `${o.id}.toId`);
    ref(o.pointsTo, `${o.id}.pointsTo`);
    for (const c of o.children ?? []) ref(c, `${o.id}.children`);
  }
  for (const r of det.relations) {
    ref(r.from, `relation ${r.kind}.from`);
    ref(r.to, `relation ${r.kind}.to`);
  }
  return problems;
}
