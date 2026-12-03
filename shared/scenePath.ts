/** SVG path d(M/L/Q/C, 절대 좌표) → 꺾은선들. 서버·브라우저 공용 */
import type { Vec2 } from "./scene.js";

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
