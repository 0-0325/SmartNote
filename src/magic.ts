/**
 * Magic Pen (갤럭시북 S펜용).
 *
 * 1) Magic Pen으로 고칠 곳을 두른다 → 두른 자리가 무지개 스펙트럼으로 빛난다.
 * 2) 옆에 원하는 것을 손으로 쓴다 ("글로", "원으로", "개조식으로 다시 정렬" …). 잠시 멈추면 실행.
 *    키보드로 써도 되고, 아무것도 안 쓰고 [실행]하면 '정리'(손그림을 깔끔한 도형·글로).
 * 3) Claude가 돌려준 편집(지울 객체, 새 객체, 누끼에서 두른 안쪽 지우기)을 한 번에 적용한다.
 *    되돌리기 한 번이면 원래대로.
 *
 * 지시 없이 보관한 도형이 있는 누끼 하나를 통째로 두르면 Claude 없이 한 단계 도형으로 되살린다(shared/sceneEdit.magicPen).
 */
import { create } from "zustand";
import { useStore } from "./store";
import { bboxOfPoints, objBBox, pointInPolygon, polygonArea } from "./geometry";
import { renderRegion } from "./render";
import { importScene, magicEdit } from "./api";
import { viewApi } from "./viewport";
import { buildMagicUserText, type MagicEdit } from "../shared/magicPrompts";
import { magicPen as restoreScene } from "../shared/sceneEdit";
import type { SceneDoc, SceneSticker } from "../shared/scene";
import { magicToNote, placeScene, sceneToNote } from "./sceneNote";
import type { ImageObj, NoteObj, Rect } from "./types";
import { uid } from "./util";

export type XY = [number, number];

interface MagicState {
  pageId: string | null;
  loop: XY[] | null;
  ink: XY[][];
  typed: string;
  busy: boolean;
}

export const useMagic = create<MagicState>(() => ({ pageId: null, loop: null, ink: [], typed: "", busy: false }));

const IDLE_MS = 1800;
let timer: ReturnType<typeof setTimeout> | undefined;
let ctrl: AbortController | null = null;

export function cancelMagic() {
  clearTimeout(timer);
  ctrl?.abort();
  ctrl = null;
  useMagic.setState({ pageId: null, loop: null, ink: [], typed: "", busy: false });
}

export function redoLoop() {
  clearTimeout(timer);
  useMagic.setState({ loop: null, ink: [], typed: "" });
}

export function setTyped(typed: string) {
  clearTimeout(timer);
  useMagic.setState({ typed });
}

/** Magic Pen 획 하나가 끝났을 때: 첫 획은 두르기, 그 뒤는 지시 손글씨 */
export function magicStroke(pageId: string, pts: XY[]) {
  const m = useMagic.getState();
  if (m.busy) return;
  if (!m.loop || m.pageId !== pageId) {
    if (pts.length < 6 || polygonArea(pts) < 400) return;
    clearTimeout(timer);
    useMagic.setState({ pageId, loop: pts, ink: [], typed: "" });
    return;
  }
  useMagic.setState({ ink: [...m.ink, pts.length > 1 ? pts : [pts[0], [pts[0][0] + 0.5, pts[0][1] + 0.5]]] });
  clearTimeout(timer);
  timer = setTimeout(() => void runMagic(), IDLE_MS);
}

/** 펜을 다시 대면 자동 실행을 미룬다 */
export function holdMagic() {
  clearTimeout(timer);
}

/** 객체가 두른 선 안에 든 비율 (상자 위 5×5 점) */
function shareIn(o: NoteObj, poly: XY[]) {
  if (o.type === "stroke") {
    let k = 0;
    for (const p of o.points) if (pointInPolygon(p[0], p[1], poly)) k++;
    return k / Math.max(1, o.points.length);
  }
  const b = objBBox(o);
  let k = 0;
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) if (pointInPolygon(b.x + (b.w * i) / 4, b.y + (b.h * j) / 4, poly)) k++;
  return k / 25;
}

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

