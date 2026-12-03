/**
 * 씬 그래프 객체 ↔ 노트 객체.
 * - 메모 사진 가져오기: 누끼(sticker) → 그림(ImageObj, 원래 객체를 cutout.vector에 보관), 글 → 텍스트, 화살표·연결선 → 펜 획
 * - Magic Pen 결과(MagicAdd) → 노트 객체
 * 도형은 노트에 '도형' 객체가 없으므로 깔끔한 펜 획(꼭짓점을 따라 고르게 찍은 점)으로 그린다.
 */
import type { SceneObject, SceneShape, Vec2 } from "../shared/scene";

type SceneShapeGeometry = SceneShape["geometry"];
import type { MagicAdd } from "../shared/magicPrompts";
import { pathPolylines } from "../shared/scenePath";
import type { ImageObj, NoteObj, Point, StrokeObj, TableObj, TextObj } from "./types";
import { uid } from "./util";

const INK = "#2b2b2b";
const hex = (c: string | null | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : INK);

/** 꺾은선을 고른 간격의 점으로 (펜 획이 매끈하게 그려지도록) */
function densify(pts: Vec2[], step = 6, closed = false): Point[] {
  const src = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  const out: Point[] = [];
  for (let i = 0; i < src.length - 1; i++) {
    const [ax, ay] = src[i], [bx, by] = src[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, 0.5]);
  }
  const last = src[src.length - 1];
  if (last) out.push([last[0], last[1], 0.5]);
  if (out.length === 1) out.push([out[0][0] + 0.1, out[0][1] + 0.1, 0.5]);
  return out;
}

/** 손글씨 상자 높이에 줄 수를 맞춘 글자 크기 (줄 간격 1.35 가정) */
function fitFont(text: string, h: number, guess?: number) {
  const lines = Math.max(1, text.split("\n").length);
  const byBox = h / lines / 1.55;
  return Math.round(Math.max(11, Math.min(60, guess ? Math.min(guess, byBox) : byBox)));
}

export function strokeOf(pts: Vec2[], color: string, size: number, closed = false): StrokeObj {
  return { id: uid(), type: "stroke", tool: "pen", color: hex(color), size: Math.max(1.5, Math.min(12, size)), points: densify(pts, 6, closed) };
}

export function ellipsePts(cx: number, cy: number, rx: number, ry: number): Vec2[] {
  const n = Math.max(24, Math.round((rx + ry) / 4));
  return Array.from({ length: n }, (_, i) => [cx + rx * Math.cos((i / n) * Math.PI * 2), cy + ry * Math.sin((i / n) * Math.PI * 2)] as Vec2);
}

/** 화살촉 두 줄 (끝점 tip, 들어오는 방향의 앞 점 from) */
export function arrowHead(from: Vec2, tip: Vec2, color: string, size: number): StrokeObj {
  const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const L = Math.max(10, size * 4);
  const p1: Vec2 = [tip[0] - L * Math.cos(a - 0.45), tip[1] - L * Math.sin(a - 0.45)];
  const p2: Vec2 = [tip[0] - L * Math.cos(a + 0.45), tip[1] - L * Math.sin(a + 0.45)];
  return strokeOf([p1, tip, p2], color, size);
}

function shapeKindPts(kind: string, x: number, y: number, w: number, h: number): { pts: Vec2[]; closed: boolean } {
  switch (kind) {
    case "ellipse":
      return { pts: ellipsePts(x + w / 2, y + h / 2, w / 2, h / 2), closed: true };
    case "diamond":
      return { pts: [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]], closed: true };
    case "triangle":
      return { pts: [[x + w / 2, y], [x + w, y + h], [x, y + h]], closed: true };
    default:
      return { pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true };
  }
}

/** 씬 객체 하나 → 노트 객체들 (페이지 좌표의 씬이라고 본다) */
export function sceneToNote(o: SceneObject): NoteObj[] {
  const sw = Math.max(2, o.strokeWidth || 3);
  switch (o.type) {
    case "text": {
      const t: TextObj = { id: uid(), type: "text", x: o.bbox.x - 4, y: o.bbox.y - 4, w: Math.max(60, o.bbox.w + 16), text: o.text, fontSize: fitFont(o.text, o.bbox.h, o.fontSize), color: hex(o.color) };
      return [t];
    }
    case "shape": {
      // 캔버스 앱에서 온 씬은 타원 말고는 geometry 없이 bbox만 있다 (kind: rect·rounded·diamond…)
      const g = o.geometry as SceneShapeGeometry | undefined;
      if (g && "cx" in g) return [strokeOf(ellipsePts(g.cx, g.cy, g.rx, g.ry), o.color, sw, true)];
      if (g && "points" in g && g.points?.length > 2) return [strokeOf(g.points, o.color, sw, true)];
      const { pts } = shapeKindPts(o.kind, o.bbox.x, o.bbox.y, o.bbox.w, o.bbox.h);
      return [strokeOf(pts, o.color, sw, true)];
    }
    case "connector": {
      const a = o.from.point, b = o.to.point;
      const out: NoteObj[] = [strokeOf([a, b], o.color, sw)];
      if (o.arrowheads?.end) out.push(arrowHead(a, b, o.color, sw));
      if (o.arrowheads?.start) out.push(arrowHead(b, a, o.color, sw));
      return out;
    }
    case "path": {
      const lines = pathPolylines(o.d);
      const out: NoteObj[] = lines.map((l) => strokeOf(l, o.color, sw));
      const main = lines.sort((p, q) => q.length - p.length)[0];
      if (o.role === "arrow" && main && main.length > 1) {
        if (o.arrowhead === "end" || o.arrowhead === "both") out.push(arrowHead(main[Math.max(0, main.length - 3)], main[main.length - 1], o.color, sw));
        if (o.arrowhead === "start" || o.arrowhead === "both") out.push(arrowHead(main[Math.min(main.length - 1, 2)], main[0], o.color, sw));
      }
      return out;
    }
    case "sticker": {
      if (!o.image) return [];
      const img: ImageObj = { id: uid(), type: "image", x: o.bbox.x, y: o.bbox.y, w: o.bbox.w, h: o.bbox.h, src: o.image, cutout: { caption: o.caption, vector: o.vector ?? [] } };
      return [img];
    }
  }
}

