import type { NoteObj, Page, Rect, ShapeObj, StickerObj, TableObj, Template, TextObj } from "./types";
import { isLinear, shapeBox, shapePath } from "./shapes";
import { prefix, strokeOpacity, strokePath, tableGroups, tableSegments } from "./geometry";
import { GRAIN_TILE, grainTile } from "./pencil";

import { FONT_FAMILY, wrapText } from "./text";
export { FONT_FAMILY, wrapText };

export const TEMPLATE_SPACING = { lined: 40, grid: 40, dot: 32 } as const;

const imgCache = new Map<string, Promise<HTMLImageElement>>();
function loadImage(src: string) {
  let p = imgCache.get(src);
  if (!p) {
    p = new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = src;
    });
    imgCache.set(src, p);
  }
  return p;
}

function drawTemplate(ctx: CanvasRenderingContext2D, t: Template, w: number, h: number) {
  ctx.save();
  if (t === "lined") {
    ctx.strokeStyle = "#dadada";
    ctx.lineWidth = 1;
    for (let y = 120; y < h; y += TEMPLATE_SPACING.lined) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.strokeStyle = "#bdbdbd";
    ctx.beginPath();
    ctx.moveTo(72, 0);
    ctx.lineTo(72, h);
    ctx.stroke();
  } else if (t === "grid") {
    ctx.strokeStyle = "#e4e4e4";
    ctx.lineWidth = 1;
    const s = TEMPLATE_SPACING.grid;
    for (let x = s; x < w; x += s) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = s; y < h; y += s) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  } else if (t === "dot") {
    ctx.fillStyle = "#c2c2c2";
    const s = TEMPLATE_SPACING.dot;
    for (let x = s; x < w; x += s) for (let y = s; y < h; y += s) ctx.fillRect(x - 1, y - 1, 2, 2);
  }
  ctx.restore();
}

function drawText(ctx: CanvasRenderingContext2D, t: TextObj) {
  ctx.save();
  ctx.font = `${t.fontSize}px ${FONT_FAMILY}`;
  ctx.fillStyle = t.color;
  ctx.textBaseline = "top";
  const lh = t.fontSize * 1.5;
  const lines = wrapText(ctx, t.text, t.w - 8);
  lines.forEach((l, i) => ctx.fillText(l, t.x + 4, t.y + 4 + i * lh + (lh - t.fontSize) / 2));
  ctx.restore();
}

function drawTable(ctx: CanvasRenderingContext2D, t: TableObj) {
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.strokeStyle = t.color;
  ctx.lineWidth = 1.5;
  ctx.lineCap = "square";
  for (const [x0, y0, x1, y1] of tableSegments(t)) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  const xs = prefix(t.colWidths);
  const ys = prefix(t.rowHeights);
  ctx.font = `${t.fontSize}px ${FONT_FAMILY}`;
  ctx.fillStyle = "#1f2328";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const lh = t.fontSize * 1.4;
  for (const g of tableGroups(t)) {
    const text = t.cells[g.key];
    if (!text) continue;
    const x = xs[g.c0], y = ys[g.r0], w = xs[g.c1 + 1] - x, h = ys[g.r1 + 1] - y;
    const lines = wrapText(ctx, text, w - 12);
    const top = y + h / 2 - ((lines.length - 1) * lh) / 2;
    lines.forEach((l, i) => ctx.fillText(l, x + w / 2, top + i * lh));
  }
  ctx.restore();
}

function drawShape(ctx: CanvasRenderingContext2D, o: ShapeObj) {
  ctx.save();
  const path = new Path2D(shapePath(o));
  if (o.shape === "note") {
    ctx.shadowColor = "rgba(0,0,0,0.18)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = o.fill ?? "#fff3a6";
    ctx.fill(path);
  } else {
    if (o.fill && !isLinear(o)) {
      ctx.fillStyle = o.fill;
      ctx.fill(path);
    }
    ctx.strokeStyle = o.color;
    ctx.lineWidth = o.size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke(path);
  }
  ctx.restore();
}

function drawShapeLabel(ctx: CanvasRenderingContext2D, o: ShapeObj) {
  if (!o.text) return;
  const b = shapeBox(o);
  const fs = o.fontSize ?? 18;
  ctx.save();
  ctx.font = `${fs}px ${FONT_FAMILY}`;
  ctx.fillStyle = o.shape === "note" ? o.color : o.color;
  ctx.textBaseline = "middle";
  const lh = fs * 1.4;
  const lines = wrapText(ctx, o.text, b.w - 20);
  if (o.shape === "note") {
    ctx.textAlign = "left";
    lines.forEach((l, i) => ctx.fillText(l, b.x + 12, b.y + 12 + lh / 2 + i * lh));
  } else {
    ctx.textAlign = "center";
    const top = b.y + b.h / 2 - ((lines.length - 1) * lh) / 2;
    lines.forEach((l, i) => ctx.fillText(l, b.x + b.w / 2, top + i * lh));
  }
  ctx.restore();
}

function drawSticker(ctx: CanvasRenderingContext2D, o: StickerObj) {
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.scale(o.w / o.srcW, o.h / o.srcH);
  const paths = o.strokes.map((s) => new Path2D(strokePath(s)));
  // 흰 테두리 + 그림자
  ctx.shadowColor = "rgba(0,0,0,0.22)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.strokeStyle = "#fff";
  ctx.lineJoin = "round";
  ctx.lineWidth = 12;
  paths.forEach((p) => ctx.stroke(p));
  ctx.shadowColor = "transparent";
  paths.forEach((p) => {
    ctx.fillStyle = "#fff";
    ctx.fill(p);
  });
  o.strokes.forEach((s, i) => {
    ctx.save();
    ctx.fillStyle = s.color;
    ctx.globalAlpha = strokeOpacity(s);
    ctx.fill(paths[i]);
    ctx.restore();
  });
  ctx.restore();
}

