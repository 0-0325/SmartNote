import { create } from "zustand";

/** 화면 확대/회전 상태. 캔버스 렌더와 분리해 줌·회전 표시만 구독 (rot: 라디안) */
export const useView = create<{ zoom: number; rot: number }>(() => ({ zoom: 1, rot: 0 }));

/** 화면(px) 이동량 → 페이지 좌표 이동량 (확대·회전 반영) */
export function screenDeltaToPage(dx: number, dy: number): [number, number] {
  const { zoom: z, rot: r } = useView.getState();
  const c = Math.cos(r), s = Math.sin(r);
  return [(c * dx + s * dy) / z, (-s * dx + c * dy) / z];
}

export const viewApi = {
  zoomBy: (_f: number) => {},
  setZoom: (_z: number) => {},
  fitWidth: () => {},
  resetRotation: () => {},
  insertImage: (_file: File) => {},
  /** 화면 좌표(clientX/Y) → 페이지 좌표 */
  clientToPage: (x: number, y: number): [number, number] => [x, y],
};
