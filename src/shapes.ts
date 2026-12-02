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

/** 점 p에서 꺾은선(닫힘 여부 선택)까지 최단 거리 */
function distToPolyline(p: XY, poly: XY[], closed: boolean) {
  let m = Infinity;
  const n = closed ? poly.length : poly.length - 1;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const d = distToSegment(p[0], p[1], a[0], a[1], b[0], b[1]);
    if (d < m) m = d;
  }
  return m;
}

/** 일정 간격으로 다시 뽑기 */
function resample(pts: XY[], n: number): XY[] {
  const L = pathLength(pts);
  if (L === 0 || pts.length < 2) return pts.slice();
  const step = L / (n - 1);
  const out: XY[] = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length && out.length < n; i++) {
    let a = pts[i - 1];
    const b = pts[i];
    let seg = dist(a, b);
    while (acc + seg >= step && out.length < n) {
      const t = (step - acc) / seg;
      const q: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      out.push(q);
      a = q;
      seg = dist(a, b);
      acc = 0;
    }
    acc += seg;
  }
  while (out.length < n) out.push(pts[pts.length - 1]);
  return out;
}

/** 상자에 맞춘 후보 도형의 외곽 (닫힌 다각형) */
function outlineOf(kind: "rect" | "ellipse" | "diamond" | "triUp" | "triDown", b: Rect): XY[] {
  const { x, y, w, h } = b;
  switch (kind) {
    case "rect":
      return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    case "diamond":
      return [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]];
    case "triUp":
      return [[x + w / 2, y], [x + w, y + h], [x, y + h]];
    case "triDown":
      return [[x, y], [x + w, y], [x + w / 2, y + h]];
    case "ellipse": {
      const out: XY[] = [];
      for (let i = 0; i < 48; i++) {
        const t = (i / 48) * Math.PI * 2;
        out.push([x + w / 2 + (w / 2) * Math.cos(t), y + h / 2 + (h / 2) * Math.sin(t)]);
      }
      return out;
    }
  }
}

/** 닫힌 다각형 둘레를 고르게 n개 점으로 */
function sampleOutline(poly: XY[], n: number): XY[] {
  return resample([...poly, poly[0]], n);
}

/**
 * 손으로 그린 한 획을 도형으로 인식. 모르겠으면 null.
 * - 닫힌 도형은 후보(사각형·원·마름모·삼각형)마다 '획 ↔ 후보 외곽' 양방향 평균 거리를 재서 가장 잘 맞는 것을 고름
 * - strict: 펜을 떼기만 했을 때(자동) — 더 확실한 경우만
 */
