/**
 * 도형 인식과 도형 그리기.
 * - recognize(): 손으로 그린 획 → 선/화살표/사각형/원/삼각형/마름모
 * - matchArrowHead(): 방금 그린 선 끝에 "V"를 그리면 화살표로
 * - shapePath(): 화면(SVG)과 내보내기(Path2D)가 같이 쓰는 경로
 */
import type { Rect, ShapeKind, ShapeObj, StickerObj, StrokeObj } from "./types";
import { distToSegment } from "./geometry";

type XY = [number, number];

export const NOTE_COLORS = ["#fff3a6", "#ffd6e0", "#cdeffd", "#d3f5d0", "#ffe1bf", "#e6dcff"];

export const SHAPE_LABELS: Record<ShapeKind | "auto", string> = {
  auto: "자동 인식",
  line: "선",
  arrow: "화살표",
  rect: "사각형",
  ellipse: "원",
  triangle: "삼각형",
  diamond: "마름모",
  note: "포스트잇",
};

/* ---------------- 기본 계산 ---------------- */

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function pathLength(pts: XY[]) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

function bbox(pts: XY[]): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 가까운 점 생략 */
function dedupe(pts: XY[], tol = 2): XY[] {
  const out: XY[] = [pts[0]];
  for (const p of pts) if (dist(p, out[out.length - 1]) >= tol) out.push(p);
  if (out.length > 1 && dist(out[out.length - 1], pts[pts.length - 1]) > 0) out.push(pts[pts.length - 1]);
  return out;
}

/** Douglas–Peucker 단순화 */
function dp(pts: XY[], eps: number): XY[] {
  if (pts.length < 3) return pts.slice();
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let maxD = -1, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSegment(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1]);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= eps) return [a, b];
  const l = dp(pts.slice(0, idx + 1), eps);
  const r = dp(pts.slice(idx), eps);
  return [...l.slice(0, -1), ...r];
}

/** 꼭짓점 b에서의 각도 (도) */
function angleAt(a: XY, b: XY, c: XY) {
  const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
  const n = Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]);
  if (!n) return 180;
  return (Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / n))) * 180) / Math.PI;
}

/** 거의 수평/수직이면 맞춤 */
function snapLine(a: XY, b: XY): [XY, XY] {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const ang = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
  if (ang < 7 || ang > 173) return [a, [b[0], a[1]]];
  if (Math.abs(ang - 90) < 7) return [a, [a[0], b[1]]];
  return [a, b];
}

/* ---------------- 인식 ---------------- */

export interface Recognized {
  shape: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  heads?: 1 | 2;
}

/**
 * 손으로 그린 한 획을 도형으로 인식. 모르겠으면 null.
 * minSize: 이보다 작은 획은 글씨일 가능성이 커서 무시
 */
