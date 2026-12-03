/**
 * 일치도(fidelity): 정리한 객체를 다시 그렸을 때 원본 잉크와 얼마나 맞나.
 *
 *   정밀도 = 객체를 1px로 다시 그린 선 위의 점 가운데, 허용 거리(TOL) 안에 원본 잉크가 있는 비율
 *   재현율 = 객체 영역 안의 원본 잉크 가운데, 그 영역에 걸친 객체들을 다시 그린 것이 덮는 비율
 *            (글·스티커는 상자 전체가 덮는 것으로 본다. 글자는 손글씨 모양이 아니라 읽은 글자로 보관하므로)
 *   일치도 = 둘 가운데 낮은 값. 선은 맞는데 안의 그림을 못 담았거나(재현율↓), 영역은 덮었는데 선이 엉뚱한 곳(정밀도↓) 모두 낮게 나온다
 *
 * 기본(policy "all")은 도형과 그림(안에 글이 있어도)을 모두 원본에서 잘라 배경을 지운 그림(누끼) 스티커로 넣고,
 * 화살표·연결선만 객체로 남긴다. 스티커는 원래 객체를 vector에 보관하고, 매직펜(shared/sceneEdit.ts)이 도형으로 되살린다.
 * 일치도는 되살렸을 때 원본과 얼마나 맞을지 보여 주는 값이다. policy "fidelity"면 기준 미만만 자른다.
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
  /** 그림으로 바꾼 객체: 원래 id → 스티커 id */
  replaced: Record<string, string>;
}

/** 어떤 도형·그림을 누끼로 바꿀지
 *   all:      도형과 자유 획(화살표 제외)을 모두. 화살표·연결선만 객체로 남는다 (기본, 매직펜으로 도형을 되살린다)
 *   fidelity: 일치도가 기준보다 낮은 것만
 *   none:     바꾸지 않고 일치도만 적는다 */
export type CutoutPolicy = "all" | "fidelity" | "none";

const isLink = (o: SceneObject) => o.type === "connector" || (o.type === "path" && o.role === "arrow");
const cuttable = (o: SceneObject) => o.type === "shape" || (o.type === "path" && o.role !== "arrow");
const pad = (b: Box, k: number): Box => ({ x: b.x - k, y: b.y - k, w: b.w + 2 * k, h: b.h + 2 * k });
const areaOf = (o: SceneObject) => o.bbox.w * o.bbox.h;
const centerIn = (a: Box, b: Box) => a.x + a.w / 2 >= b.x && a.x + a.w / 2 <= b.x + b.w && a.y + a.h / 2 >= b.y && a.y + a.h / 2 <= b.y + b.h;

/** 사라진 객체를 가리키던 것(자식, 연결선 끝, 화살표, 관계)을 to로 옮긴다 */
export function retarget(objects: SceneObject[], relations: SceneRelation[], gone: Set<string>, to: string): SceneRelation[] {
  for (const p of objects) {
    if (p.type === "shape") p.children = p.children.filter((c) => !gone.has(c));
    if (p.type === "connector") {
      for (const e of [p.from, p.to]) if (e.id && gone.has(e.id)) e.id = to;
      if (p.label && gone.has(p.label)) p.label = null;
    }
    if (p.type === "path") {
      if (p.fromId && gone.has(p.fromId)) p.fromId = to;
      if (p.toId && gone.has(p.toId)) p.toId = to;
    }
  }
  const seen = new Set<string>();
  return relations.flatMap((r) => {
    const from = gone.has(r.from) ? to : r.from, t = gone.has(r.to) ? to : r.to;
    const key = `${r.kind}|${from}|${t}`;
    if (from === t || seen.has(key)) return [];
    seen.add(key);
    return [{ ...r, from, to: t }];
  });
}

/** 가장 바깥 것만 (안에 든 것은 바깥 것의 누끼에 함께 담긴다) */
export function outermost(list: SceneObject[]): SceneObject[] {
  return list.filter((o) => !list.some((p) => p !== o && areaOf(p) > areaOf(o) && within(o.bbox, pad(p.bbox, 6))));
}

