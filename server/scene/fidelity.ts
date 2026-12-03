/**
 * 일치도(fidelity): 정리한 객체를 다시 그렸을 때 원본 잉크와 얼마나 맞나.
 *
 *   정밀도 = 객체를 1px로 다시 그린 선 위의 점 가운데, 허용 거리(TOL) 안에 원본 잉크가 있는 비율
 *   재현율 = 객체 영역 안의 원본 잉크 가운데, 그 영역에 걸친 객체들을 다시 그린 것이 덮는 비율
 *            (글·스티커는 상자 전체가 덮는 것으로 본다. 글자는 손글씨 모양이 아니라 읽은 글자로 보관하므로)
 *   일치도 = 둘 가운데 낮은 값. 선은 맞는데 안의 그림을 못 담았거나(재현율↓), 영역은 덮었는데 선이 엉뚱한 곳(정밀도↓) 모두 낮게 나온다
 *
 * 일치도가 기준보다 낮은 도형·자유 획(화살표 제외)은 도형이나 선으로는 원본을 담지 못한 것이다.
 * 그 영역을 원본에서 잘라 배경을 지운 그림(누끼) 스티커로 바꾸고, 영역 안에 통째로 든 객체는 스티커에 담는다.
 * 연결선과 화살표는 무엇과 무엇을 잇는지가 본체이므로 자르지 않고 일치도만 적는다.
 */
import { PNG } from "pngjs";
import type { Box, SceneObject, SceneRelation, SceneSticker, Vec2 } from "../../shared/scene.js";
import type { Ink, Raster } from "./raster.js";

export const DEFAULT_FIDELITY_THRESHOLD = 0.55;
const TOL = 4;

type Seg = [Vec2, Vec2];

/** 객체를 이루는 선분들 (다시 그린 모양). 글·스티커는 null */
export function segmentsOf(o: SceneObject): Seg[] | null {
  const segs: Seg[] = [];
  const poly = (pts: Vec2[], closed: boolean) => {
    for (let k = 0; k + 1 < pts.length; k++) segs.push([pts[k], pts[k + 1]]);
    if (closed && pts.length > 2) segs.push([pts[pts.length - 1], pts[0]]);
  };
  switch (o.type) {
    case "shape": {
      const g = o.geometry;
      if ("cx" in g) {
        const n = Math.max(24, Math.ceil((g.rx + g.ry) * 0.8));
        poly(Array.from({ length: n }, (_, i): Vec2 => [g.cx + g.rx * Math.cos((2 * Math.PI * i) / n), g.cy + g.ry * Math.sin((2 * Math.PI * i) / n)]), true);
      } else poly(g.points, true);
      return segs;
    }
    case "connector": {
      const [a, b] = [o.from.point, o.to.point];
      const offs = o.style === "double" ? [(o.gap + o.strokeWidth) / 2, -(o.gap + o.strokeWidth) / 2] : [0];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      for (const k of offs) {
        const nx = (-(b[1] - a[1]) / L) * k, ny = ((b[0] - a[0]) / L) * k;
        segs.push([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny]]);
      }
      return segs;
    }
    case "path":
      for (const line of pathPolylines(o.d)) poly(line, false);
      return segs;
    default:
      return null;
  }
}

