/**
 * 연필 도구: 종이 결(그레인) 텍스처 + 필압·기울기.
 * - 결: 작은 노이즈 타일을 색마다 만들어 패턴으로 채움 (화면 SVG, 내보내기 캔버스 공용)
 * - 펜을 눕히면(기울기) 획이 굵고 옅어짐 → 음영
 */

/** 타일 한 변(픽셀)과 페이지 좌표에서의 크기. 페이지 1단위에 2픽셀 → 고운 결 */
const TILE_PX = 96;
export const GRAIN_TILE = 48;

/** 연필 획의 기본 불투명도 */
export const PENCIL_ALPHA = 1;
/** 연필 획 굵기 상한 배율 (눕혔을 때) — 지우개 판정·영역 계산용 */
export const PENCIL_MAX_SCALE = 4;

let noise: Float32Array | null = null;

/** 고정 시드 노이즈 (매번 같은 결) */
function grainNoise(): Float32Array {
  if (noise) return noise;
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const n = TILE_PX * TILE_PX;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = rand();
  // 이웃과 살짝 섞어 종이 섬유처럼 (가로로 조금 더 길게)
  const out = new Float32Array(n);
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const at = (dx: number, dy: number) => raw[((y + dy + TILE_PX) % TILE_PX) * TILE_PX + ((x + dx + TILE_PX) % TILE_PX)];
      const v = at(0, 0) * 0.5 + (at(-1, 0) + at(1, 0)) * 0.17 + (at(0, -1) + at(0, 1)) * 0.08;
      // 대부분은 진하게, 군데군데 종이가 비치도록
      out[y * TILE_PX + x] = v < 0.22 ? 0.25 + v * 1.5 : 0.8 + (v - 0.22) * 0.26;
    }
  }
  noise = out;
  return out;
}

const tileCache = new Map<string, HTMLCanvasElement>();
const urlCache = new Map<string, string>();

function parseColor(color: string): [number, number, number] {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = color;
  const hex = c.fillStyle as string; // #rrggbb 또는 rgba(...)
  if (hex.startsWith("#")) return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  const m = hex.match(/\d+(\.\d+)?/g) ?? ["0", "0", "0"];
  return [Number(m[0]), Number(m[1]), Number(m[2])];
}

/** 이 색으로 칠한 결 타일 (투명도 = 결) */
export function grainTile(color: string): HTMLCanvasElement {
  const hit = tileCache.get(color);
  if (hit) return hit;
  const [r, g, b] = parseColor(color);
  const cv = document.createElement("canvas");
  cv.width = cv.height = TILE_PX;
  const ctx = cv.getContext("2d")!;
  const img = ctx.createImageData(TILE_PX, TILE_PX);
  const n = grainNoise();
  for (let i = 0; i < n.length; i++) {
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = Math.round(255 * n[i]);
  }
  ctx.putImageData(img, 0, 0);
  tileCache.set(color, cv);
  return cv;
}

export function grainUrl(color: string): string {
  let u = urlCache.get(color);
  if (!u) {
    u = grainTile(color).toDataURL("image/png");
    urlCache.set(color, u);
  }
  return u;
}

/** SVG 패턴 id (색마다 하나) */
export const grainId = (color: string) => `pg-${color.replace(/[^0-9a-zA-Z]/g, "")}`;

/**
 * 펜 입력 → 연필 점의 '굵기 값' (perfect-freehand의 pressure 자리에 저장)
 * 세워서 쓰면 가늘고 필압대로, 눕히면 최대 4배까지 굵어짐
 */
export function pencilPressure(e: { pointerType: string; pressure: number; altitudeAngle?: number; tiltX?: number; tiltY?: number }): number {
  if (e.pointerType !== "pen") return 0.25;
  const p = e.pressure || 0.5;
  const base = 0.12 + 0.28 * Math.pow(p, 0.8); // 0.12 ~ 0.4
  return Math.min(1, base * (1 + 3 * tiltAmount(e)));
}

/** 0(세움) ~ 1(거의 눕힘) */
export function tiltAmount(e: { altitudeAngle?: number; tiltX?: number; tiltY?: number }): number {
  let alt = e.altitudeAngle;
  if (typeof alt !== "number" || Number.isNaN(alt)) {
    const tx = ((e.tiltX ?? 0) * Math.PI) / 180, ty = ((e.tiltY ?? 0) * Math.PI) / 180;
    if (!tx && !ty) return 0;
    alt = Math.atan(1 / Math.hypot(Math.tan(tx), Math.tan(ty)));
  }
  // 약 50°보다 세우면 0, 약 15°까지 눕히면 1
  const t = (0.87 - alt) / (0.87 - 0.26);
  return Math.max(0, Math.min(1, t));
}

/** 획 전체 불투명도: 눕혀 칠한 부분이 많을수록 옅게(음영), 세게 누를수록 진하게 */
export function pencilAlpha(tilts: number[], pressures: number[]): number {
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const t = avg(tilts);
  const p = pressures.length ? avg(pressures) : 0.5;
  // 살살 0.55 → 세게(필압 0.6 이상) 1.0
  const a = PENCIL_ALPHA * (0.55 + 0.45 * Math.min(1, p / 0.6)) * (1 - 0.5 * t);
  return Math.round(Math.max(0.25, Math.min(PENCIL_ALPHA, a)) * 100) / 100;
}