/**
 * 객체마다 일치도를 `fidelity`에 적고, 정책에 따라 도형·그림을 누끼 스티커로 바꾼다.
 * 스티커는 담긴 원래 객체를 `vector`에 보관하므로 매직펜(shared/sceneEdit.ts)이 도형으로 되살릴 수 있다.
 */
export function stickerFallback(
  raster: Raster, ink: Ink, objects: SceneObject[], relations: SceneRelation[],
  opts: { policy?: CutoutPolicy; threshold?: number } = {},
): FallbackResult {
  const policy = opts.policy ?? "all", threshold = opts.threshold ?? DEFAULT_FIDELITY_THRESHOLD;
  let objs = objects.slice();
  for (const o of objs.filter((p) => p.type !== "text" && p.type !== "sticker").sort((a, b) => areaOf(a) - areaOf(b))) {
    const f = fidelity(ink, o, objs);
    if (f != null) o.fidelity = Math.round(f * 100) / 100;
  }
  const picked = policy === "none" ? [] : objs.filter((o) => cuttable(o) && (policy === "all" || (o.fidelity != null && o.fidelity < threshold)));
  const replaced: Record<string, string> = {};
  let rels = relations.slice();
  let k = 1;
  const newId = () => {
    while (objs.some((o) => o.id === `k${k}`)) k++;
    return `k${k++}`;
  };
  for (const o of outermost(picked)) {
    if (!objs.includes(o)) continue;
    const want = pad(o.bbox, 6);
    const x = Math.max(0, Math.floor(want.x)), y = Math.max(0, Math.floor(want.y));
    const box: Box = { x, y, w: Math.min(raster.width, Math.ceil(want.x + want.w)) - x, h: Math.min(raster.height, Math.ceil(want.y + want.h)) - y };
    // 화살표·연결선은 남긴다. 글은 가운데가 영역 안이면 담는다 (누끼 위에 같은 글이 겹쳐 보이지 않게)
    const absorbed = objs.filter((p) => p !== o && !isLink(p) && (within(p.bbox, box) || (p.type === "text" && centerIn(p.bbox, box))));
    const gone = new Set([o.id, ...absorbed.map((p) => p.id)]);
    const vector = [o, ...absorbed].flatMap((p) => (p.type === "sticker" && p.vector ? p.vector : [p])).map((p) => structuredClone(p));
    const texts = vector.flatMap((p) => (p.type === "text" ? [p.text.replace(/\n/g, " ")] : []));
    const sticker: SceneSticker = {
      id: newId(), type: "sticker", bbox: box, color: o.color, strokeWidth: o.strokeWidth, confidence: o.confidence,
      ...(o.note ? { note: o.note } : {}),
      ...(o.fidelity != null ? { fidelity: o.fidelity } : {}),
      image: "data:image/png;base64," + cutoutPng(raster, box).toString("base64"),
      caption: [...vector.map((p) => p.note), ...texts].filter(Boolean).join(" · ").slice(0, 300),
      reason: policy === "all" ? "cutout" : "low_fidelity",
      absorbed: vector.map((p) => ({ id: p.id, type: p.type, ...(p.type === "text" ? { text: p.text } : {}), ...(p.note ? { note: p.note } : {}) })),
      vector,
    };
    for (const id of gone) replaced[id] = sticker.id;
    objs = objs.filter((p) => !gone.has(p.id));
    rels = retarget(objs, rels, gone, sticker.id);
    objs.push(sticker);
  }
  return { objects: objs, relations: rels, replaced };
}

/** 매직펜이 남긴 안쪽 스티커(image가 빈 것)에 원본 누끼를 채운다 */
export function fillCutouts(raster: Raster, stickers: SceneSticker[]): void {
  for (const s of stickers) {
    const x = Math.max(0, Math.floor(s.bbox.x)), y = Math.max(0, Math.floor(s.bbox.y));
    const box: Box = { x, y, w: Math.min(raster.width, Math.ceil(s.bbox.x + s.bbox.w)) - x, h: Math.min(raster.height, Math.ceil(s.bbox.y + s.bbox.h)) - y };
    s.bbox = box;
    s.image = "data:image/png;base64," + cutoutPng(raster, box).toString("base64");
  }
}
