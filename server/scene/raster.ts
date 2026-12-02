/**
 * 결정적 이미지 처리: 잉크 추출, 연결 요소, 세선화(skeleton), 획 추적, 타원 맞추기.
 * 모델이 "무엇"을 말하면, 여기서 원본 픽셀로 "어디·어떤 모양"을 정밀하게 잰다.
 */
import { PNG } from "pngjs";
import type { Box, Vec2 } from "../../shared/scene.js";

export interface Raster {
  width: number;
  height: number;
  /** RGBA, 흰 배경 위에 합성한 값 */
  rgba: Uint8Array;
}

export function decodePng(buf: Buffer): Raster {
  const png = PNG.sync.read(buf);
  const { width, height, data } = png;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round(data[i * 4 + c] * a + 255 * (1 - a));
    rgba[i * 4 + 3] = 255;
  }
  return { width, height, rgba };
}

export function encodePng(r: Raster, box?: Box): Buffer {
  const b = box ?? { x: 0, y: 0, w: r.width, h: r.height };
  const png = new PNG({ width: b.w, height: b.h });
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++) {
      const s = ((b.y + y) * r.width + (b.x + x)) * 4;
      const d = (y * b.w + x) * 4;
      for (let c = 0; c < 4; c++) png.data[d + c] = r.rgba[s + c];
    }
  return PNG.sync.write(png);
}

/** 모델이 위치를 잡기 쉽게 100px 격자를 옅게 그린 사본 */
export function withGrid(r: Raster, step = 100): Raster {
  const out = new Uint8Array(r.rgba);
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++) {
      if (x % step !== 0 && y % step !== 0) continue;
      const i = (y * r.width + x) * 4;
      // 잉크가 없는 곳에만 옅은 회색
      if (out[i] > 230 && out[i + 1] > 230 && out[i + 2] > 230) out[i] = out[i + 1] = out[i + 2] = 215;
    }
  return { ...r, rgba: out };
}

/* ---------------- 색 ---------------- */

export function hexOf(r: number, g: number, b: number): string {
  return "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

const NAMED: Record<string, string> = {
  black: "#000000", gray: "#808080", grey: "#808080", red: "#e02020", pink: "#ff3b7f", magenta: "#d6006e",
  orange: "#ff8c00", yellow: "#f2c200", green: "#20a040", blue: "#2060e0", purple: "#8030c0", brown: "#8b5a2b",
};

export function parseColor(c: string): [number, number, number] {
  const hex = (NAMED[c.trim().toLowerCase()] ?? c).replace("#", "");
  if (/^[0-9a-f]{6}$/i.test(hex)) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  return [0, 0, 0];
}

/**
 * 잉크 색을 거친 묶음으로: 0 = 무채색(검정·회색), 1~12 = 색상환 30°씩.
 * 같은 묶음끼리만 한 객체로 모은다 (검은 원 위를 지나는 빨간 화살표를 떼어 내기 위해).
 */
export function colorClass(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  if (sat < 0.35 || max - min < 50) return 0;
  let h: number;
  if (max === r) h = ((g - b) / (max - min) + 6) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  return 1 + (Math.floor(((h * 60 + 15) % 360) / 30) % 12);
}

export function sameColor(a: number, b: number): boolean {
  if (a === 0 || b === 0) return a === b;
  const d = Math.abs(a - b);
  return Math.min(d, 12 - d) <= 1; // 이웃한 색상 칸은 같은 색으로 본다
}

/* ---------------- 잉크 마스크 ---------------- */

export interface Ink {
  width: number;
  height: number;
  /** 0 = 배경, 1 = 잉크 */
  mask: Uint8Array;
  /** 잉크 픽셀의 색 묶음 */
  cls: Uint8Array;
}

export function extractInk(r: Raster, threshold = 60): Ink {
  const n = r.width * r.height;
  const mask = new Uint8Array(n);
  const cls = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const R = r.rgba[i * 4], G = r.rgba[i * 4 + 1], B = r.rgba[i * 4 + 2];
    // 흰 종이에서 얼마나 멀어졌나 (가장 어두운 채널 기준)
    if (255 - Math.min(R, G, B) < threshold) continue;
    mask[i] = 1;
    cls[i] = colorClass(R, G, B);
  }
  // 획 가장자리의 안티앨리어싱 픽셀은 색이 흐려 무채색으로 잡힌다 → 이웃 다수결로 바로잡는다
  const fixed = new Uint8Array(cls);
  for (let y = 1; y < r.height - 1; y++)
    for (let x = 1; x < r.width - 1; x++) {
      const i = y * r.width + x;
      if (!mask[i] || cls[i] !== 0) continue;
      const votes = new Map<number, number>();
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const yy = y + dy, xx = x + dx;
          if (yy < 0 || xx < 0 || yy >= r.height || xx >= r.width) continue;
          const j = yy * r.width + xx;
          if (mask[j]) votes.set(cls[j], (votes.get(cls[j]) ?? 0) + 1);
        }
      let best = 0, bestN = votes.get(0) ?? 0;
      for (const [k, v] of votes) if (k !== 0 && v > bestN) (best = k), (bestN = v);
      fixed[i] = best;
    }
  return { width: r.width, height: r.height, mask, cls: fixed };
}

