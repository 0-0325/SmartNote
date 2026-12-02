/**
 * 씬 그래프 → SVG. 저장한 객체만으로 메모를 다시 그릴 수 있는지 확인하는 렌더러.
 *   mode "clean": 도형은 매끈하게, 글은 타이핑 글자로 (Figma처럼 편집하는 화면)
 *   mode "ink":   글과 도형도 원래 손글씨 획으로 (원본 느낌 그대로)
 * 서버·브라우저 양쪽에서 쓴다.
 */
import type { SceneDoc, SceneObject, Vec2 } from "./scene.js";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => String(Math.round(v * 10) / 10);

function arrowHead(tip: Vec2, from: Vec2, size: number, color: string, w: number): string {
  const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const p = (da: number): Vec2 => [tip[0] - size * Math.cos(a + da), tip[1] - size * Math.sin(a + da)];
  const [l, r] = [p(0.45), p(-0.45)];
  return `<path d="M${n(l[0])} ${n(l[1])}L${n(tip[0])} ${n(tip[1])}L${n(r[0])} ${n(r[1])}" fill="none" stroke="${color}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function renderObject(o: SceneObject, mode: "clean" | "ink"): string {
  const stroke = `stroke="${o.color}" stroke-width="${n(o.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
  const tag = `data-id="${esc(o.id)}" data-type="${o.type}"`;
  switch (o.type) {
    case "text": {
      if (mode === "ink" && o.ink) return `<path ${tag} d="${o.ink}" ${stroke}/>`;
      const lines = o.text.split("\n");
      const lh = o.bbox.h / lines.length;
      const cx = o.bbox.x + o.bbox.w / 2;
      return `<text ${tag} x="${n(cx)}" fill="${o.color}" font-size="${n(o.fontSize)}" text-anchor="middle" font-family="'Nanum Pen Script','Gaegu',system-ui,sans-serif">${lines
        .map((l, i) => `<tspan x="${n(cx)}" y="${n(o.bbox.y + lh * (i + 0.5))}" dominant-baseline="central">${esc(l)}</tspan>`)
        .join("")}</text>`;
    }
    case "shape": {
      if (mode === "ink" && o.ink) return `<path ${tag} d="${o.ink}" ${stroke}/>`;
      const g = o.geometry;
      if ("cx" in g) return `<ellipse ${tag} cx="${n(g.cx)}" cy="${n(g.cy)}" rx="${n(g.rx)}" ry="${n(g.ry)}" ${stroke}/>`;
      return `<polygon ${tag} points="${g.points.map(([x, y]) => `${n(x)},${n(y)}`).join(" ")}" ${stroke}/>`;
    }
    case "connector": {
      // ink 모드: 저장한 원래 획 그대로 (손으로 그은 간격·흔들림·화살표 모양 보존)
      if (mode === "ink" && o.ink) return `<path ${tag} d="${o.ink}" ${stroke}/>`;
      const [a, b] = [o.from.point, o.to.point];
      let body: string;
      if (o.style === "double") {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const off = (o.gap + o.strokeWidth) / 2;
        const ox = (-(b[1] - a[1]) / len) * off, oy = ((b[0] - a[0]) / len) * off;
        body = [1, -1]
          .map((s) => `<line x1="${n(a[0] + s * ox)}" y1="${n(a[1] + s * oy)}" x2="${n(b[0] + s * ox)}" y2="${n(b[1] + s * oy)}"/>`)
          .join("");
      } else {
        body = `<line x1="${n(a[0])}" y1="${n(a[1])}" x2="${n(b[0])}" y2="${n(b[1])}"${o.style === "dashed" ? ' stroke-dasharray="8 6"' : ""}/>`;
      }
      const heads =
        (o.arrowheads.end ? arrowHead(b, a, 12, o.color, o.strokeWidth) : "") +
        (o.arrowheads.start ? arrowHead(a, b, 12, o.color, o.strokeWidth) : "");
      return `<g ${tag} ${stroke}>${body}${heads}</g>`;
    }
    case "path":
      return `<path ${tag} d="${o.d}" ${stroke}/>`;
    case "sticker":
      return `<image ${tag} href="${o.image}" x="${n(o.bbox.x)}" y="${n(o.bbox.y)}" width="${n(o.bbox.w)}" height="${n(o.bbox.h)}"><title>${esc(o.caption)}</title></image>`;
  }
}

export function sceneToSvg(doc: SceneDoc, opts: { mode?: "clean" | "ink"; boxes?: boolean } = {}): string {
  const mode = opts.mode ?? "clean";
  const { width: W, height: H } = doc.source;
  const body = doc.objects.map((o) => renderObject(o, mode)).join("\n  ");
  const boxes = opts.boxes
    ? doc.objects
        .map(
          (o) =>
            `<g class="box"><rect x="${n(o.bbox.x)}" y="${n(o.bbox.y)}" width="${n(o.bbox.w)}" height="${n(o.bbox.h)}" fill="none" stroke="#1e88e5" stroke-dasharray="4 3"/><text x="${n(o.bbox.x)}" y="${n(o.bbox.y - 3)}" font-size="11" fill="#1e88e5" font-family="monospace">${esc(o.id)} ${o.type}</text></g>`,
        )
        .join("\n  ")
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="#fff"/>
  ${body}
  ${boxes}
</svg>`;
}