/** M/L/Q/C 절대 좌표 path → 꺾은선들 (곡선은 잘게 나눈다) */
export function pathPolylines(d: string): Vec2[][] {
  const out: Vec2[][] = [];
  let cur: Vec2[] = [];
  let p: Vec2 = [0, 0];
  for (const m of d.matchAll(/([MLQC])([^MLQCZz]*)/g)) {
    const nums = (m[2].match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
    const cmd = m[1];
    if (cmd === "M") {
      if (cur.length > 1) out.push(cur);
      p = [nums[0], nums[1]];
      cur = [p];
      for (let i = 2; i + 1 < nums.length; i += 2) cur.push((p = [nums[i], nums[i + 1]]));
    } else if (cmd === "L") {
      for (let i = 0; i + 1 < nums.length; i += 2) cur.push((p = [nums[i], nums[i + 1]]));
    } else if (cmd === "Q") {
      for (let i = 0; i + 3 < nums.length; i += 4) {
        const c: Vec2 = [nums[i], nums[i + 1]], e: Vec2 = [nums[i + 2], nums[i + 3]];
        for (let t = 0.25; t <= 1.001; t += 0.25)
          cur.push([(1 - t) ** 2 * p[0] + 2 * (1 - t) * t * c[0] + t * t * e[0], (1 - t) ** 2 * p[1] + 2 * (1 - t) * t * c[1] + t * t * e[1]]);
        p = e;
      }
    } else if (cmd === "C") {
      for (let i = 0; i + 5 < nums.length; i += 6) {
        const c1: Vec2 = [nums[i], nums[i + 1]], c2: Vec2 = [nums[i + 2], nums[i + 3]], e: Vec2 = [nums[i + 4], nums[i + 5]];
        for (let t = 0.2; t <= 1.001; t += 0.2) {
          const u = 1 - t;
          cur.push([u ** 3 * p[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * e[0], u ** 3 * p[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * e[1]]);
        }
        p = e;
      }
    }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

/** 영역 안 마스크: 선분을 반지름 r로 굵게 칠한다. 글·스티커는 상자를 채운다 */
function paint(mask: Uint8Array, region: Box, o: SceneObject, r: number) {
  const { x: rx, y: ry, w: rw, h: rh } = region;
  const set = (x: number, y: number) => {
    const xx = Math.round(x) - rx, yy = Math.round(y) - ry;
    if (xx >= 0 && yy >= 0 && xx < rw && yy < rh) mask[yy * rw + xx] = 1;
  };
  const segs = segmentsOf(o);
  if (!segs) {
    const b = o.bbox;
    for (let y = Math.floor(b.y); y < b.y + b.h; y++) for (let x = Math.floor(b.x); x < b.x + b.w; x++) set(x, y);
    return;
  }
  for (const [a, b] of segs) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(L));
    for (let s = 0; s <= steps; s++) {
      const cx = a[0] + ((b[0] - a[0]) * s) / steps, cy = a[1] + ((b[1] - a[1]) * s) / steps;
      if (r <= 0) set(cx, cy);
      else for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) set(cx + dx, cy + dy);
    }
  }
}

const intersects = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const within = (a: Box, b: Box, k = 2) => a.x >= b.x - k && a.y >= b.y - k && a.x + a.w <= b.x + b.w + k && a.y + a.h <= b.y + b.h + k;

/** 객체 하나의 일치도 (0~1). 잴 잉크·선이 너무 적으면 null */
export function fidelity(ink: Ink, o: SceneObject, all: SceneObject[]): number | null {
  const W = ink.width, H = ink.height;
  const x = Math.max(0, Math.floor(o.bbox.x - TOL)), y = Math.max(0, Math.floor(o.bbox.y - TOL));
  const region: Box = { x, y, w: Math.min(W, Math.ceil(o.bbox.x + o.bbox.w + TOL)) - x, h: Math.min(H, Math.ceil(o.bbox.y + o.bbox.h + TOL)) - y };
  if (region.w < 2 || region.h < 2) return null;
  const own = new Uint8Array(region.w * region.h);
  paint(own, region, o, 0);
  let samples = 0, hit = 0;
  for (let i = 0; i < own.length; i++) {
    if (!own[i]) continue;
    samples++;
    const X = region.x + (i % region.w), Y = region.y + ((i / region.w) | 0);
    search: for (let dy = -TOL; dy <= TOL; dy++)
      for (let dx = -TOL; dx <= TOL; dx++) {
        const xx = X + dx, yy = Y + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H && ink.mask[yy * W + xx]) { hit++; break search; }
      }
  }
  const cover = new Uint8Array(region.w * region.h);
  for (const p of all) if (intersects(p.bbox, region)) paint(cover, region, p, Math.ceil(p.strokeWidth / 2) + TOL);
  let inkN = 0, cov = 0;
  for (let yy = 0; yy < region.h; yy++)
    for (let xx = 0; xx < region.w; xx++) {
      if (!ink.mask[(yy + region.y) * W + xx + region.x]) continue;
      inkN++;
      if (cover[yy * region.w + xx]) cov++;
    }
  if (inkN < 30 && samples < 10) return null;
  const P = samples ? hit / samples : 0, R = inkN ? cov / inkN : 1;
  return Math.min(P, R);
}

/** 영역을 잘라 배경(종이)을 투명하게 지운 PNG (누끼) */
export function cutoutPng(r: Raster, b: Box): Buffer {
  const png = new PNG({ width: b.w, height: b.h });
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++) {
      const s = ((b.y + y) * r.width + (b.x + x)) * 4, d = (y * b.w + x) * 4;
      const dark = 255 - Math.min(r.rgba[s], r.rgba[s + 1], r.rgba[s + 2]);
      png.data[d] = r.rgba[s];
      png.data[d + 1] = r.rgba[s + 1];
      png.data[d + 2] = r.rgba[s + 2];
      png.data[d + 3] = Math.max(0, Math.min(255, (dark - 30) * 6));
    }
  return PNG.sync.write(png);
}

