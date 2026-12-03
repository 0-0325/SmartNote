/**
 * 모델의 1차 결과(Detection: 무엇이 대략 어디에)를 원본 픽셀에 맞춰 씬 그래프(SceneDoc)로 만든다.
 *
 *  1. sticker: 상자 안 잉크를 통째로 가져가고 그 영역을 잘라 이미지로 보관
 *  2. shape:   상자 안 잉크에 타원·사각형을 맞추고, 테두리 근처 픽셀만 가져감 (안의 글자는 남김)
 *  3. 나머지:  남은 잉크를 연결 요소로 나눠, 색이 같고 가장 많이 겹치는 객체에 붙임
 *  4. 객체마다 정밀 기하: 실제 잉크 경계, 중심선 SVG path, 획 굵기, 대표 색, 연결선 끝점
 */
import type {
  Box, Detection, DetectedObject, SceneDoc, SceneObject, SceneRelation, Vec2,
} from "../../shared/scene.js";
import { SCENE_VERSION } from "../../shared/scene.js";
import { type CutoutPolicy, DEFAULT_FIDELITY_THRESHOLD, stickerFallback } from "./fidelity.js";
import {
  type Ellipse, type Ink, type Raster, colorClass, components, ellipseAnchor, ellipseDistance, encodePng,
  extractInk, fitEllipse, hexOf, parseColor, sameColor, skeletonize, toPathD, tracePolylines,
} from "./raster.js";

export interface RefineResult {
  doc: SceneDoc;
  /** 사람이 확인할 만한 문제 (놓친 잉크, 빈 객체 등) */
  warnings: string[];
}

const clampBox = (b: Box, W: number, H: number): Box => {
  const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
  return { x, y, w: Math.max(1, Math.min(W, Math.ceil(b.x + b.w)) - x), h: Math.max(1, Math.min(H, Math.ceil(b.y + b.h)) - y) };
};
const pad = (b: Box, k: number): Box => ({ x: b.x - k, y: b.y - k, w: b.w + 2 * k, h: b.h + 2 * k });
const toBox = ([x, y, w, h]: number[]): Box => ({ x, y, w, h });
const area = (b: Box) => b.w * b.h;
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const round = (n: number) => Math.round(n * 10) / 10;

/** 픽셀 목록의 경계 상자. 큰 객체에서 Math.min(...xs)가 스택을 넘지 않도록 반복문으로 잰다 */
function extent(px: number[], W: number, inclusive: 0 | 1): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of px) {
    const x = p % W, y = (p / W) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x: x0, y: y0, w: x1 - x0 + inclusive, h: y1 - y0 + inclusive };
}

/** 상자에 내접하는 도형의 꼭짓점 (사각형·마름모·삼각형, 그 밖은 사각형) */
function polygonFor(kind: DetectedObject["shapeKind"], b: Box): Vec2[] {
  const { x, y, w, h } = b;
  if (kind === "diamond") return [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]];
  if (kind === "triangle") return [[x + w / 2, y], [x + w, y + h], [x, y + h]];
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

/** 점에서 닫힌 다각형의 변(선분)까지 가장 가까운 거리 */
function polygonDistance(poly: Vec2[], px: number, py: number): number {
  let best = Infinity;
  for (let k = 0; k < poly.length; k++) {
    const [ax, ay] = poly[k], [bx, by] = poly[(k + 1) % poly.length];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
  }
  return best;
}

/** 점에서 가장 가까운 다각형 변 위의 점 */
function polygonNearest(poly: Vec2[], [px, py]: Vec2): Vec2 {
  let best: Vec2 = poly[0], bd = Infinity;
  for (let k = 0; k < poly.length; k++) {
    const [ax, ay] = poly[k], [bx, by] = poly[(k + 1) % poly.length];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    const q: Vec2 = [ax + t * dx, ay + t * dy];
    const d = Math.hypot(px - q[0], py - q[1]);
    if (d < bd) (bd = d), (best = q);
  }
  return best;
}