export function recognize(raw: XY[], minSize = 18): Recognized | null {
  if (raw.length < 2) return null;
  const pts = dedupe(raw);
  if (pts.length < 2) return null;
  const L = pathLength(pts);
  const b = bbox(pts);
  const diag = Math.hypot(b.w, b.h);
  if (diag < minSize || L < minSize) return null;
  const s = pts[0], e = pts[pts.length - 1];

  // 1) 직선
  if (dist(s, e) / L > 0.93) {
    const [a, c] = snapLine(s, e);
    return { shape: "line", x: a[0], y: a[1], w: c[0] - a[0], h: c[1] - a[1] };
  }

  // 2) 한 번에 그린 화살표: 곧게 뻗은 몸통 + 끝에서 짧게 꺾인 머리
  {
    let tip = 0, far = 0;
    for (let i = 0; i < pts.length; i++) {
      const d = dist(s, pts[i]);
      if (d > far) {
        far = d;
        tip = i;
      }
    }
    if (tip > 1 && tip < pts.length - 2) {
      const shaft = pathLength(pts.slice(0, tip + 1));
      const tail = pts.slice(tip);
      const tailLen = pathLength(tail);
      const tailSpread = Math.max(...tail.map((p) => dist(p, pts[tip])));
      if (far / shaft > 0.9 && tailLen < far * 0.75 && tailSpread > far * 0.06 && tailSpread < far * 0.4) {
        const [a, c] = snapLine(s, pts[tip]);
        return { shape: "arrow", x: a[0], y: a[1], w: c[0] - a[0], h: c[1] - a[1], heads: 1 };
      }
    }
  }

  // 3) 닫힌 도형
  const gap = dist(s, e);
  if (gap > Math.max(0.28 * Math.max(b.w, b.h), 16)) return null;
  if (L < 2.2 * Math.max(b.w, b.h)) return null; // 왔다 갔다 한 선

  const closed = [...pts, s];
  let poly = dp(closed, 0.075 * diag);
  // 시작=끝 중복 제거 후, 거의 일직선(170° 근처)인 꼭짓점 제거
  if (poly.length > 1 && dist(poly[0], poly[poly.length - 1]) < 0.1 * diag) poly = poly.slice(0, -1);
  let changed = true;
  while (changed && poly.length > 3) {
    changed = false;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[(i - 1 + poly.length) % poly.length], c = poly[(i + 1) % poly.length];
      if (angleAt(a, poly[i], c) > 150 || dist(a, poly[i]) < 0.08 * diag) {
        poly.splice(i, 1);
        changed = true;
        break;
      }
    }
  }

  // 원/타원: 중심에서의 정규화된 거리가 고른지
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const rx = Math.max(1, b.w / 2), ry = Math.max(1, b.h / 2);
  let dev = 0;
  for (const [x, y] of pts) dev += Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1);
  dev /= pts.length;

  if (poly.length === 3 && dev > 0.1) {
    // 꼭대기가 위인지 아래인지
    const top = poly.filter(([, y]) => y < cy).length;
    const apexUp = top === 1;
    return apexUp
      ? { shape: "triangle", x: b.x, y: b.y, w: b.w, h: b.h }
      : { shape: "triangle", x: b.x, y: b.y + b.h, w: b.w, h: -b.h }; // h<0 → 뒤집힌 삼각형
  }
  if (poly.length === 4 && dev > 0.08) {
    // 마름모: 꼭짓점이 상자 변의 가운데 근처
    const mids: XY[] = [
      [cx, b.y],
      [b.x + b.w, cy],
      [cx, b.y + b.h],
      [b.x, cy],
    ];
    const nearMid = poly.filter((p) => mids.some((m) => dist(p, m) < 0.22 * Math.max(b.w, b.h))).length;
    if (nearMid >= 3) return { shape: "diamond", x: b.x, y: b.y, w: b.w, h: b.h };
    return { shape: "rect", x: b.x, y: b.y, w: b.w, h: b.h };
  }
  if (dev < 0.2) {
    // 거의 정원이면 정원으로
    if (Math.abs(b.w - b.h) < 0.12 * Math.max(b.w, b.h)) {
      const d = (b.w + b.h) / 2;
      return { shape: "ellipse", x: cx - d / 2, y: cy - d / 2, w: d, h: d };
    }
    return { shape: "ellipse", x: b.x, y: b.y, w: b.w, h: b.h };
  }
  if (poly.length === 4) return { shape: "rect", x: b.x, y: b.y, w: b.w, h: b.h };
  return null;
}

/**
 * 방금 만든 선/화살표의 끝에 "V"(꺾쇠)를 그렸는지.
 * 맞으면 머리가 붙을 끝(0 = 시작점, 1 = 끝점)을 돌려줌
 */