async function inkPng(strokes: XY[][]): Promise<string> {
  const b = bboxOfPoints(strokes.flat());
  const pad = 16;
  const scale = Math.min(3, 900 / Math.max(b.w + pad * 2, b.h + pad * 2), Math.max(1, 240 / (b.h + pad * 2)));
  const cv = document.createElement("canvas");
  cv.width = Math.round((b.w + pad * 2) * scale);
  cv.height = Math.round((b.h + pad * 2) * scale);
  const cx = cv.getContext("2d")!;
  cx.fillStyle = "#fff";
  cx.fillRect(0, 0, cv.width, cv.height);
  cx.strokeStyle = "#111";
  cx.lineWidth = 3;
  cx.lineCap = cx.lineJoin = "round";
  for (const s of strokes) {
    cx.beginPath();
    s.forEach(([x, y], i) => (i ? cx.lineTo((x - b.x + pad) * scale, (y - b.y + pad) * scale) : cx.moveTo((x - b.x + pad) * scale, (y - b.y + pad) * scale)));
    cx.stroke();
  }
  return cv.toDataURL("image/png").split(",")[1];
}

export async function runMagic() {
  clearTimeout(timer);
  const m = useMagic.getState();
  const st = useStore.getState();
  if (!m.loop || !m.pageId || m.busy) return;
  const page = st.pages[m.pageId];
  if (!page) return cancelMagic();
  const loop = m.loop;
  const lb = bboxOfPoints(loop);
  const typed = m.typed.trim();
  const touching = page.objects
    .filter((o) => o.type !== "answer" && overlap(objBBox(o), lb))
    .map((o) => ({ o, share: shareIn(o, loop) }))
    .filter((x) => x.share > 0.02);
  if (!touching.length) {
    st.toast("두른 곳에 고칠 것이 없습니다.", "info");
    return;
  }

  // 지시 없이 보관한 도형이 있는 누끼 하나를 통째로 둘렀으면: Claude 없이 한 단계 되살린다
  if (!m.ink.length && !typed) {
    const whole = touching.filter((x) => x.share > 0.85);
    const only = whole.length === 1 ? whole[0].o : null;
    if (only?.type === "image" && only.cutout?.vector.length) {
      const pid = m.pageId;
      cancelMagic();
      await restoreCutout(pid, only.id);
      return;
    }
  }

  useMagic.setState({ busy: true });
  ctrl?.abort();
  ctrl = new AbortController();
  const signal = ctrl.signal;
  try {
    // renderRegion과 같은 계산: 여백 12, 긴 변 1800px, 최대 2배
    const pad = 12;
    const region = { x: lb.x - pad, y: lb.y - pad, w: lb.w + pad * 2, h: lb.h + pad * 2 };
    const scale = Math.min(2, 1800 / Math.max(region.w, region.h));
    const { base64 } = await renderRegion(page, loop, lb, touching.map((x) => x.o));
    const instruction = m.ink.length ? await inkPng(m.ink) : null;
    const step = Math.max(1, Math.floor(loop.length / 40));
    const userText = buildMagicUserText({
      imageW: Math.round(region.w * scale),
      imageH: Math.round(region.h * scale),
      originX: region.x,
      originY: region.y,
      unit: 1 / scale,
      loop: loop.filter((_, i) => i % step === 0),
      hasInstructionImage: !!instruction,
      typedInstruction: typed || undefined,
      objects: touching.map(({ o, share }) => describe(o, share)),
    });
    const edit = await magicEdit({ image: base64, instruction, userText }, st.settings, signal);
    if (signal.aborted) return;
    await applyEdit(m.pageId, loop, edit, touching.map((x) => x.o.id));
  } catch (e) {
    if (signal.aborted) return;
    useMagic.setState({ busy: false });
    const msg = (e as Error).message || "알 수 없는 오류";
    const noKey = /API 키|apiKey|api key/i.test(msg);
    st.toast(noKey ? "Magic Pen을 쓰려면 설정에서 Anthropic API 키를 넣어 주세요." : `Magic Pen 실패: ${msg}`, "error", noKey ? { label: "설정 열기", run: () => useStore.getState().setPanel("settings") } : undefined);
  }
}

