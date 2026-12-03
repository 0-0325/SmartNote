/**
 * 씬 편집 함수 (서버·브라우저 공용, Node/DOM API 없음).
 *
 * 매직펜: 누끼 스티커를 정리된 도형으로 되살린다. 스티커가 보관한 원래 객체(vector) 가운데
 * 바깥 도형과 그 바로 안의 글을 객체로 돌려놓고, 안쪽 도형·그림은 다시 한 덩어리 스티커로 남긴다
 * (이미지가 필요한 안쪽 누끼는 앱이 원본에서 다시 잘라 채운다: `needsImage`).
 * 한 번에 한 단계씩 정리하므로 사용자가 어디까지 도형으로 바꿀지 고를 수 있다.
 */
import type { Box, SceneDoc, SceneObject, SceneRelation, SceneSticker } from "./scene.js";

const area = (b: Box) => b.w * b.h;
const within = (a: Box, b: Box, k = 6) => a.x >= b.x - k && a.y >= b.y - k && a.x + a.w <= b.x + b.w + k && a.y + a.h <= b.y + b.h + k;
const isLink = (o: SceneObject) => o.type === "connector" || (o.type === "path" && o.role === "arrow");
const cuttable = (o: SceneObject) => o.type === "shape" || (o.type === "path" && o.role !== "arrow");

export interface MagicPenResult {
  doc: SceneDoc;
  /** 되살린 바깥 도형 id */
  rootId: string;
  /** 다시 누끼로 둘 안쪽 묶음. 앱이 원본에서 잘라 image를 채운다 */
  needsImage: SceneSticker[];
}

export function magicPen(doc: SceneDoc, stickerId: string): MagicPenResult | null {
  const st = doc.objects.find((o): o is SceneSticker => o.id === stickerId && o.type === "sticker");
  if (!st?.vector?.length) return null;
  const used = new Set(doc.objects.map((o) => o.id));
  used.delete(st.id);
  const ren = new Map<string, string>();
  for (const v of st.vector)
    if (used.has(v.id)) {
      const pre = v.id.replace(/\d+$/, "") || "o";
      let i = 1;
      while (used.has(pre + i) || [...ren.values()].includes(pre + i)) i++;
      ren.set(v.id, pre + i);
    }
  const fix = (x: string) => ren.get(x) ?? x;
  const back: SceneObject[] = st.vector.map((v) => {
    const c = structuredClone(v);
    c.id = fix(c.id);
    if (c.type === "shape") c.children = c.children.map(fix);
    return c;
  });
  const root = back[0];
  // 안쪽 도형·그림 가운데 가장 바깥 것들 → 그 안의 것을 담아 다시 스티커로
  const inner = back.filter((c) => c !== root && cuttable(c));
  const innerRoots = inner.filter((o) => !inner.some((p) => p !== o && area(p.bbox) > area(o.bbox) && within(o.bbox, p.bbox)));
  const needsImage: SceneSticker[] = [];
  const restored: SceneObject[] = [root];
  const taken = new Set<string>([root.id]);
  let k = 1;
  const nextK = () => {
    while (used.has(`k${k}`) || back.some((b) => b.id === `k${k}`)) k++;
    return `k${k++}`;
  };
  for (const ir of innerRoots) {
    const members = back.filter((c) => !taken.has(c.id) && !isLink(c) && (c === ir || within(c.bbox, ir.bbox)));
    members.forEach((m) => taken.add(m.id));
    const s: SceneSticker = {
      id: nextK(), type: "sticker", bbox: { x: ir.bbox.x - 6, y: ir.bbox.y - 6, w: ir.bbox.w + 12, h: ir.bbox.h + 12 },
      color: ir.color, strokeWidth: ir.strokeWidth, confidence: ir.confidence, ...(ir.fidelity != null ? { fidelity: ir.fidelity } : {}),
      image: "", caption: members.map((m) => (m.type === "text" ? m.text.replace(/\n/g, " ") : m.note)).filter(Boolean).join(" · ").slice(0, 300),
      reason: "cutout",
      absorbed: members.map((m) => ({ id: m.id, type: m.type, ...(m.type === "text" ? { text: m.text } : {}), ...(m.note ? { note: m.note } : {}) })),
      vector: members,
    };
    needsImage.push(s);
    restored.push(s);
  }
  for (const c of back) if (!taken.has(c.id)) restored.push(c);
  const innerOf = new Map<string, string>();
  for (const s of needsImage) for (const m of s.vector ?? []) innerOf.set(m.id, s.id);
  if (root.type === "shape") root.children = root.children.filter((c) => !innerOf.has(c));

  const objects = doc.objects.filter((o) => o.id !== st.id).concat(restored);
  // 스티커를 가리키던 것은 바깥 도형으로
  const relations: SceneRelation[] = [];
  const seen = new Set<string>();
  const push = (r: SceneRelation) => {
    const key = `${r.kind}|${r.from}|${r.to}`;
    if (r.from === r.to || seen.has(key)) return;
    seen.add(key);
    relations.push(r);
  };
  for (const r of doc.relations) push({ ...r, from: r.from === st.id ? root.id : r.from, to: r.to === st.id ? root.id : r.to });
  for (const o of objects) {
    if (o.type === "connector") for (const e of [o.from, o.to]) if (e.id === st.id) e.id = root.id;
    if (o.type === "path") {
      if (o.fromId === st.id) o.fromId = root.id;
      if (o.toId === st.id) o.toId = root.id;
    }
  }
  if (root.type === "shape") for (const c of root.children) push({ kind: "contains", from: root.id, to: c });
  for (const s of needsImage) push({ kind: "contains", from: root.id, to: s.id });
  return { doc: { ...doc, objects, relations }, rootId: root.id, needsImage };
}