export async function drawObjects(ctx: CanvasRenderingContext2D, objs: NoteObj[]) {
  const images = await Promise.all(objs.map((o) => (o.type === "image" ? loadImage(o.src).catch(() => null) : null)));
  // 순서: 이미지 → 표 → 텍스트 → 형광펜 → 펜 (화면 렌더와 동일)
  objs.forEach((o, i) => {
    if (o.type === "image" && images[i]) ctx.drawImage(images[i]!, o.x, o.y, o.w, o.h);
  });
  objs.forEach((o) => o.type === "shape" && o.shape === "note" && drawShape(ctx, o));
  objs.forEach((o) => o.type === "shape" && o.shape !== "note" && drawShape(ctx, o));
  objs.forEach((o) => o.type === "table" && drawTable(ctx, o));
  objs.forEach((o) => o.type === "text" && drawText(ctx, o));
  // 형광펜 먼저, 그다음 펜·연필을 그린 순서대로
  for (const hl of [true, false]) {
    for (const o of objs) {
      if (o.type !== "stroke" || (o.tool === "highlighter") !== hl) continue;
      ctx.save();
      ctx.fillStyle = o.color;
      if (o.tool === "highlighter") {
        ctx.globalAlpha = 0.4;
        ctx.globalCompositeOperation = "multiply";
      } else if (o.tool === "pencil") {
        // 연필: 종이 결 텍스처로 칠함 (타일 96px = 페이지 48단위)
        const pat = ctx.createPattern(grainTile(o.color), "repeat");
        if (pat) {
          pat.setTransform(new DOMMatrix().scale(GRAIN_TILE / 96));
          ctx.fillStyle = pat;
        }
        ctx.globalAlpha = strokeOpacity(o);
      }
      ctx.fill(new Path2D(strokePath(o)));
      ctx.restore();
    }
  }
  objs.forEach((o) => o.type === "sticker" && drawSticker(ctx, o));
  objs.forEach((o) => o.type === "shape" && drawShapeLabel(ctx, o));
}

/**
 * 경계(다각형) 영역을 PNG로 래스터화. AI 답안 카드는 제외.
 * 반환: base64 (data URL 접두사 없이)
 */
export async function renderRegion(page: Page, polygon: [number, number][], bbox: Rect, only?: NoteObj[]): Promise<{ base64: string; dataUrl: string }> {
  const pad = 12;
  const r = { x: bbox.x - pad, y: bbox.y - pad, w: bbox.w + pad * 2, h: bbox.h + pad * 2 };
  const maxSide = 1800;
  const scale = Math.min(2, maxSide / Math.max(r.w, r.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(r.w * scale));
  canvas.height = Math.max(1, Math.round(r.h * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(-r.x, -r.y);
  // 다각형 안쪽만 (약간 넉넉하게: 경계선 위에 걸친 글자도 포함되도록 굵은 선으로 확장)
  const clip = new Path2D();
  polygon.forEach(([x, y], i) => (i ? clip.lineTo(x, y) : clip.moveTo(x, y)));
  clip.closePath();
  ctx.save();
  if (!only) ctx.clip(clip);
  await drawObjects(ctx, only ?? page.objects.filter((o) => o.type !== "answer"));
  ctx.restore();
  const dataUrl = canvas.toDataURL("image/png");
  return { dataUrl, base64: dataUrl.split(",")[1] };
}

export async function renderPage(page: Page, scale = 1, withTemplate = true): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(page.width * scale);
  canvas.height = Math.round(page.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  if (withTemplate) drawTemplate(ctx, page.template, page.width, page.height);
  await drawObjects(ctx, page.objects.filter((o) => o.type !== "answer"));
  // 답안 카드는 내보내기에 텍스트 상자로 간단히 포함
  for (const a of page.objects) {
    if (a.type !== "answer" || a.status !== "done") continue;
    const body = a.content.replace(/^VERDICT:.*\n?/i, "").replace(/\$\$?/g, "").replace(/^#+\s*/gm, "").trim();
    ctx.save();
    ctx.font = `14px ${FONT_FAMILY}`;
    const lines = wrapText(ctx, body, a.w - 24).slice(0, 60);
    const h = 40 + lines.length * 20;
    ctx.fillStyle = "#f4f4f4";
    ctx.strokeStyle = "#9a9a9a";
    ctx.beginPath();
    ctx.roundRect(a.x, a.y, a.w, h, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#111111";
    ctx.font = `600 14px ${FONT_FAMILY}`;
    ctx.fillText("풀이", a.x + 12, a.y + 24);
    ctx.fillStyle = "#1f2328";
    ctx.font = `14px ${FONT_FAMILY}`;
    lines.forEach((l, i) => ctx.fillText(l, a.x + 12, a.y + 48 + i * 20));
    ctx.restore();
  }
  return canvas;
}

/* -------- 썸네일 (메모리 캐시) -------- */
const thumbCache = new Map<string, { key: number; url: string }>();
export async function pageThumbnail(page: Page): Promise<string> {
  const hit = thumbCache.get(page.id);
  const key = page.updatedAt + page.objects.length * 7 + page.template.length;
  if (hit && hit.key === key) return hit.url;
  const c = await renderPage(page, 0.15);
  const url = c.toDataURL("image/png");
  thumbCache.set(page.id, { key, url });
  return url;
}
