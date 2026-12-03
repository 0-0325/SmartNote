import { useEffect, useRef, useState } from "react";
import { GripHorizontal, GripVertical, Pointer, Eraser, Hand, Highlighter, Lasso, PenLine, ScanText, Sparkles, Table2, Type, BookOpen } from "lucide-react";
import { useStore, PEN_COLORS, HL_COLORS } from "../store";
import { TextSizeSelect } from "./TextSizeSelect";
import type { Dock, Tool } from "../types";

const TOOLS: { id: Tool; label: string; key: string; icon: React.ReactNode }[] = [
  { id: "pen", label: "펜", key: "P", icon: <PenLine size={19} /> },
  { id: "highlighter", label: "형광펜", key: "H", icon: <Highlighter size={19} /> },
  { id: "eraser", label: "지우개 (표 선을 지우면 셀 병합)", key: "E", icon: <Eraser size={19} /> },
  { id: "select", label: "올가미 선택", key: "V", icon: <Lasso size={19} /> },
  { id: "text", label: "텍스트", key: "T", icon: <Type size={19} /> },
  { id: "table", label: "표", key: "B", icon: <Table2 size={19} /> },
  { id: "hand", label: "화면 이동", key: "Space", icon: <Hand size={19} /> },
];

const PEN_SIZES = [2, 4, 7];
const HL_SIZES = [14, 22, 32];
const ERASER_SIZES = [8, 14, 28];

const CORNERS: Dock[] = ["tl", "tr", "bl", "br"];
const LONG_PRESS_MS = 420;
/** 꼭짓점으로 끌려가는 거리 (두 변에서 모두 이만큼 안쪽이면 꼭짓점). 작은 화면에서는 짧은 변의 22%까지 */
const CORNER_PULL = 150;
/** 길게 누르는 동안 이만큼 넘게 움직이면 옮기기가 아니라 다른 동작으로 본다. 손가락·펜은 떨림이 커서 넉넉히 */
const SLOP = { mouse: 6, touch: 12, pen: 10 } as Record<string, number>;
/** 손가락·펜으로 끄는 원은 손에 가려지지 않게 누른 자리보다 이만큼 위에 그린다 (붙을 자리는 누른 자리로 정함) */
const TOUCH_LIFT = 44;

/** 끄는 자리 → 붙을 곳. 꼭짓점 근처면 꼭짓점, 아니면 가장 가까운 모서리 */
export function snapDock(x: number, y: number, w: number, h: number): Dock {
  const pull = Math.min(CORNER_PULL, Math.min(w, h) * 0.22);
  const dl = x, dr = w - x, dt = y, db = h - y;
  const nearX = Math.min(dl, dr) < pull, nearY = Math.min(dt, db) < pull;
  if (nearX && nearY) return `${dt <= db ? "t" : "b"}${dl <= dr ? "l" : "r"}` as Dock;
  const m = Math.min(dl, dr, dt, db);
  return m === dt ? "top" : m === db ? "bottom" : m === dl ? "left" : "right";
}

const EXTRA_ICONS: Partial<Record<Tool, React.ReactNode>> = {
  convert: <ScanText size={19} />,
  ai: <Sparkles size={19} />,
};