function describe(o: NoteObj, share: number) {
  const b = objBBox(o);
  const base = { id: o.id, type: o.type, bbox: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) }, inLoop: Math.round(share * 100) / 100 };
  switch (o.type) {
    case "text":
      return { ...base, text: o.text, fontSize: o.fontSize, color: o.color };
    case "stroke":
      return { ...base, color: o.color, size: o.size };
    case "table":
      return { ...base, cells: o.cells };
    case "image":
      return {
        ...base,
        cutout: !!o.cutout,
        contains: o.cutout?.vector.map((v) => (v.type === "text" ? v.text : v.note || v.type)).filter(Boolean).slice(0, 20),
      };
    default:
      return base;
  }
}

/** 그림(누끼)에서 두른 안쪽 픽셀을 지운다 */
async function eraseInLoop(img: ImageObj, loop: XY[]): Promise<ImageObj> {
  const el = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = img.src;
  });
  const cv = document.createElement("canvas");
  cv.width = el.naturalWidth;
  cv.height = el.naturalHeight;
  const cx = cv.getContext("2d")!;
  cx.drawImage(el, 0, 0);
  const sx = cv.width / img.w, sy = cv.height / img.h;
  cx.globalCompositeOperation = "destination-out";
  cx.beginPath();
  loop.forEach(([x, y], i) => (i ? cx.lineTo((x - img.x) * sx, (y - img.y) * sy) : cx.moveTo((x - img.x) * sx, (y - img.y) * sy)));
  cx.closePath();
  cx.fill();
  const cutout = img.cutout && {
    ...img.cutout,
    // 지운 자리에 있던 객체는 보관 목록에서도 뺀다 (매직펜이 다시 살리지 않게)
    vector: img.cutout.vector.filter((v, i) => i === 0 || !pointInPolygon(v.bbox.x + v.bbox.w / 2, v.bbox.y + v.bbox.h / 2, loop)),
  };
  return { ...img, src: cv.toDataURL("image/png"), ...(cutout ? { cutout } : {}) };
}

async function applyEdit(pageId: string, loop: XY[], edit: MagicEdit, touched: string[]) {
  const st = useStore.getState();
  const page = st.pages[pageId];
  const remove = new Set(edit.remove.filter((id) => touched.includes(id)));
  const added = edit.add.flatMap(magicToNote);
  const partial = edit.clearInLoop
    ? page.objects.filter((o): o is ImageObj => o.type === "image" && touched.includes(o.id) && !remove.has(o.id) && shareIn(o, loop) < 0.95)
    : [];
  if (!remove.size && !added.length && !partial.length) {
    useMagic.setState({ busy: false });
    st.toast(edit.message || "고칠 것을 찾지 못했습니다.", "info");
    return;
  }
  const cleared = new Map<string, ImageObj>();
  for (const img of partial) {
    try {
      cleared.set(img.id, await eraseInLoop(img, loop));
    } catch (e) {
      console.warn("[magic] erase failed", e);
    }
  }
  st.updateObjects(pageId, (objs) => [...objs.filter((o) => !remove.has(o.id)).map((o) => cleared.get(o.id) ?? o), ...added]);
  cancelMagic();
  st.setTool("select");
  st.setSelection(added.map((o) => o.id));
  const what = (edit.instruction || "정리").slice(0, 24);
  st.toast(`Magic Pen “${what}”: ${edit.message || "고쳤습니다."}`, "success", { label: "되돌리기", run: () => useStore.getState().undo() });
}

/** 지시 없는 매직펜: 누끼에 보관한 원래 객체를 한 단계 도형으로 되살린다. 안쪽 도형·그림은 원래 누끼에서 잘라 다시 누끼로 */
export async function restoreCutout(pageId: string, imageId: string) {
  const st = useStore.getState();
  const page = st.pages[pageId];
  const img = page?.objects.find((o): o is ImageObj => o.id === imageId && o.type === "image");
  if (!img?.cutout?.vector.length) return;
  const sticker: SceneSticker = {
    id: "k0", type: "sticker", bbox: { x: img.x, y: img.y, w: img.w, h: img.h }, color: "#2b2b2b", strokeWidth: 3, confidence: 1,
    image: img.src, caption: img.cutout.caption, reason: "cutout", vector: img.cutout.vector,
  };
  const doc: SceneDoc = { version: 1, source: { name: "", width: page.width, height: page.height }, caption: "", objects: [sticker], relations: [] } as unknown as SceneDoc;
  const res = restoreScene(doc, "k0");
  if (!res) return;
  const out: NoteObj[] = [];
  for (const o of res.doc.objects) {
    if (o.type === "sticker" && !o.image) {
      // 안쪽 묶음: 바깥 누끼 그림에서 그 상자만 잘라 쓴다
      const src = await cropFrom(img, o.bbox);
      if (src) out.push({ id: uid(), type: "image", x: o.bbox.x, y: o.bbox.y, w: o.bbox.w, h: o.bbox.h, src, cutout: { caption: o.caption, vector: o.vector ?? [] } });
      continue;
    }
    out.push(...sceneToNote(o));
  }
  st.updateObjects(pageId, (objs) => [...objs.filter((o) => o.id !== imageId), ...out]);
  st.toast("누끼를 도형으로 정리했습니다. 안쪽은 다시 Magic Pen으로 정리할 수 있어요.", "success", { label: "되돌리기", run: () => useStore.getState().undo() });
}