export function matchArrowHead(raw: XY[], line: ShapeObj): 0 | 1 | null {
  if (line.shape !== "line" && line.shape !== "arrow") return null;
  const pts = dedupe(raw);
  const b = bbox(pts);
  const diag = Math.hypot(b.w, b.h);
  const lineLen = Math.hypot(line.w, line.h);
  if (diag < 6 || diag > lineLen * 0.7) return null;
  const poly = dp(pts, 0.18 * diag);
  if (poly.length !== 3) return null;
  const [a, v, c] = poly;
  const ang = angleAt(a, v, c);
  if (ang < 15 || ang > 140) return null;
  const ends: XY[] = [
    [line.x, line.y],
    [line.x + line.w, line.y + line.h],
  ];
  for (const k of [1, 0] as const) {
    const P = ends[k], Q = ends[1 - k];
    if (dist(v, P) > Math.max(22, 0.3 * lineLen)) continue;
    // 꺾쇠가 선 바깥쪽을 향해야 함: 두 팔의 가운데가 선 쪽(Q 방향)에 있어야
    const m: XY = [(a[0] + c[0]) / 2 - v[0], (a[1] + c[1]) / 2 - v[1]];
    const dir: XY = [Q[0] - P[0], Q[1] - P[1]];
    if (m[0] * dir[0] + m[1] * dir[1] > 0) return k;
  }
  return null;
}

/** 두 점으로 도형 만들기 (도형 도구로 직접 끌어서 그릴 때) */
export function shapeFromDrag(kind: ShapeKind, a: XY, b: XY, square: boolean): Recognized {
  if (kind === "line" || kind === "arrow") {
    const [p, q] = square ? snapLine(a, b) : [a, b];
    return { shape: kind, x: p[0], y: p[1], w: q[0] - p[0], h: q[1] - p[1], heads: kind === "arrow" ? 1 : undefined };
  }
  let w = b[0] - a[0], h = b[1] - a[1];
  if (square) {
    const m = Math.max(Math.abs(w), Math.abs(h));
    w = Math.sign(w || 1) * m;
    h = Math.sign(h || 1) * m;
  }
  return { shape: kind, x: Math.min(a[0], a[0] + w), y: Math.min(a[1], a[1] + h), w: Math.abs(w), h: Math.abs(h) };
}

/* ---------------- 그리기 ---------------- */

export const isLinear = (s: { shape: ShapeKind }) => s.shape === "line" || s.shape === "arrow";

/** 도형 외곽 상자 (선은 정규화) */
export function shapeBox(s: Pick<ShapeObj, "x" | "y" | "w" | "h">): Rect {
  return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) };
}