export interface FallbackResult {
  objects: SceneObject[];
  relations: SceneRelation[];
  /** 스티커로 바꾼 객체: 원래 id → 스티커 id */
  replaced: Record<string, string>;
}

/**
 * 객체마다 일치도를 재서 `fidelity`에 적고, 기준 미만인 도형·자유 획을 누끼 스티커로 바꾼다.
 * 작은 객체부터 잰다. 큰 영역이 작은 것을 통째로 담으면 작은 것은 따로 자르지 않는다.
 */
export function stickerFallback(raster: Raster, ink: Ink, objects: SceneObject[], relations: SceneRelation[], threshold = DEFAULT_FIDELITY_THRESHOLD): FallbackResult {
  let objs = objects.slice();
  const areaOf = (o: SceneObject) => o.bbox.w * o.bbox.h;
  const low: SceneObject[] = [];
  for (const o of objs.filter((p) => p.type !== "text" && p.type !== "sticker").sort((a, b) => areaOf(a) - areaOf(b))) {
    const f = fidelity(ink, o, objs);
    if (f == null) continue;
    o.fidelity = Math.round(f * 100) / 100;
    const croppable = o.type === "shape" || (o.type === "path" && o.role !== "arrow");
    if (croppable && f < threshold) low.push(o);
  }
  const pad = (b: Box, k: number): Box => ({ x: b.x - k, y: b.y - k, w: b.w + 2 * k, h: b.h + 2 * k });
  const roots = low.filter((o) => !low.some((p) => p !== o && areaOf(p) > areaOf(o) && within(o.bbox, pad(p.bbox, 6))));
  const replaced: Record<string, string> = {};
  let rels = relations.slice();
  let k = 1;
  const newId = () => {
    while (objs.some((o) => o.id === `k${k}`)) k++;
    return `k${k++}`;
  };
  for (const o of roots) {
    if (!objs.includes(o)) continue;
    const want = pad(o.bbox, 6);
    const x = Math.max(0, Math.floor(want.x)), y = Math.max(0, Math.floor(want.y));
    const box: Box = { x, y, w: Math.min(raster.width, Math.ceil(want.x + want.w)) - x, h: Math.min(raster.height, Math.ceil(want.y + want.h)) - y };
    const absorbed = objs.filter((p) => p !== o && within(p.bbox, box));
    const gone = new Set([o.id, ...absorbed.map((p) => p.id)]);
    const texts = [o, ...absorbed].flatMap((p) => (p.type === "text" ? [p.text.replace(/\n/g, " ")] : []));
    const sticker: SceneSticker = {
      id: newId(), type: "sticker", bbox: box, color: o.color, strokeWidth: o.strokeWidth, confidence: o.confidence,
      ...(o.note ? { note: o.note } : {}),
      fidelity: o.fidelity,
      image: "data:image/png;base64," + cutoutPng(raster, box).toString("base64"),
      caption: [o.note, ...absorbed.map((p) => p.note), ...texts].filter(Boolean).join(" · ").slice(0, 300),
      reason: "low_fidelity",
      absorbed: [o, ...absorbed].map((p) => ({ id: p.id, type: p.type, ...(p.type === "text" ? { text: p.text } : {}), ...(p.note ? { note: p.note } : {}) })),
    };
    for (const id of gone) replaced[id] = sticker.id;
    objs = objs.filter((p) => !gone.has(p.id));
    for (const p of objs) {
      if (p.type === "shape") p.children = p.children.filter((c) => !gone.has(c));
      if (p.type === "connector") for (const e of [p.from, p.to]) if (e.id && gone.has(e.id)) e.id = sticker.id;
      if (p.type === "path") {
        if (p.fromId && gone.has(p.fromId)) p.fromId = sticker.id;
        if (p.toId && gone.has(p.toId)) p.toId = sticker.id;
      }
      if (p.type === "connector" && p.label && gone.has(p.label)) p.label = null;
    }
    objs.push(sticker);
    const seen = new Set<string>();
    rels = rels.flatMap((r) => {
      const from = gone.has(r.from) ? sticker.id : r.from, to = gone.has(r.to) ? sticker.id : r.to;
      const key = `${r.kind}|${from}|${to}`;
      if (from === to || seen.has(key)) return [];
      seen.add(key);
      return [{ ...r, from, to }];
    });
  }
  return { objects: objs, relations: rels, replaced };
}
