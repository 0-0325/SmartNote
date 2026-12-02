export type Point = [number, number, number]; // x, y, pressure

export interface StrokeObj {
  id: string;
  type: "stroke";
  tool: "pen" | "highlighter" | "pencil";
  color: string;
  size: number;
  points: Point[];
  /** 연필: 획 불투명도 (기울여 칠하면 옅음) */
  alpha?: number;
}

export interface TextObj {
  id: string;
  type: "text";
  x: number;
  y: number;
  w: number;
  text: string;
  fontSize: number;
  color: string;
}

export interface ImageObj {
  id: string;
  type: "image";
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
}

export interface TableObj {
  id: string;
  type: "table";
  x: number;
  y: number;
  colWidths: number[];
  rowHeights: number[];
  /** 지워진 세로 선분: "r,c" = (r,c)와 (r,c+1) 사이 */
  vRemoved: string[];
  /** 지워진 가로 선분: "r,c" = (r,c)와 (r+1,c) 사이 */
  hRemoved: string[];
  /** 병합 그룹의 대표(좌상단) 셀 기준 텍스트 */
  cells: Record<string, string>;
  color: string;
  fontSize: number;
}

export type Verdict = "correct" | "incorrect" | "partial" | "none";

export interface AnswerObj {
  id: string;
  type: "answer";
  x: number;
  y: number;
  w: number;
  /** 사용자가 그린 경계 (페이지 좌표) */
  polygon: [number, number][];
  status: "loading" | "done" | "error";
  content: string;
  verdict: Verdict | null;
  collapsed: boolean;
  createdAt: number;
  materialNames: string[];
}

export type ShapeKind = "line" | "arrow" | "rect" | "ellipse" | "triangle" | "diamond" | "note";

/**
 * 도형·화살표·포스트잇.
 * - line/arrow: (x,y)가 시작점, (x+w, y+h)가 끝점 (w,h는 음수일 수 있음)
 * - 나머지: (x,y,w,h) 상자 (w,h > 0)
 */
export interface ShapeObj {
  id: string;
  type: "shape";
  shape: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 선 색 (포스트잇은 글자 색) */
  color: string;
  /** 선 굵기 */
  size: number;
  /** 채우기 색 (없으면 null). 포스트잇은 종이 색 */
  fill: string | null;
  /** 화살표 머리: 1 = 끝점, 2 = 양쪽 */
  heads?: 1 | 2;
  /** 도형 안 글자 */
  text?: string;
  fontSize?: number;
}

/** 스티커: 손그림을 하나로 묶은 객체 (흰 테두리 + 그림자) */
export interface StickerObj {
  id: string;
  type: "sticker";
  x: number;
  y: number;
  w: number;
  h: number;
  /** 원본 크기(srcW×srcH) 기준 로컬 좌표의 획 */
  strokes: StrokeObj[];
  srcW: number;
  srcH: number;
}

/** 스티커 보관함 항목 (노트와 상관없이 기기에 보관) */
export interface StickerDef {
  id: string;
  strokes: StrokeObj[];
  srcW: number;
  srcH: number;
  createdAt: number;
}

export type NoteObj = StrokeObj | TextObj | ImageObj | TableObj | AnswerObj | ShapeObj | StickerObj;

export type Template = "blank" | "lined" | "grid" | "dot";

export interface Page {
  id: string;
  notebookId: string;
  title: string;
  template: Template;
  width: number;
  height: number;
  objects: NoteObj[];
  createdAt: number;
  updatedAt: number;
}

export interface Notebook {
  id: string;
  title: string;
  color: string;
  pageIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface Material {
  id: string;
  notebookId: string;
  name: string;
  mime: string;
  kind: "pdf" | "text" | "image";
  size: number;
  fileId?: string;
  /** 아티팩트 모드: 브라우저에서 추출한 텍스트 (PDF는 [p.N] 페이지 표시 포함) */
  localText?: string;
  /** 아티팩트 모드: 이미지 자료 data URL */
  localImage?: string;
  status: "uploading" | "ready" | "error";
  error?: string;
  enabled: boolean;
  createdAt: number;
}

export type Tool = "select" | "pen" | "pencil" | "highlighter" | "eraser" | "text" | "table" | "ai" | "convert" | "hand" | "shape" | "sticker";

/** 도형 도구에서 고른 모양. auto = 손으로 그리면 알아서 인식 */
export type ShapeTool = "auto" | ShapeKind;

export interface Settings {
  apiKey: string;
  effort: "low" | "medium" | "high" | "xhigh";
  theme: "light" | "dark" | "system";
  penOnly: boolean;
  /** 사용자가 펜 전용 모드를 직접 바꾼 적이 있는지 (자동 켜기 방지) */
  penOnlyTouched: boolean;
  /** 붙여넣기·손글씨 변환·새 텍스트 상자의 기본 글자 크기 */
  textSize: number;
  /** true면 손글씨 변환 시 손글씨 크기를 따라감 */
  convertMatchHandwriting: boolean;
  /** 두 손가락으로 비틀어 화면 회전 */
  pinchRotate: boolean;
  /** 펜·연필로 크게 그린 도형을 떼면 자동으로 도형으로 */
  autoShapes: boolean;
  /** 도구 모음 위치·접힘 */
  toolbarDock: "top" | "right" | "bottom";
  toolbarCollapsed: boolean;
}

/** 손글씨 → 텍스트 변환 미리보기 */
export interface Conversion {
  pageId: string;
  strokeIds: string[];
  rect: Rect;
  status: "loading" | "ready" | "error";
  text: string;
  error?: string;
  fontSize: number;
  color: string;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