function headPath(tip: XY, from: XY, size: number) {
  const len = Math.max(12, size * 4.5);
  const ang = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const spread = (28 * Math.PI) / 180;
  const p1: XY = [tip[0] - len * Math.cos(ang - spread), tip[1] - len * Math.sin(ang - spread)];
  const p2: XY = [tip[0] - len * Math.cos(ang + spread), tip[1] - len * Math.sin(ang + spread)];
  return `M${p1[0].toFixed(1)} ${p1[1].toFixed(1)} L${tip[0].toFixed(1)} ${tip[1].toFixed(1)} L${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
}

/** SVG path d (Path2D에도 그대로 사용) */
export function shapePath(s: Pick<ShapeObj, "shape" | "x" | "y" | "w" | "h" | "size" | "heads">): string {
  const f = (n: number) => n.toFixed(1);
  const { x, y, w, h } = s;
  switch (s.shape) {
    case "line":
    case "arrow": {
      const a: XY = [x, y], b: XY = [x + w, y + h];
      let d = `M${f(a[0])} ${f(a[1])} L${f(b[0])} ${f(b[1])}`;
      if (s.shape === "arrow") {
        d += " " + headPath(b, a, s.size);
        if (s.heads === 2) d += " " + headPath(a, b, s.size);
      }
      return d;
    }
    case "rect":
    case "note": {
      const b = shapeBox(s);
      const r = Math.min(s.shape === "note" ? 4 : 10, b.w / 4, b.h / 4);
      return `M${f(b.x + r)} ${f(b.y)} H${f(b.x + b.w - r)} A${r} ${r} 0 0 1 ${f(b.x + b.w)} ${f(b.y + r)} V${f(b.y + b.h - r)} A${r} ${r} 0 0 1 ${f(b.x + b.w - r)} ${f(b.y + b.h)} H${f(b.x + r)} A${r} ${r} 0 0 1 ${f(b.x)} ${f(b.y + b.h - r)} V${f(b.y + r)} A${r} ${r} 0 0 1 ${f(b.x + r)} ${f(b.y)} Z`;
    }
    case "ellipse": {
      const b = shapeBox(s);
      const rx = b.w / 2, ry = b.h / 2, cx = b.x + rx, cy = b.y + ry;
      return `M${f(cx - rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)} Z`;
    }
    case "triangle": {
      // h<0이면 꼭대기가 아래 (y가 바닥이 아닌 꼭대기 쪽 변)
      const apexY = y, baseY = y + h;
      return `M${f(x + w / 2)} ${f(apexY)} L${f(x + w)} ${f(baseY)} L${f(x)} ${f(baseY)} Z`;
    }
    case "diamond": {
      const b = shapeBox(s);
      return `M${f(b.x + b.w / 2)} ${f(b.y)} L${f(b.x + b.w)} ${f(b.y + b.h / 2)} L${f(b.x + b.w / 2)} ${f(b.y + b.h)} L${f(b.x)} ${f(b.y + b.h / 2)} Z`;
    }
  }
}

/** 지우개·선택: 도형의 선에 닿는지 (포스트잇·채운 도형은 안쪽도) */
export function shapeHit(s: ShapeObj, px: number, py: number, rad: number, inside = false) {
  const r = rad + s.size / 2 + 2;
  if (isLinear(s)) return distToSegment(px, py, s.x, s.y, s.x + s.w, s.y + s.h) < r;
  const b = shapeBox(s);
  const inBox = px >= b.x - r && px <= b.x + b.w + r && py >= b.y - r && py <= b.y + b.h + r;
  if (!inBox) return false;
  if (inside || s.shape === "note" || s.fill) {
    if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return true;
  }
  // 외곽선 근처 (상자 기준 근사; 원은 정규화 거리)
  if (s.shape === "ellipse") {
    const rx = b.w / 2, ry = b.h / 2;
    const d = Math.hypot((px - b.x - rx) / Math.max(1, rx), (py - b.y - ry) / Math.max(1, ry));
    return Math.abs(d - 1) * Math.min(rx, ry) < r;
  }
  const dx = Math.min(Math.abs(px - b.x), Math.abs(px - b.x - b.w));
  const dy = Math.min(Math.abs(py - b.y), Math.abs(py - b.y - b.h));
  return dx < r || dy < r;
}

/** 도형을 그려진 위치 그대로 기준점 중심 s배 */
export function scaleShape(o: ShapeObj, ox: number, oy: number, s: number): ShapeObj {
  return {
    ...o,
    x: ox + (o.x - ox) * s,
    y: oy + (o.y - oy) * s,
    w: o.w * s,
    h: o.h * s,
    size: Math.max(1, o.size * Math.sqrt(s)),
    fontSize: o.fontSize ? Math.max(8, o.fontSize * s) : o.fontSize,
  };
}

/** 글자를 넣을 수 있는 도형 */
export const canHoldText = (s: ShapeObj) => !isLinear(s);

/** "#rrggbb" + 투명도 */
export function withAlpha(hex: string, a: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  return hex + Math.round(a * 255).toString(16).padStart(2, "0");
}

/* ---------------- 스티커 ---------------- */

/** 획 여러 개 → 스티커 (획은 상자 기준 로컬 좌표로) */
export function makeSticker(strokes: StrokeObj[], box: Rect, id: string): StickerObj {
  const pad = 8;
  const x0 = box.x - pad, y0 = box.y - pad;
  return {
    id,
    type: "sticker",
    x: x0,
    y: y0,
    w: box.w + pad * 2,
    h: box.h + pad * 2,
    srcW: box.w + pad * 2,
    srcH: box.h + pad * 2,
    strokes: strokes.map((s) => ({ ...s, points: s.points.map(([x, y, p]) => [x - x0, y - y0, p]) })),
  };
}

/** 스티커 → 원래 획 (풀기) */
export function unpackSticker(st: StickerObj, newId: () => string): StrokeObj[] {
  const k = st.w / st.srcW;
  return st.strokes.map((s) => ({
    ...s,
    id: newId(),
    size: s.size * k,
    points: s.points.map(([x, y, p]) => [st.x + x * k, st.y + y * k, p]),
  }));
}
