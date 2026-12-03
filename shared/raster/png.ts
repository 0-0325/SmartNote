/**
 * PNG 인코더를 바꿔 끼우는 자리. 이미지 처리(raster·fidelity·refine)는 서버(Node)와 브라우저가 같이 쓰고,
 * PNG로 굽는 방법만 다르다: 서버는 pngjs, 브라우저는 canvas. 쓰기 전에 setPngEncoder로 넣는다.
 */
export type PngEncoder = (rgba: Uint8Array, width: number, height: number) => string;

let encoder: PngEncoder | null = null;

export function setPngEncoder(e: PngEncoder) {
  encoder = e;
}

/** RGBA → PNG base64 */
export function pngBase64(rgba: Uint8Array, width: number, height: number): string {
  if (!encoder) throw new Error("PNG 인코더가 없습니다 (setPngEncoder).");
  return encoder(rgba, width, height);
}