type Drag = { x: number; y: number; snap: Dock; lift: boolean };

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const penEraserHeld = useStore((s) => s.penEraserHeld);
  const penOnly = useStore((s) => s.settings.penOnly);
  const dock = useStore((s) => s.settings.toolbarDock ?? "top");
  const setSettings = useStore((s) => s.setSettings);
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [cornerOpen, setCornerOpen] = useState(false);
  const corner = CORNERS.includes(dock);

  /**
   * 툴바(아무 버튼 위에서나)를 길게 누르면 원으로 접혀 손을 따라오고,
   * 놓은 곳 근처의 모서리(펼친 툴바)·꼭짓점(원)에 자석처럼 붙는다. 손잡이(⠿)는 누르고 끌면 바로 옮긴다.
   */
  const onPointerDownCapture = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (!e.isPrimary) return; // 두 번째 손가락은 무시
    const target = e.target as HTMLElement;
    if (target.closest("input, select, textarea, .grid-picker")) return;
    const stage = ref.current?.parentElement;
    if (!stage) return;
    const sx = e.clientX, sy = e.clientY, id = e.pointerId;
    const lift = e.pointerType !== "mouse";
    const slop = SLOP[e.pointerType] ?? 8;
    let active = false;
    const at = (cx: number, cy: number): Drag => {
      const r = stage.getBoundingClientRect();
      const x = Math.max(0, Math.min(r.width, cx - r.left)), y = Math.max(0, Math.min(r.height, cy - r.top));
      return { x, y, snap: snapDock(x, y, r.width, r.height), lift };
    };
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
    const onGrip = !!target.closest(".tool-grip");
    if (onGrip) e.preventDefault();
    const begin = () => {
      active = true;
      setCornerOpen(false);
      setDrag(at(sx, sy));
      // 길게 누르기로 남은 글자 선택은 걷어 낸다
      window.getSelection()?.removeAllRanges();
      navigator.vibrate?.(10);
    };
    const timer = onGrip ? 0 : window.setTimeout(begin, LONG_PRESS_MS);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (!active) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) <= (onGrip ? 3 : slop)) return;
        if (!onGrip) return cleanup();
        begin();
      }
      ev.preventDefault();
      setDrag(at(ev.clientX, ev.clientY));
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      cleanup();
      if (!active) return;
      // 끌기를 마친 손을 뗄 때 아래 버튼이 눌리지 않게
      const swallow = (ce: Event) => {
        ce.stopPropagation();
        ce.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 80);
      setDrag(null);
      // 손가락이 화면 밖으로 나가 취소되면(pointercancel) 제자리
      if (ev.type === "pointerup") setSettings({ toolbarDock: at(ev.clientX, ev.clientY).snap });
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  };

  // 꼭짓점 원을 눌러 펼친 도구 목록·옵션: 바깥을 누르면 닫힘
  useEffect(() => {
    if (!cornerOpen) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setCornerOpen(false);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [cornerOpen]);
  useEffect(() => setCornerOpen(false), [dock]);

  // 꼭짓점에서 펼친 목록은 도구를 골라도 닫지 않는다: 옆에 그 도구의 옵션(색·굵기·표 크기 등)이 보여야 하므로.
  // 바깥(캔버스)을 누르거나 원을 다시 누르면 닫힌다
  const pick = (t: Tool) => setTool(t);
  const currentIcon = TOOLS.find((t) => t.id === tool)?.icon ?? EXTRA_ICONS[tool] ?? <PenLine size={19} />;
  const shownDock: Dock = drag ? drag.snap : dock;
  const vertical = dock === "left" || dock === "right" || (corner && cornerOpen);
  // 안드로이드 WebView에서 길게 누를 때 뜨는 메뉴 막기
  const noMenu = (e: React.MouseEvent) => e.preventDefault();

  if (drag) {
    return (
      <>
        <div className={`dock-preview dock-${drag.snap}`} />
        <div ref={ref} className={`toolbar float-ui dragging ${drag.lift ? "lift" : ""}`} style={{ left: drag.x, top: drag.y, "--lift": `${TOUCH_LIFT}px` } as React.CSSProperties}>
          <div className="tool-orb">{currentIcon}</div>
        </div>
      </>
    );
  }

  const tools = (
    <div className={`tool-group ${vertical ? "vertical" : ""}`}>
      {!corner && (
        <span className="tool-grip" data-tip="끌어서 옮기기 (모서리·꼭짓점에 붙어요)" aria-label="도구 모음 옮기기">
          {vertical ? <GripHorizontal size={18} /> : <GripVertical size={18} />}
        </span>
      )}
      {TOOLS.map((t) => (
        <button key={t.id} className={`tool-btn ${(penEraserHeld ? t.id === "eraser" : tool === t.id) ? "active" : ""} ${penEraserHeld && t.id === "eraser" ? "temp" : ""}`} onClick={() => pick(t.id)} data-tip={`${t.label} (${t.key})`}>
          {t.icon}
        </button>
      ))}
      <span className="divider" />
      <button className={`tool-btn convert ${tool === "convert" ? "active" : ""}`} onClick={() => pick("convert")} data-tip="손글씨 → 텍스트: 글씨를 둘러싸세요 (C)">
        <ScanText size={18} />
        <span>텍스트 변환</span>
      </button>
      <button className={`tool-btn ai ${tool === "ai" ? "active" : ""}`} onClick={() => pick("ai")} data-tip="풀이: 문제를 둘러싸면 답과 채점 (A)">
        <Sparkles size={18} />
        <span>풀이</span>
      </button>
      <span className="divider" />
      <button
        className={`tool-btn pen-only ${penOnly ? "on" : ""}`}
        onClick={() => setSettings({ penOnly: !penOnly, penOnlyTouched: true })}
        data-tip={penOnly ? "펜 전용: 손가락은 이동·확대만 (켜짐)" : "펜 전용 꺼짐: 손가락으로도 필기"}
        aria-pressed={penOnly}
      >
        {penOnly ? <PenLine size={16} /> : <Pointer size={16} />}
        <span>{penOnly ? "펜 전용" : "손가락 필기"}</span>
      </button>
    </div>
  );

  return (
    <div
      ref={ref}
      className={`toolbar float-ui dock-${shownDock} ${corner ? "corner" : ""} ${vertical ? "vertical" : ""}`}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerDownCapture={onPointerDownCapture}
      onContextMenu={noMenu}
    >
      {corner ? (
        <>
          <button className={`tool-orb ${cornerOpen ? "open" : ""}`} onClick={() => setCornerOpen((v) => !v)} data-tip="도구 고르기 · 길게 눌러 옮기기" aria-expanded={cornerOpen}>
            {currentIcon}
          </button>
          {cornerOpen && (
            <div className="corner-panel">
              {tools}
              <ToolOptions />
            </div>
          )}
        </>
      ) : (
        <>
          {tools}
          <ToolOptions />
        </>
      )}
    </div>
  );
}