function polygonContains(poly: Vec2[], [px, py]: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** from에서 toward 쪽으로 쏜 반직선이 다각형 변과 처음 만나는 점 */
function polygonRayHit(poly: Vec2[], from: Vec2, toward: Vec2): Vec2 | null {
  const rx = toward[0] - from[0], ry = toward[1] - from[1];
  let best: Vec2 | null = null, bt = Infinity;
  for (let k = 0; k < poly.length; k++) {
    const [ax, ay] = poly[k], [bx, by] = poly[(k + 1) % poly.length];
    const sx = bx - ax, sy = by - ay;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - from[0]) * sy - (ay - from[1]) * sx) / den;
    const u = ((ax - from[0]) * ry - (ay - from[1]) * rx) / den;
    if (t > 0 && u >= 0 && u <= 1 && t < bt) (bt = t), (best = [from[0] + t * rx, from[1] + t * ry]);
  }
  return best;
}

/**
 * 변마다 직선을 맞춰 다각형을 다시 잡는다. 픽셀을 가장 가까운 변에 나누고, 주축으로 직선을 맞춘 뒤
 * 직선에서 3px 넘게 떨어진 픽셀(도형에 붙은 연결선 가지, 글자)은 빼고 다시 맞춘다. 꼭짓점 = 이웃한 두 직선의 교점.
 * 경계 상자의 최소·최대를 쓰면 변 밖으로 뻗은 연결선이 변을 끌어당긴다.
 */
function fitPolygon(guess: Vec2[], pts: Vec2[], tol: number): Vec2[] {
  const n = guess.length;
  type Line = { cx: number; cy: number; ux: number; uy: number };
  const lineOf = (a: Vec2, b: Vec2): Line => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L };
  };
  const dist = (l: Line, [x, y]: Vec2) => Math.abs(-(x - l.cx) * l.uy + (y - l.cy) * l.ux);
  let lines = guess.map((a, k) => lineOf(a, guess[(k + 1) % n]));
  let poly = guess;
  for (const band of [tol, 3, 3]) {
    const groups: Vec2[][] = lines.map(() => []);
    for (const p of pts) {
      let bk = -1, bd = Infinity;
      for (let k = 0; k < n; k++) {
        const d = polygonDistance([poly[k], poly[(k + 1) % n]], p[0], p[1]);
        if (d < bd) (bd = d), (bk = k);
      }
      if (bk >= 0 && bd <= tol && dist(lines[bk], p) <= band) groups[bk].push(p);
    }
    lines = lines.map((l, k) => {
      const g = groups[k];
      if (g.length < 5) return l;
      const mx = g.reduce((s, p) => s + p[0], 0) / g.length, my = g.reduce((s, p) => s + p[1], 0) / g.length;
      let sxx = 0, syy = 0, sxy = 0;
      for (const [x, y] of g) (sxx += (x - mx) ** 2), (syy += (y - my) ** 2), (sxy += (x - mx) * (y - my));
      const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      return { cx: mx, cy: my, ux: Math.cos(ang), uy: Math.sin(ang) };
    });
    const next = lines.map((l, k): Vec2 => {
      const m = lines[(k + n - 1) % n];
      const den = m.ux * l.uy - m.uy * l.ux;
      if (Math.abs(den) < 1e-6) return guess[k];
      const t = ((l.cx - m.cx) * l.uy - (l.cy - m.cy) * l.ux) / den;
      const v: Vec2 = [m.cx + t * m.ux, m.cy + t * m.uy];
      // 직선이 거의 나란해 교점이 멀리 튀면 처음 짐작을 쓴다
      return Math.hypot(v[0] - guess[k][0], v[1] - guess[k][1]) > 2 * tol + 10 ? guess[k] : v;
    });
    poly = next;
  }
  return poly;
}

/**
 * 도형 테두리의 소유 띠(px). 맞춘 중심선에서 15px 안쪽 잉크까지 거리의 90번째 값 + 1.5px.
 * 테두리 픽셀이 대부분이라 붙은 연결선·글자 몇 조각은 이 값을 거의 움직이지 못한다. 굵은 펜이면 띠도 넓어진다.
 */
