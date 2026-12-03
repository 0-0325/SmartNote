/**
 * 메모 사진 → 씬 그래프를 브라우저에서 만든다 (아티팩트·앱 모드).
 * 서버 모드의 /api/scene과 같은 단계: ① Claude가 객체·관계를 찾고(detectScene) ② 원본 픽셀에 맞춰 다듬고 누끼를 뜬다(refine).
 * ②는 서버와 같은 코드(shared/raster)이고, PNG로 굽는 것만 canvas로 한다.
 */
import { setPngEncoder } from "../shared/raster/png";
import { encodePng, rasterFromRgba, withGrid } from "../shared/raster/raster";
import { refine } from "../shared/raster/refine";
import { checkDetection, type DetectedObject, type Detection, type SceneDoc } from "../shared/scene";

setPngEncoder((rgba, width, height) => {
  const cv = document.createElement("canvas");
  cv.width = width;
  cv.height = height;
  cv.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return cv.toDataURL("image/png").split(",")[1];
});

const FIELDS: (keyof DetectedObject)[] = ["note", "text", "shapeKind", "children", "fromId", "toId", "lineStyle", "pathRole", "arrowhead", "pointsTo", "caption"];

/**
 * 구조화 출력 없이 받은 결과(아티팩트)는 칸이 빠지거나 없는 id를 가리킬 수 있다.
 * 빠진 칸은 null로 채우고, 쓸 수 없는 객체와 끊긴 참조는 버린다.
 */
export function repairDetection(raw: Partial<Detection>): Detection {
  const objects = (Array.isArray(raw.objects) ? raw.objects : []).map((o) => {
    const c = { ...o } as DetectedObject;
    for (const k of FIELDS) if ((c as unknown as Record<string, unknown>)[k] === undefined) (c as unknown as Record<string, unknown>)[k] = null;
    c.color ||= "black";
    c.confidence ??= 0.5;
    if (c.type === "sticker" && !c.caption) c.caption = c.note ?? "그림";
    if (c.type === "path" && !c.pathRole) c.pathRole = "other";
    if (c.type === "shape" && !c.shapeKind) c.shapeKind = "other";
    return c;
  });
  const seen = new Set<string>();
  let kept = objects.filter((o) => {
    const ok = o.id && !seen.has(o.id) && Array.isArray(o.bbox) && o.bbox.length === 4 && o.bbox.every((n) => Number.isFinite(n)) && !(o.type === "text" && !o.text);
    if (ok) seen.add(o.id);
    return ok;
  });
  const has = (id: string | null) => !!id && seen.has(id);
  kept = kept.filter((o) => o.type !== "connector" || (has(o.fromId) && has(o.toId)));
  const ids = new Set(kept.map((o) => o.id));
  for (const o of kept) {
    if (o.fromId && !ids.has(o.fromId)) o.fromId = null;
    if (o.pointsTo && !ids.has(o.pointsTo)) o.pointsTo = null;
    if (o.children) o.children = o.children.filter((c) => ids.has(c));
  }
  const relations = (Array.isArray(raw.relations) ? raw.relations : []).filter((r) => ids.has(r.from) && ids.has(r.to)).map((r) => ({ ...r, note: r.note ?? null }));
  const det: Detection = { caption: String(raw.caption ?? ""), objects: kept, relations };
  const problems = checkDetection(det);
  if (problems.length) throw new Error("메모를 객체로 나누지 못했습니다:\n- " + problems.slice(0, 5).join("\n- "));
  return det;
}

export type DetectFn = (gridPng: string, width: number, height: number, name: string) => Promise<Detection>;

/** 흰 배경에 합성한 RGBA → 씬 그래프 */
export async function sceneFromPixels(px: { data: ArrayLike<number>; width: number; height: number }, name: string, detect: DetectFn, model: string): Promise<SceneDoc> {
  const raster = rasterFromRgba(px.width, px.height, px.data);
  const det = await detect(encodePng(withGrid(raster)), raster.width, raster.height, name);
  return refine(raster, det, { name, model }).doc;
}
