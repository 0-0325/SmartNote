import { useEffect, useRef } from "react";
import { Loader2, Wand2, X } from "lucide-react";
import { cancelMagic, redoLoop, runMagic, setTyped, useMagic, type XY } from "../magic";
import { bboxOfPoints } from "../geometry";

/** 점들 → 부드러운 곡선 (중점을 잇는 2차 곡선) */
function smooth(pts: XY[], close: boolean) {
  if (!pts.length) return "";
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q${pts[i][0]} ${pts[i][1]} ${mx} ${my}`;
  }
  if (pts.length > 1) d += ` L${pts[pts.length - 1][0]} ${pts[pts.length - 1][1]}`;
  return close ? d + " Z" : d;
}

const NO_INK: XY[][] = [];

/** 연속 무지개 스펙트럼 (빨강 → 보라 → 다시 빨강, 끊김 없이) */
const SPECTRUM = ["#ff2d55", "#ff9500", "#ffd60a", "#34c759", "#00c7be", "#0a84ff", "#5e5ce6", "#bf5af2", "#ff2d55"];

function Gradient({ id, box }: { id: string; box?: { x: number; y: number; w: number; h: number } }) {
  const units = box ? { gradientUnits: "userSpaceOnUse" as const, x1: box.x, y1: box.y, x2: box.x + box.w, y2: box.y + box.h } : { x1: 0, y1: 0, x2: 1, y2: 1 };
  const c = box ? `${box.x + box.w / 2} ${box.y + box.h / 2}` : "0.5 0.5";
  return (
    <linearGradient id={id} {...units} spreadMethod="reflect">
      {SPECTRUM.map((col, i) => (
        <stop key={i} offset={i / (SPECTRUM.length - 1)} stopColor={col} />
      ))}
      <animateTransform attributeName="gradientTransform" type="rotate" from={`0 ${c}`} to={`360 ${c}`} dur="2.6s" repeatCount="indefinite" />
    </linearGradient>
  );
}

/** 오버레이 SVG 안: 두른 선과 지시 손글씨, 쓰는 중인 획 */
export function MagicOverlay({ pageId, liveRef }: { pageId: string; liveRef: React.RefObject<SVGGElement> }) {
  const loop = useMagic((s) => (s.pageId === pageId ? s.loop : null));
  const ink = useMagic((s) => (s.pageId === pageId ? s.ink : NO_INK));
  const busy = useMagic((s) => s.busy);
  const box = loop ? bboxOfPoints(loop) : undefined;
  return (
    <g className={`magic ${busy ? "busy" : ""}`}>
      <defs>
        <Gradient id="mp-live" />
        {box && <Gradient id="mp-loop" box={box} />}
        <filter id="mp-blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      {loop && (
        <>
          <path className="mp-veil" d={smooth(loop, true)} />
          <path className="mp-glow" d={smooth(loop, true)} stroke="url(#mp-loop)" filter="url(#mp-blur)" />
          <path className="mp-line" d={smooth(loop, true)} stroke="url(#mp-loop)" />
        </>
      )}
      {ink.map((s, i) => (
        <g key={i}>
          <path className="mp-glow ink" d={smooth(s, false)} stroke={box ? "url(#mp-loop)" : "url(#mp-live)"} filter="url(#mp-blur)" />
          <path className="mp-line ink" d={smooth(s, false)} stroke={box ? "url(#mp-loop)" : "url(#mp-live)"} />
        </g>
      ))}
      <g ref={liveRef}>
        <path className="mp-glow ink" stroke={box ? "url(#mp-loop)" : "url(#mp-live)"} filter="url(#mp-blur)" />
        <path className={`mp-line ${loop ? "ink" : ""}`} stroke={box ? "url(#mp-loop)" : "url(#mp-live)"} />
      </g>
    </g>
  );
}

const PANEL_W = 280;

/** 두른 자리 옆의 작은 패널: 상태, 키보드 지시, 실행·다시 두르기·취소 */
export function MagicPanel({ pageId, pageWidth, pageHeight }: { pageId: string; pageWidth: number; pageHeight: number }) {
  const m = useMagic();
  const ref = useRef<HTMLInputElement>(null);
  const hasLoop = !!m.loop && m.pageId === pageId;
  useEffect(() => {
    // 마우스로 쓰는 경우가 많아 두르자마자 키보드 입력 칸에 커서를 둔다 (펜으로 써도 된다)
    if (hasLoop) requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }));
  }, [hasLoop]);
  useEffect(() => {
    if (!m.loop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelMagic();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [m.loop]);
  if (!m.loop || m.pageId !== pageId) return null;
  const b = bboxOfPoints(m.loop);
  // 오른쪽은 지시를 쓸 자리로 비워 두고, 두른 곳 아래(공간이 없으면 위)에 둔다
  const left = Math.max(8, Math.min(b.x, pageWidth - PANEL_W - 8));
  const below = b.y + b.h + 14;
  const style: React.CSSProperties = below + 170 < pageHeight ? { left, top: below, width: PANEL_W } : { left, top: Math.max(8, b.y - 14), width: PANEL_W, transform: "translateY(-100%)" };
  const hint = m.busy
    ? "Claude가 지시를 읽고 고치는 중이에요"
    : m.ink.length
      ? "다 쓰고 잠시 멈추면 바로 고쳐요"
      : "원하는 것을 입력하거나 옆에 써 주세요. 비워 두고 정리를 누르면 깔끔하게 정리해요";
  return (
    <div className="magic-panel float-ui" style={style} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      <div className="magic-head">
        <Wand2 size={15} />
        <b>Magic Pen</b>
        {m.busy && <Loader2 size={13} className="spin" />}
        <span className="spacer" />
        <button className="icon-btn sm" title="취소 (Esc)" onClick={cancelMagic}>
          <X size={15} />
        </button>
      </div>
      <p className="magic-hint">{hint}</p>
      <input
        ref={ref}
        className="magic-typed"
        placeholder="키보드로 써도 돼요 (예: 글로, 개조식으로 정렬)"
        value={m.typed}
        disabled={m.busy}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            void runMagic();
          }
          if (e.key === "Escape") cancelMagic();
        }}
      />
      <div className="magic-actions">
        <button className="btn soft" disabled={m.busy} onClick={redoLoop}>
          다시 두르기
        </button>
        <span className="spacer" />
        <button className="btn primary magic-run" disabled={m.busy} onClick={() => void runMagic()}>
          {m.ink.length || m.typed.trim() ? "실행" : "정리"}
        </button>
      </div>
    </div>
  );
}