/** 씬 객체를 페이지로 옮긴다: p' = p·s + (dx, dy) */
export function placeScene(o: SceneObject, s: number, dx: number, dy: number): SceneObject {
  const P = ([x, y]: Vec2): Vec2 => [x * s + dx, y * s + dy];
  const c = structuredClone(o);
  c.bbox = { x: c.bbox.x * s + dx, y: c.bbox.y * s + dy, w: c.bbox.w * s, h: c.bbox.h * s };
  c.strokeWidth = (c.strokeWidth || 3) * s;
  const pathD = (d: string) => pathPolylines(d).map((l) => "M" + l.map(P).map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L")).join(" ");
  if (c.type === "text") c.fontSize = (c.fontSize || 18) * s;
  if ("ink" in c && c.ink) c.ink = pathD(c.ink);
  if (c.type === "shape" && c.geometry) c.geometry = "cx" in c.geometry ? { cx: c.geometry.cx * s + dx, cy: c.geometry.cy * s + dy, rx: c.geometry.rx * s, ry: c.geometry.ry * s } : { points: c.geometry.points.map(P) };
  if (c.type === "connector") {
    c.from.point = P(c.from.point);
    c.to.point = P(c.to.point);
  }
  if (c.type === "path") c.d = pathD(c.d);
  if (c.type === "sticker" && c.vector) c.vector = c.vector.map((v) => placeScene(v, s, dx, dy));
  return c;
}

/** Magic Pen이 돌려준 새 객체 → 노트 객체 */
export function magicToNote(a: MagicAdd): NoteObj[] {
  const color = hex(a.color);
  const sw = Math.max(2, a.strokeWidth ?? 3);
  const x = a.x ?? 0, y = a.y ?? 0, w = Math.max(4, a.w ?? 80), h = Math.max(4, a.h ?? 40);
  switch (a.kind) {
    case "text": {
      if (!a.text?.trim()) return [];
      const t: TextObj = { id: uid(), type: "text", x, y, w: Math.max(60, a.w ?? 240), text: a.text.replace(/\s+$/, ""), fontSize: Math.round(Math.max(10, Math.min(72, a.fontSize ?? 20))), color };
      return [t];
    }
    case "rect":
    case "ellipse":
    case "diamond":
    case "triangle": {
      const { pts, closed } = shapeKindPts(a.kind, x, y, w, h);
      return [strokeOf(pts, color, sw, closed)];
    }
    case "line":
    case "arrow":
    case "polyline": {
      const pts = (a.points ?? []).filter((p) => p.length >= 2).map((p) => [p[0], p[1]] as Vec2);
      if (pts.length < 2) return [];
      const out: NoteObj[] = [strokeOf(pts, color, sw)];
      if (a.kind === "arrow") out.push(arrowHead(pts[pts.length - 2], pts[pts.length - 1], color, sw));
      return out;
    }
    case "table": {
      const rows = Math.max(1, Math.min(30, Math.round(a.rows ?? a.cells?.length ?? 2)));
      const cols = Math.max(1, Math.min(12, Math.round(a.cols ?? a.cells?.[0]?.length ?? 2)));
      const cells: Record<string, string> = {};
      (a.cells ?? []).forEach((row, r) => row.forEach((v, c) => v && r < rows && c < cols && (cells[`${r},${c}`] = v)));
      const cw = a.colWidth ?? (a.w ? a.w / cols : 130), rh = a.rowHeight ?? (a.h ? a.h / rows : 44);
      const t: TableObj = { id: uid(), type: "table", x, y, colWidths: Array(cols).fill(Math.max(40, cw)), rowHeights: Array(rows).fill(Math.max(28, rh)), vRemoved: [], hRemoved: [], cells, color, fontSize: Math.round(a.fontSize ?? 16) };
      return [t];
    }
  }
}