function ToolOptions() {
  const tool = useStore((s) => s.tool);
  const pen = useStore((s) => s.pen);
  const hl = useStore((s) => s.highlighter);
  const eraserSize = useStore((s) => s.eraserSize);
  const recent = useStore((s) => s.recentColors);
  const setToolStyle = useStore((s) => s.setToolStyle);
  const setEraserSize = useStore((s) => s.setEraserSize);

  if (tool === "pen" || tool === "highlighter" || tool === "text") {
    const key = tool === "highlighter" ? "highlighter" : "pen";
    const style = key === "pen" ? pen : hl;
    const palette = key === "pen" ? PEN_COLORS : HL_COLORS;
    const extra = key === "pen" ? recent.filter((c) => !palette.includes(c)).slice(0, 3) : [];
    return (
      <div className="tool-options">
        {[...palette, ...extra].map((c) => (
          <button key={c} className={`swatch ${style.color === c ? "active" : ""}`} style={{ "--c": c } as React.CSSProperties} onClick={() => setToolStyle(key, { color: c })} aria-label={`색상 ${c}`} />
        ))}
        <label className="swatch custom" data-tip="사용자 색상">
          <input type="color" value={style.color} onChange={(e) => setToolStyle(key, { color: e.target.value })} />
        </label>
        {tool === "text" && (
          <>
            <span className="divider" />
            <TextSizeSelect compact />
          </>
        )}
        {tool !== "text" && (
          <>
            <span className="divider" />
            {(key === "pen" ? PEN_SIZES : HL_SIZES).map((s) => (
              <button key={s} className={`size-btn ${style.size === s ? "active" : ""}`} onClick={() => setToolStyle(key, { size: s })} data-tip={`굵기 ${s}`}>
                <span style={{ width: Math.min(18, s * (key === "pen" ? 1.6 : 0.55)), height: Math.min(18, s * (key === "pen" ? 1.6 : 0.55)), background: key === "pen" ? style.color : style.color }} />
              </button>
            ))}
          </>
        )}
      </div>
    );
  }
  if (tool === "eraser")
    return (
      <div className="tool-options">
        <span className="hint">획 단위로 지워요 · 표의 선을 지우면 셀이 합쳐져요</span>
        <span className="divider" />
        {ERASER_SIZES.map((s) => (
          <button key={s} className={`size-btn ${eraserSize === s ? "active" : ""}`} onClick={() => setEraserSize(s)} data-tip={`크기 ${s}`}>
            <span className="ring" style={{ width: Math.min(20, s * 0.7), height: Math.min(20, s * 0.7) }} />
          </button>
        ))}
      </div>
    );
  if (tool === "table") return <TablePicker />;
  if (tool === "ai") return <AiHint />;
  if (tool === "convert")
    return (
      <div className="tool-options">
        <span className="hint convert">손글씨를 둘러싸면 컴퓨터 글자로 바꿔요 · 결과를 확인·수정한 뒤 적용</span>
        <span className="divider" />
        <TextSizeSelect compact />
      </div>
    );
  if (tool === "select")
    return (
      <div className="tool-options">
        <span className="hint">드래그로 둘러싸서 선택 · 표: 꼭짓점 드래그 = 비율 유지 크기 조절, 선 드래그 = 셀 크기, 테두리 클릭 = 삭제</span>
      </div>
    );
  return null;
}

function TablePicker() {
  const size = useStore((s) => s.tableSize);
  const setTableSize = useStore((s) => s.setTableSize);
  const [hover, setHover] = useState<{ rows: number; cols: number } | null>(null);
  const shown = hover ?? size;
  const N = 8;
  return (
    <div className="tool-options table-picker">
      <div className="grid-picker" onPointerLeave={() => setHover(null)}>
        {Array.from({ length: N * N }, (_, i) => {
          const r = Math.floor(i / N) + 1, c = (i % N) + 1;
          const on = r <= shown.rows && c <= shown.cols;
          return (
            <span
              key={i}
              className={on ? "on" : ""}
              onPointerEnter={() => setHover({ rows: r, cols: c })}
              onClick={() => setTableSize({ rows: r, cols: c })}
            />
          );
        })}
      </div>
      <div className="picker-label">
        <b>
          {shown.rows} × {shown.cols}
        </b>
        <span>크기를 고른 뒤 페이지를 클릭하세요</span>
        <span className="muted">점선 = 지운 선 (클릭해서 복원)</span>
      </div>
    </div>
  );
}

function AiHint() {
  const nbId = useStore((s) => s.activeNotebookId);
  const count = useStore((s) => s.materials.filter((m) => m.notebookId === nbId && m.enabled && m.status === "ready").length);
  const setPanel = useStore((s) => s.setPanel);
  return (
    <div className="tool-options">
      <span className="hint ai">문제(와 내 풀이)를 펜으로 둘러싸면 자동으로 풀고 채점해요</span>
      <span className="divider" />
      <button className={`chip ${count ? "on" : ""}`} onClick={() => setPanel("materials")}>
        <BookOpen size={14} /> 강의자료 {count ? `${count}개 참조` : "없음"}
      </button>
    </div>
  );
}