/* ---------------- 연결 요소 ---------------- */

export interface Component {
  pixels: number[];
  box: Box;
  cls: number;
}

/** 아직 주인이 없는(owner = -1) 잉크 픽셀의 8-연결 요소. 색 묶음이 같은 것끼리만 잇는다 */
export function components(ink: Ink, owner: Int32Array): Component[] {
  const { width: W, height: H, mask, cls } = ink;
  const seen = new Uint8Array(W * H);
  const out: Component[] = [];
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || seen[s] || owner[s] !== -1) continue;
    const pixels: number[] = [];
    const stack = [s];
    seen[s] = 1;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (stack.length) {
      const p = stack.pop()!;
      pixels.push(p);
      const x = p % W, y = (p / W) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const q = yy * W + xx;
          if (!mask[q] || seen[q] || owner[q] !== -1 || !sameColor(cls[q], cls[s])) continue;
          seen[q] = 1;
          stack.push(q);
        }
    }
    out.push({ pixels, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, cls: cls[s] });
  }
  return out;
}

/* ---------------- 세선화 → 획 추적 ---------------- */

/** Zhang–Suen 세선화. 픽셀 목록을 받아 1px 중심선 픽셀 목록을 돌려준다 */
export function skeletonize(pixels: number[], W: number): number[] {
  if (!pixels.length) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pixels) {
    const x = p % W, y = (p / W) | 0;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const w = x1 - x0 + 3, h = y1 - y0 + 3; // 테두리 1px 여유
  const g = new Uint8Array(w * h);
  for (const p of pixels) g[((p / W | 0) - y0 + 1) * w + (p % W - x0 + 1)] = 1;
  const nb = (i: number) => [g[i - w], g[i - w + 1], g[i + 1], g[i + w + 1], g[i + w], g[i + w - 1], g[i - 1], g[i - w - 1]];
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of [0, 1]) {
      const del: number[] = [];
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!g[i]) continue;
          const n = nb(i);
          const B = n.reduce((a, b) => a + b, 0);
          if (B < 2 || B > 6) continue;
          let A = 0;
          for (let k = 0; k < 8; k++) if (!n[k] && n[(k + 1) % 8]) A++;
          if (A !== 1) continue;
          const [P2, , P4, , P6, , P8] = n;
          if (step === 0 ? P2 * P4 * P6 === 0 && P4 * P6 * P8 === 0 : P2 * P4 * P8 === 0 && P2 * P6 * P8 === 0) del.push(i);
        }
      for (const i of del) g[i] = 0;
      if (del.length) changed = true;
    }
  }
  const out: number[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) if (g[y * w + x]) out.push((y - 1 + y0) * W + (x - 1 + x0));
  return out;
}

/** 중심선 픽셀을 이어 폴리라인들로 만든다 (끝점에서 출발, 남은 고리도 추적) */
export function tracePolylines(skel: number[], W: number, minLen = 4): Vec2[][] {
  const set = new Set(skel);
  const neighbors = (p: number) => {
    const x = p % W, y = (p / W) | 0;
    const out: number[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const q = (y + dy) * W + (x + dx);
        if (set.has(q)) out.push(q);
      }
    return out;
  };
  const visited = new Set<number>();
  const lines: Vec2[][] = [];
  const walk = (start: number) => {
    const line: Vec2[] = [];
    let cur: number | undefined = start;
    let prev = -1;
    while (cur !== undefined) {
      visited.add(cur);
      line.push([cur % W, (cur / W) | 0]);
      const next: number[] = neighbors(cur).filter((q) => !visited.has(q));
      if (!next.length) break;
      // 곧게 이어지는 쪽을 우선 (4-이웃 먼저)
      const px: number = cur % W, py: number = (cur / W) | 0;
      next.sort((a, b) => {
        const da = Math.abs((a % W) - px) + Math.abs(((a / W) | 0) - py);
        const db = Math.abs((b % W) - px) + Math.abs(((b / W) | 0) - py);
        return da - db;
      });
      prev = cur;
      cur = next[0];
    }
    void prev;
    if (line.length >= minLen) lines.push(line);
  };
  const ends = skel.filter((p) => neighbors(p).length === 1);
  for (const e of ends) if (!visited.has(e)) walk(e);
  for (const p of skel) if (!visited.has(p)) walk(p); // 고리·분기 뒤 남은 조각
  return lines;
}