function strokeBand(dists: number[], min: number): number {
  const d = dists.filter((v) => v <= 15).sort((a, b) => a - b);
  if (d.length < 10) return min;
  const band = Math.max(min, Math.min(14, 2 * d[Math.floor(d.length * 0.5)] + 1.5));
  return band;
}

export function refine(
  raster: Raster,
  det: Detection,
  opts: {
    name: string;
    model: string;
    /** 누끼 정책 (기본 all: 도형·그림은 모두 누끼, 화살표·연결선만 객체) */
    cutout?: CutoutPolicy;
    /** cutout이 fidelity일 때 기준 */
    fidelityThreshold?: number;
  },
): RefineResult {
  const { width: W, height: H } = raster;
  const ink: Ink = extractInk(raster);
  const owner = new Int32Array(W * H).fill(-1);
  const warnings: string[] = [];
  const objs = det.objects;
  const owned: number[][] = objs.map(() => []);
  const claim = (oi: number, p: number) => {
    if (owner[p] !== -1) return;
    owner[p] = oi;
    owned[oi].push(p);
  };
  const inkIn = (b: Box) => {
    const c = clampBox(b, W, H);
    const out: number[] = [];
    for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) if (ink.mask[y * W + x]) out.push(y * W + x);
    return out;
  };
  const xy = (p: number): Vec2 => [p % W, (p / W) | 0];

  /* 1. sticker: 상자 안 잉크 전부 */
  objs.forEach((o, i) => {
    if (o.type === "sticker") for (const p of inkIn(pad(toBox(o.bbox), 4))) claim(i, p);
  });

  /* 2. shape: 테두리만 (도형과 색이 같은 잉크만. 도형을 가로지르는 다른 색 획은 남겨 둔다) */
  const ellipses = new Map<string, Ellipse>();
  const polygons = new Map<string, Vec2[]>();
  objs.forEach((o, i) => {
    if (o.type !== "shape") return;
    const b = toBox(o.bbox);
    const shapeCls = colorClass(...parseColor(o.color));
    const cand = inkIn(pad(b, Math.max(8, 0.1 * Math.max(b.w, b.h)))).filter(
      (p) => owner[p] === -1 && sameColor(ink.cls[p], shapeCls),
    );
    if (o.shapeKind === "ellipse") {
      let e: Ellipse = { cx: b.x + b.w / 2, cy: b.y + b.h / 2, rx: b.w / 2, ry: b.h / 2 };
      // 처음에는 넓은 띠, 맞출수록 좁힌다
      for (const band of [0.3, 12, 7]) {
        const tol = band < 1 ? band * Math.min(e.rx, e.ry) : band;
        const ring = cand.filter((p) => ellipseDistance(e, ...xy(p)) <= tol).map(xy);
        const next = fitEllipse(ring, e);
        if (!next) break;
        e = next;
      }
      ellipses.set(o.id, e);
      const band = strokeBand(cand.map((p) => ellipseDistance(e, ...xy(p))), 6);
      for (const p of cand) if (ellipseDistance(e, ...xy(p)) <= band) claim(i, p);
    } else {
      // 다각형 계열: 모델 상자로 만든 다각형의 실제 변 근처 잉크로 범위를 다시 잡고, 다시 만든 변 근처만 가져간다
      const guess = polygonFor(o.shapeKind, b);
      const poly = fitPolygon(guess, cand.map(xy), 0.15 * Math.min(b.w, b.h));
      polygons.set(o.id, poly);
      // 획 중심선에서 (이 도형의 반 굵기 + 여유) 안쪽만. 도형에 붙은 연결선은 뿌리 몇 px만 닿고 나머지는 남는다
      const band = strokeBand(cand.map((p) => polygonDistance(poly, ...xy(p))), 4);
      for (const p of cand) if (polygonDistance(poly, ...xy(p)) <= band) claim(i, p);
    }
  });

  /* 3. 남은 잉크: 연결 요소 → 색이 맞고 가장 많이 겹치는 객체 */
  const loose: { box: Box; n: number }[] = [];
  for (const comp of components(ink, owner)) {
    let best = -1, bestScore = 0;
    objs.forEach((o, i) => {
      if (o.type === "shape" || o.type === "sticker") return;
      const ob = pad(toBox(o.bbox), 4);
      const ov = overlap(comp.box, ob) / Math.max(1, area(comp.box));
      if (ov <= 0) return;
      const colorOk = sameColor(comp.cls, colorClass(...parseColor(o.color)));
      if (!colorOk && comp.pixels.length > 40) return; // 큰 조각은 색이 맞아야 한다
      // 겹침이 우선, 같으면 더 작은(구체적인) 상자
      const score = ov + (colorOk ? 0.5 : 0) + 1e-7 / Math.max(1, area(ob));
      if (score > bestScore) (bestScore = score), (best = i);
    });
    if (best >= 0) for (const p of comp.pixels) claim(best, p);
    else if (comp.pixels.length > 40) loose.push({ box: comp.box, n: comp.pixels.length });
  }
  for (const l of loose)
    warnings.push(`어느 객체에도 속하지 않은 잉크 ${l.n}px: [${l.box.x}, ${l.box.y}, ${l.box.w}, ${l.box.h}]`);

  /* 4. 객체마다 기하 */
  const byId = new Map(objs.map((o, i) => [o.id, i]));
  const scene: SceneObject[] = [];
  objs.forEach((o: DetectedObject, i) => {
    const px = owned[i];
    if (!px.length) warnings.push(`${o.id}(${o.type}): 잉크를 찾지 못해 모델의 상자를 그대로 씀`);
    const tight: Box = px.length ? extent(px, W, 1) : toBox(o.bbox);
    let r = 0, g = 0, bl = 0;
    for (const p of px) (r += raster.rgba[p * 4]), (g += raster.rgba[p * 4 + 1]), (bl += raster.rgba[p * 4 + 2]);
    // 안티앨리어싱으로 옅어진 가장자리 대신 진한 픽셀의 평균을 대표 색으로
    const dark = px.filter((p) => Math.min(raster.rgba[p * 4], raster.rgba[p * 4 + 1], raster.rgba[p * 4 + 2]) < 160);
    const src = dark.length > px.length * 0.2 ? dark : px;
    r = g = bl = 0;
    for (const p of src) (r += raster.rgba[p * 4]), (g += raster.rgba[p * 4 + 1]), (bl += raster.rgba[p * 4 + 2]);
    const color = src.length ? hexOf(r / src.length, g / src.length, bl / src.length) : "#000000";
    const skel = skeletonize(px, W);
    const lines = tracePolylines(skel, W);
    const strokeWidth = round(skel.length ? Math.min(12, Math.max(1, px.length / skel.length)) : 2);
    const inkD = toPathD(lines);
    const base = {
      id: o.id, bbox: tight, color, strokeWidth, confidence: o.confidence, ...(o.note ? { note: o.note } : {}),
    };

    switch (o.type) {
      case "text": {
        const textLines = (o.text ?? "").split("\n");
        // 글자 너비(em): 한글·한자 1, 그 밖 0.55. 줄 높이와 가장 긴 줄의 너비 둘 다에 맞춘다
        const em = (l: string) => [...l].reduce((a, ch) => a + (/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af\u4e00-\u9fff]/.test(ch) ? 1 : 0.55), 0);
        const widest = Math.max(1, ...textLines.map(em));
        const fontSize = Math.max(8, Math.min((tight.h / textLines.length) * 0.8, tight.w / widest));
        scene.push({ ...base, type: "text", text: o.text ?? "", fontSize: round(fontSize), ink: inkD });
        break;
      }
      case "shape": {
        const e = ellipses.get(o.id);
        const geometry = e
          ? { cx: round(e.cx), cy: round(e.cy), rx: round(e.rx), ry: round(e.ry) }
          : { points: (polygons.get(o.id) ?? polygonFor(o.shapeKind, tight)).map(([x, y]) => [round(x), round(y)] as Vec2) };
        const bbox = e ? { x: round(e.cx - e.rx), y: round(e.cy - e.ry), w: round(2 * e.rx), h: round(2 * e.ry) } : tight;
        scene.push({ ...base, bbox, type: "shape", kind: o.shapeKind ?? "other", geometry, children: o.children ?? [], ink: inkD });
        break;
      }
      case "connector": {
        const centerOf = (id: string | null): Vec2 | null => {
          const k = id == null ? undefined : byId.get(id);
          if (k === undefined) return null;
          const e = ellipses.get(id!);
          if (e) return [e.cx, e.cy];
          const bb = toBox(objs[k].bbox);
          return [bb.x + bb.w / 2, bb.y + bb.h / 2];
        };
        const fc = centerOf(o.fromId), tc = centerOf(o.toId);
        // 주축(PCA)을 따라 가장 먼 두 점 = 선의 양 끝
        const pts = px.map(xy);
        const perp: number[] = [];
        let a: Vec2, b: Vec2;
        if (pts.length >= 2) {
          const n = pts.length;
          const mx = pts.reduce((s0, p) => s0 + p[0], 0) / n, my = pts.reduce((s0, p) => s0 + p[1], 0) / n;
          let sxx = 0, syy = 0, sxy = 0;
          for (const [x, y] of pts) (sxx += (x - mx) ** 2), (syy += (y - my) ** 2), (sxy += (x - mx) * (y - my));
          const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
          let ux = Math.cos(ang), uy = Math.sin(ang);
          // 연결선은 두 객체 사이를 잇는다. 남은 조각이 뭉툭하거나(길이 대 폭 < 2, 굵은 펜으로 짧게 그은 선)
          // 주축이 두 객체 중심을 잇는 방향과 45° 넘게 어긋나면 주축을 믿지 않고 중심을 잇는 방향을 쓴다
          if (fc && tc) {
            const tr = sxx + syy, det = sxx * syy - sxy * sxy;
            const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
            const l1 = tr / 2 + disc, l2 = tr / 2 - disc;
            const L = Math.hypot(tc[0] - fc[0], tc[1] - fc[1]) || 1;
            const cx = (tc[0] - fc[0]) / L, cy = (tc[1] - fc[1]) / L;
            if (l1 < 4 * Math.max(l2, 1e-9) || Math.abs(ux * cx + uy * cy) < Math.SQRT1_2) (ux = cx), (uy = cy);
          }
          let tmin = Infinity, tmax = -Infinity;
          for (const [x, y] of pts) {
            const t = (x - mx) * ux + (y - my) * uy;
            tmin = Math.min(tmin, t);
            tmax = Math.max(tmax, t);
            perp.push(-(x - mx) * uy + (y - my) * ux);
          }
          a = [mx + ux * tmin, my + uy * tmin];
          b = [mx + ux * tmax, my + uy * tmax];
        } else {
          // 잉크가 (거의) 없으면 잇는 두 객체의 중심에서 시작해 테두리로 붙인다. 좌표가 Infinity/NaN이 되지 않게
          const mb = toBox(o.bbox);
          a = fc ?? [mb.x, mb.y];
          b = tc ?? [mb.x + mb.w, mb.y + mb.h];
          warnings.push(`${o.id}(connector): 선 잉크가 거의 없어 잇는 두 객체의 테두리 사이로 그림`);
        }
        // a가 from 쪽이 되도록
        if (fc && Math.hypot(b[0] - fc[0], b[1] - fc[1]) < Math.hypot(a[0] - fc[0], a[1] - fc[1])) [a, b] = [b, a];
        const snap = (id: string | null, p: Vec2, other: Vec2): Vec2 => {
          if (!id) return p;
          const e = ellipses.get(id);
          if (e) return ellipseAnchor(e, other);
          const poly = polygons.get(id);
          if (!poly) return p;
          // 선 끝이 도형 안(중심)에 있으면 상대 쪽으로 쏜 반직선이 변과 만나는 점, 아니면 가장 가까운 변 위의 점
          return polygonContains(poly, p) ? polygonRayHit(poly, p, other) ?? polygonNearest(poly, p) : polygonNearest(poly, p);
        };
        const pa = snap(o.fromId, a, tc ?? b), pb = snap(o.toId, b, fc ?? a);
        perp.sort((p, q) => p - q);
        const q = (k: number) => perp[Math.min(perp.length - 1, Math.floor(k * perp.length))] ?? 0;
        const style = o.lineStyle ?? "single";
        const gap = style === "double" ? round(Math.max(0, q(0.95) - q(0.05) - strokeWidth)) : 0;
        scene.push({
          ...base, type: "connector",
          from: { id: o.fromId, point: [round(pa[0]), round(pa[1])] },
          to: { id: o.toId, point: [round(pb[0]), round(pb[1])] },
          style, gap,
          arrowheads: { start: o.arrowhead === "start" || o.arrowhead === "both", end: o.arrowhead === "end" || o.arrowhead === "both" },
          label: null, ink: inkD,
        });
        break;
      }
      case "path":
        scene.push({
          ...base, type: "path", role: o.pathRole ?? "other", d: inkD || `M${tight.x} ${tight.y}`,
          arrowhead: o.arrowhead, fromId: o.fromId, toId: o.pointsTo ?? o.toId,
        });
        break;
      case "sticker": {
        const crop = clampBox(pad(tight, 6), W, H);
        scene.push({
          ...base, bbox: crop, type: "sticker",
          image: "data:image/png;base64," + encodePng(raster, crop).toString("base64"),
          caption: o.caption ?? "", reason: "model",
        });
        break;
      }
    }
  });

  /* 관계: 모델이 준 것 + 객체 필드에서 유도한 것 (중복 제거) */
  const relations: SceneRelation[] = [];
  const key = new Set<string>();
  const add = (r: SceneRelation) => {
    const k = `${r.kind}|${r.from}|${r.to}`;
    if (key.has(k) || !byId.has(r.from) || !byId.has(r.to)) return;
    key.add(k);
    relations.push(r);
  };
  for (const r of det.relations) add({ kind: r.kind, from: r.from, to: r.to, ...(r.note ? { note: r.note } : {}) });
  for (const o of scene) {
    if (o.type === "shape") for (const c of o.children) add({ kind: "contains", from: o.id, to: c });
    if (o.type === "connector") {
      if (o.from.id) add({ kind: "connects", from: o.id, to: o.from.id });
      if (o.to.id) add({ kind: "connects", from: o.id, to: o.to.id });
    }
    if (o.type === "path" && o.toId) add({ kind: "points_to", from: o.id, to: o.toId });
  }
  // 연결선에 붙은 설명 글은 connector.label에도 적어 둔다 (편집기에서 선과 함께 움직이게)
  for (const r of relations)
    if (r.kind === "labels") {
      const c = scene.find((o) => o.id === r.to);
      const t = scene.find((o) => o.id === r.from);
      if (c?.type === "connector" && t?.type === "text") c.label = t.id;
    }

  /* 5. 누끼: 도형·그림은 원본을 잘라 배경을 지운 그림으로 (화살표·연결선은 객체로). 객체마다 일치도도 적는다 */
  const policy = opts.cutout ?? "all";
  const threshold = opts.fidelityThreshold ?? DEFAULT_FIDELITY_THRESHOLD;
  const fb = stickerFallback(raster, ink, scene, relations, { policy, threshold });
  const objects = fb.objects, finalRelations = fb.relations;
  if (policy === "fidelity") {
    const by = new Map<string, string[]>();
    for (const [from, to] of Object.entries(fb.replaced)) by.set(to, [...(by.get(to) ?? []), from]);
    for (const [to, from] of by) warnings.push(`일치도 ${Math.round(threshold * 100)}% 미만: ${from.join(", ")} → 그림 ${to}`);
  }

  return {
    doc: {
      version: SCENE_VERSION,
      source: { name: opts.name, width: W, height: H },
      caption: det.caption,
      objects,
      relations: finalRelations,
      generator: { model: opts.model, pipeline: "smartnote-scene/1 (vision detect → pixel refine)", createdAt: new Date().toISOString() },
    },
    warnings,
  };
}