async function cropFrom(img: ImageObj, box: Rect): Promise<string | null> {
  try {
    const el = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = img.src;
    });
    const sx = el.naturalWidth / img.w, sy = el.naturalHeight / img.h;
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(box.w * sx));
    cv.height = Math.max(1, Math.round(box.h * sy));
    cv.getContext("2d")!.drawImage(el, (box.x - img.x) * sx, (box.y - img.y) * sy, box.w * sx, box.h * sy, 0, 0, cv.width, cv.height);
    return cv.toDataURL("image/png");
  } catch {
    return null;
  }
}

/* ---------------- 메모 사진 가져오기 ---------------- */

/** 사진 → PNG(긴 변 1600px 이하) base64 */
async function toPng(file: File): Promise<{ base64: string; w: number; h: number; width: number; height: number; data: Uint8ClampedArray }> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas");
  cv.width = Math.round(bmp.width * s);
  cv.height = Math.round(bmp.height * s);
  const cx = cv.getContext("2d")!;
  cx.fillStyle = "#fff";
  cx.fillRect(0, 0, cv.width, cv.height);
  cx.drawImage(bmp, 0, 0, cv.width, cv.height);
  const data = cx.getImageData(0, 0, cv.width, cv.height).data;
  return { base64: cv.toDataURL("image/png").split(",")[1], w: cv.width, h: cv.height, width: cv.width, height: cv.height, data };
}

/** 메모 사진을 지금 페이지에 객체로 가져온다: 도형·그림은 누끼, 글은 텍스트, 화살표·연결선은 펜 획 */
export async function importMemoPhoto(pageId: string, file: File, at: { x: number; y: number }) {
  const st = useStore.getState();
  const page = st.pages[pageId];
  if (!page) return;
  st.toast("메모 사진을 객체로 나누는 중입니다… (30초쯤 걸려요)", "info");
  try {
    const png = await toPng(file);
    const scene = await importScene(png, file.name, st.settings);
    const vis = viewApi.visibleRect();
    const s = Math.min(1, (page.width - 80) / png.w, vis ? (vis.w - 80) / png.w : 1);
    const dx = Math.max(20, Math.min(at.x, page.width - png.w * s - 20)), dy = Math.max(20, at.y);
    const placed = scene.objects.map((o) => placeScene(o, s, dx, dy));
    // 누끼 → 연결선·화살표 → 글 순서 (글이 위에 보이도록)
    const rank = (t: string) => (t === "sticker" ? 0 : t === "text" ? 2 : 1);
    const objs = placed.sort((a, b) => rank(a.type) - rank(b.type)).flatMap(sceneToNote);
    const bottom = Math.max(...objs.map((o) => objBBox(o).y + objBBox(o).h));
    const cur = useStore.getState();
    if (bottom + 40 > cur.pages[pageId].height) {
      while (useStore.getState().pages[pageId].height < bottom + 40) useStore.getState().extendPage(pageId);
    }
    useStore.getState().updateObjects(pageId, (list) => [...list, ...objs]);
    const cuts = objs.filter((o) => o.type === "image").length;
    useStore.getState().toast(`메모를 객체 ${objs.length}개로 가져왔습니다 (누끼 ${cuts}개). Magic Pen(M)으로 두르고 원하는 걸 쓰면 고쳐요.`, "success");
  } catch (e) {
    useStore.getState().toast(`가져오기 실패: ${(e as Error).message}`, "error");
  }
}