export function recognize(raw: XY[], minSize = 18, strict = false): Recognized | null {
  if (raw.length < 2) return null;
  const pts = dedupe(raw);
  if (pts.length < 2) return null;
  const L = pathLength(pts);
  const b = bbox(pts);
  const diag = Math.hypot(b.w, b.h);
  if (diag < minSize || L < minSize) return null;
  const s = pts[0], e = pts[pts.length - 1];

  // 1) 직선
  if (dist(s, e) / L > (strict ? 0.97 : 0.93)) {
    const [a, c] = snapLine(s, e);
    return { shape: "line", x: a[0], y: a[1], w: c[0] - a[0], h: c[1] - a[1] };
  }

  // 2) 한 번에 그린 화살표: 곧은 몸통 + 끝에서 뒤로 꺾인 머리 (한쪽 날개만 / 양쪽 날개 / 날개 사이 왕복 모두)
  {
    let tip = 0, far = 0;
    for (let i = 0; i < pts.length; i++) {
      const d = dist(s, pts[i]);
      if (d > far) {
        far = d;
        tip = i;
      }
    }
    if (tip > 1 && tip < pts.length - 1 && far > minSize) {
      const T = pts[tip];
      const shaft = pathLength(pts.slice(0, tip + 1));
      const tail = pts.slice(tip);
      const tailLen = pathLength(tail);
      const ux = (T[0] - s[0]) / far, uy = (T[1] - s[1]) / far;
      // 머리의 점들은 끝점 뒤쪽(몸통 쪽)에, 몸통에서 너무 멀지 않게
      let behind = true, spread = 0;
      for (const p of tail) {
        const along = (p[0] - T[0]) * ux + (p[1] - T[1]) * uy;
        if (along > far * 0.06) behind = false;
        spread = Math.max(spread, dist(p, T));
      }
      if (behind && shaft / far < 1.1 && tailLen < far * 1.3 && spread > far * 0.07 && spread < far * 0.45) {
        const [a, c] = snapLine(s, T);
        return { shape: "arrow", x: a[0], y: a[1], w: c[0] - a[0], h: c[1] - a[1], heads: 1 };
      }
    }
  }

  // 3) 닫힌 도형: 끝이 시작 근처로 돌아와야 함
  const big = Math.max(b.w, b.h);
  const gap = dist(s, e);
  if (gap > Math.max(0.3 * big, 16)) return null;
  if (L < 2.2 * big) return null; // 왔다 갔다 한 선
  if (Math.min(b.w, b.h) < 0.12 * big) return null; // 너무 납작하면 선

  const P = resample(pts, 96);
  const kinds = ["rect", "ellipse", "diamond", "triUp", "triDown"] as const;
  let best: (typeof kinds)[number] | null = null, bestScore = Infinity;
  for (const k of kinds) {
    const outline = outlineOf(k, b);
    let d1 = 0;
    for (const p of P) d1 += distToPolyline(p, outline, true);
    d1 /= P.length;
    // 반대로: 후보 외곽이 획으로 다 덮였는지 (모서리를 빼먹으면 점수가 나빠짐)
    const O = sampleOutline(outline, 64);
    let d2 = 0;
    for (const q of O) d2 += distToPolyline(q, P, false);
    d2 /= O.length;
    const score = (d1 + d2) / 2 / diag;
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  }
  if (!best || bestScore > (strict ? 0.045 : 0.075)) return null;

  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  switch (best) {
    case "ellipse":
      // 거의 정원이면 정원으로
      if (Math.abs(b.w - b.h) < 0.12 * big) {
        const d = (b.w + b.h) / 2;
        return { shape: "ellipse", x: cx - d / 2, y: cy - d / 2, w: d, h: d };
      }
      return { shape: "ellipse", x: b.x, y: b.y, w: b.w, h: b.h };
    case "rect":
      return { shape: "rect", x: b.x, y: b.y, w: b.w, h: b.h };
    case "diamond":
      return { shape: "diamond", x: b.x, y: b.y, w: b.w, h: b.h };
    case "triUp":
      return { shape: "triangle", x: b.x, y: b.y, w: b.w, h: b.h };
    case "triDown":
      return { shape: "triangle", x: b.x, y: b.y + b.h, w: b.w, h: -b.h }; // h<0 → 뒤집힌 삼각형
  }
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
  const ends0: XY[] = [
    [line.x, line.y],
    [line.x + line.w, line.y + line.h],
  ];
  // 날개 한쪽만 (짧은 직선): 선 끝에서 몸통 쪽으로 비스듬히
  if (poly.length === 2) {
    const len = dist(poly[0], poly[1]);
    if (len < 0.05 * lineLen || len > 0.5 * lineLen) return null;
    for (const k of [1, 0] as const) {
      const Pk = ends0[k], Qk = ends0[1 - k];
      const tol = Math.max(18, 0.12 * lineLen);
      const [near, other] = dist(poly[0], Pk) < dist(poly[1], Pk) ? [poly[0], poly[1]] : [poly[1], poly[0]];
      if (dist(near, Pk) > tol) continue;
      const ang = angleAt(other, Pk, Qk);
      if (ang > 12 && ang < 70) return k;
    }
    return null;
  }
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