/** Ramer–Douglas–Peucker 단순화 */
export function simplify(pts: Vec2[], eps = 1.2): Vec2[] {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const L = Math.hypot(bx - ax, by - ay) || 1;
  let best = 0, bi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
    if (d > best) (best = d), (bi = i);
  }
  if (best <= eps) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, bi + 1), eps).slice(0, -1), ...simplify(pts.slice(bi), eps)];
}

const f = (n: number) => String(Math.round(n * 10) / 10);

/**
 * 폴리라인들을 SVG path로. 완만하게 꺾이는 곳은 중점을 지나는 2차 곡선으로 부드럽게 잇고,
 * 크게 꺾이는 곳(모서리)은 꼭짓점을 그대로 지나는 직선으로 둔다. 곡선의 제어점으로만 쓰면 모서리가 깎인다.
 */
export function toPathD(lines: Vec2[][], cornerDeg = 35): string {
  const turn = (a: Vec2, b: Vec2, c: Vec2) => {
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]), a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let d = Math.abs(a2 - a1) * (180 / Math.PI);
    if (d > 180) d = 360 - d;
    return d;
  };
  return lines
    .map((raw) => {
      const p = simplify(raw);
      if (p.length === 1) return `M${f(p[0][0])} ${f(p[0][1])}h0`;
      let d = `M${f(p[0][0])} ${f(p[0][1])}`;
      for (let i = 1; i < p.length - 1; i++) {
        if (turn(p[i - 1], p[i], p[i + 1]) >= cornerDeg) {
          d += `L${f(p[i][0])} ${f(p[i][1])}`;
        } else {
          const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
          d += `Q${f(p[i][0])} ${f(p[i][1])} ${f(mx)} ${f(my)}`;
        }
      }
      const last = p[p.length - 1];
      return d + `L${f(last[0])} ${f(last[1])}`;
    })
    .join("");
}

/* ---------------- 타원 맞추기 ---------------- */

/** 4×4 이하 연립방정식 (가우스 소거) */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

export interface Ellipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/** 축에 나란한 타원 최소제곱 맞춤: A x² + C y² + D x + E y = 1 (중심 근처로 옮겨 조건수를 낮춤) */
export function fitEllipse(pts: Vec2[], guess: Ellipse): Ellipse | null {
  if (pts.length < 8) return null;
  const ox = guess.cx, oy = guess.cy, s = Math.max(guess.rx, guess.ry, 1);
  const ATA = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const ATb = [0, 0, 0, 0];
  for (const [px, py] of pts) {
    const x = (px - ox) / s, y = (py - oy) / s;
    const row = [x * x, y * y, x, y];
    for (let i = 0; i < 4; i++) {
      ATb[i] += row[i];
      for (let j = 0; j < 4; j++) ATA[i][j] += row[i] * row[j];
    }
  }
  const sol = solve(ATA, ATb);
  if (!sol) return null;
  const [A, C, D, E] = sol;
  if (A <= 0 || C <= 0) return null;
  const cx = -D / (2 * A), cy = -E / (2 * C);
  const F = 1 + (D * D) / (4 * A) + (E * E) / (4 * C);
  if (F <= 0) return null;
  return { cx: ox + cx * s, cy: oy + cy * s, rx: Math.sqrt(F / A) * s, ry: Math.sqrt(F / C) * s };
}

/** 점이 타원 테두리에서 대략 몇 px 떨어졌나 */
export function ellipseDistance(e: Ellipse, x: number, y: number): number {
  const nx = (x - e.cx) / e.rx, ny = (y - e.cy) / e.ry;
  const r = Math.hypot(nx, ny);
  return Math.abs(r - 1) * ((e.rx + e.ry) / 2);
}

/** 타원 중심에서 target 쪽으로 쏜 반직선이 테두리와 만나는 점 */
export function ellipseAnchor(e: Ellipse, toward: Vec2): Vec2 {
  const dx = toward[0] - e.cx, dy = toward[1] - e.cy;
  const t = 1 / Math.hypot(dx / e.rx, dy / e.ry);
  return [e.cx + dx * t, e.cy + dy * t];
}
