import { useRef, useState } from "react";
import { Pencil, Eraser, GripVertical, ChevronUp, ChevronDown, ChevronRight, Hand, Highlighter, Lasso, PenLine, ScanText, Sparkles, Table2, Type, BookOpen, Shapes, Sticker, X, Wand2, Square, Circle, Triangle, Diamond, Minus, MoveRight, StickyNote } from "lucide-react";
import { useStore, PEN_COLORS, PENCIL_COLORS, HL_COLORS } from "../store";
import { NOTE_COLORS, SHAPE_LABELS } from "../shapes";
import { strokeOpacity, strokePath } from "../geometry";
import type { ShapeTool, StickerDef } from "../types";
import { TextSizeSelect } from "./TextSizeSelect";
import type { Tool } from "../types";

const TOOLS: { id: Tool; label: string; key: string; icon: React.ReactNode }[] = [
  { id: "pen", label: "펜", key: "P", icon: <PenLine size={19} /> },
  { id: "pencil", label: "연필 (눕히면 음영)", key: "N", icon: <Pencil size={19} /> },
  { id: "highlighter", label: "형광펜", key: "H", icon: <Highlighter size={19} /> },
  { id: "eraser", label: "지우개 (표 선을 지우면 셀 병합)", key: "E", icon: <Eraser size={19} /> },
  { id: "select", label: "올가미 선택", key: "V", icon: <Lasso size={19} /> },
  { id: "text", label: "텍스트", key: "T", icon: <Type size={19} /> },
  { id: "table", label: "표", key: "B", icon: <Table2 size={19} /> },
  { id: "shape", label: "도형·화살표·포스트잇", key: "S", icon: <Shapes size={19} /> },
  { id: "sticker", label: "스티커", key: "K", icon: <Sticker size={19} /> },
  { id: "hand", label: "화면 이동", key: "Space", icon: <Hand size={19} /> },
];

const PEN_SIZES = [2, 4, 7];
const PENCIL_SIZES = [1.5, 2.5, 4];
const HL_SIZES = [14, 22, 32];
const ERASER_SIZES = [8, 14, 28];

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const penEraserHeld = useStore((s) => s.penEraserHeld);
  const dock = useStore((s) => s.settings.toolbarDock);
  const collapsed = useStore((s) => s.settings.toolbarCollapsed);
  const setSettings = useStore((s) => s.setSettings);
  const ref = useRef<HTMLDivElement>(null);
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const [hoverDock, setHoverDock] = useState<Dock | null>(null);

  /** 손잡이를 끌어 위·오른쪽·아래 중 가까운 곳에 붙이기 (펜·손가락·마우스) */
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const stage = ref.current?.parentElement;
    if (!stage) return;
    const handle = e.currentTarget as HTMLElement;
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* 무시 */
    }
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    const pick = (x: number, y: number): Dock => {
      const r = stage.getBoundingClientRect();
      const dTop = y - r.top, dBottom = r.bottom - y, dRight = r.right - x;
      return dRight < Math.min(dTop, dBottom) ? "right" : dTop <= dBottom ? "top" : "bottom";
    };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      moved = true;
      const r = stage.getBoundingClientRect();
      setDragAt({ x: ev.clientX - r.left, y: ev.clientY - r.top });
      setHoverDock(pick(ev.clientX, ev.clientY));
    };
    const up = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      setDragAt(null);
      setHoverDock(null);
      if (moved && ev.type === "pointerup") setSettings({ toolbarDock: pick(ev.clientX, ev.clientY) });
      else if (!moved && ev.type === "pointerup") setSettings({ toolbarCollapsed: !useStore.getState().settings.toolbarCollapsed });
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };

  const current = TOOLS.find((t) => t.id === tool);
  const style: React.CSSProperties | undefined = dragAt ? { left: dragAt.x, top: dragAt.y, right: "auto", bottom: "auto", transform: "translate(-50%, -50%)" } : undefined;

  return (
    <>
      {hoverDock && <div className={`dock-preview dock-${hoverDock}`} />}
      <div
        ref={ref}
        className={`toolbar float-ui dock-${dock} ${collapsed ? "collapsed" : ""} ${dragAt ? "dragging" : ""}`}
        style={style}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="tool-group">
          <button className="tool-grip" onPointerDown={startDrag} data-tip="끌어서 위·오른쪽·아래로 옮기기 · 누르면 접기/펼치기" aria-label="도구 모음 옮기기·접기">
            <GripVertical size={16} />
          </button>
          {collapsed ? (
            current && (
              <button className="tool-btn active" onClick={() => setSettings({ toolbarCollapsed: false })} data-tip="도구 모음 펼치기">
                {current.icon}
              </button>
            )
          ) : (
            <>
              {TOOLS.map((t) => (
                <button key={t.id} className={`tool-btn ${(penEraserHeld ? t.id === "eraser" : tool === t.id) ? "active" : ""} ${penEraserHeld && t.id === "eraser" ? "temp" : ""}`} onClick={() => setTool(t.id)} data-tip={`${t.label} (${t.key})`}>
                  {t.icon}
                </button>
              ))}
              <span className="divider" />
              <button className={`tool-btn convert ${tool === "convert" ? "active" : ""}`} onClick={() => setTool("convert")} data-tip="손글씨 → 텍스트: 글씨를 둘러싸세요 (C)">
                <ScanText size={18} />
                <span>텍스트 변환</span>
              </button>
              <button className={`tool-btn ai ${tool === "ai" ? "active" : ""}`} onClick={() => setTool("ai")} data-tip="풀이: 문제를 둘러싸면 답과 채점 (A)">
                <Sparkles size={18} />
                <span>풀이</span>
              </button>
              <button className="tool-btn fold" onClick={() => setSettings({ toolbarCollapsed: true })} data-tip="도구 모음 접기" aria-label="도구 모음 접기">
                {dock === "right" ? <ChevronRight size={17} /> : dock === "bottom" ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
              </button>
            </>
          )}
        </div>
        {!collapsed && <ToolOptions />}
      </div>
    </>
  );
}

type Dock = "top" | "right" | "bottom";

function ToolOptions() {
  const tool = useStore((s) => s.tool);
  const pen = useStore((s) => s.pen);
  const pencil = useStore((s) => s.pencil);
  const hl = useStore((s) => s.highlighter);
  const eraserSize = useStore((s) => s.eraserSize);
  const recent = useStore((s) => s.recentColors);
  const setToolStyle = useStore((s) => s.setToolStyle);
  const setEraserSize = useStore((s) => s.setEraserSize);

  if (tool === "shape") return <ShapeOptions />;
  if (tool === "sticker") return <StickerTray />;
  if (tool === "pen" || tool === "pencil" || tool === "highlighter" || tool === "text") {
    const key = tool === "highlighter" ? "highlighter" : tool === "pencil" ? "pencil" : "pen";
    const style = key === "pen" ? pen : key === "pencil" ? pencil : hl;
    const palette = key === "pencil" ? PENCIL_COLORS : key === "pen" ? PEN_COLORS : HL_COLORS;
    const extra = key !== "highlighter" ? recent.filter((c) => !palette.includes(c)).slice(0, 3) : [];
    const sizes = key === "pen" ? PEN_SIZES : key === "pencil" ? PENCIL_SIZES : HL_SIZES;
    const dot = (sz: number) => Math.min(18, sz * (key === "pen" ? 1.6 : key === "pencil" ? 2.4 : 0.55));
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
        {tool === "pen" && <span className="hint compact">끝에서 펜을 잠깐 멈추면 도형으로</span>}
        {tool === "pencil" && <span className="hint compact">세게 누르면 진하게 · 펜을 눕히면 넓게 음영</span>}
        {tool !== "text" && (
          <>
            <span className="divider" />
            {sizes.map((s) => (
              <button key={s} className={`size-btn ${style.size === s ? "active" : ""}`} onClick={() => setToolStyle(key, { size: s })} data-tip={`굵기 ${s}`}>
                <span style={{ width: dot(s), height: dot(s), background: style.color }} />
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

const SHAPE_ICONS: Record<ShapeTool, React.ReactNode> = {
  auto: <Wand2 size={17} />,
  rect: <Square size={17} />,
  ellipse: <Circle size={17} />,
  triangle: <Triangle size={17} />,
  diamond: <Diamond size={17} />,
  line: <Minus size={17} />,
  arrow: <MoveRight size={17} />,
  note: <StickyNote size={17} />,
};

function ShapeOptions() {
  const shapeTool = useStore((s) => s.shapeTool);
  const setShapeTool = useStore((s) => s.setShapeTool);
  const pen = useStore((s) => s.pen);
  const setToolStyle = useStore((s) => s.setToolStyle);
  const noteColor = useStore((s) => s.noteColor);
  const setNoteColor = useStore((s) => s.setNoteColor);
  return (
    <div className="tool-options">
      {(Object.keys(SHAPE_ICONS) as ShapeTool[]).map((k) => (
        <button key={k} className={`size-btn shape-pick ${shapeTool === k ? "active" : ""}`} onClick={() => setShapeTool(k)} data-tip={SHAPE_LABELS[k]}>
          {SHAPE_ICONS[k]}
        </button>
      ))}
      <span className="divider" />
      {shapeTool === "note"
        ? NOTE_COLORS.map((c) => (
            <button key={c} className={`swatch ${noteColor === c ? "active" : ""}`} style={{ "--c": c } as React.CSSProperties} onClick={() => setNoteColor(c)} aria-label={`포스트잇 색 ${c}`} />
          ))
        : PEN_COLORS.map((c) => (
            <button key={c} className={`swatch ${pen.color === c ? "active" : ""}`} style={{ "--c": c } as React.CSSProperties} onClick={() => setToolStyle("pen", { color: c })} aria-label={`색상 ${c}`} />
          ))}
      <span className="divider" />
      <span className="hint">
        {shapeTool === "auto"
          ? "손으로 그리면 선·화살표·사각형·원·삼각형·마름모로 바뀌어요 · 선 끝에 V를 그리면 화살표"
          : shapeTool === "note"
            ? "탭하면 포스트잇, 끌면 원하는 크기 · 위에 쓴 필기는 함께 움직여요"
            : "끌어서 그리기 · Shift = 정사각형/수평선"}
      </span>
    </div>
  );
}

function StickerThumb({ d }: { d: StickerDef }) {
  return (
    <svg viewBox={`0 0 ${d.srcW} ${d.srcH}`} className="sticker-thumb">
      {d.strokes.map((s) => (
        <path key={s.id} d={strokePath(s)} fill={s.color} opacity={strokeOpacity(s)} />
      ))}
    </svg>
  );
}

function StickerTray() {
  const stickers = useStore((s) => s.stickers);
  const active = useStore((s) => s.activeStickerId);
  const setActive = useStore((s) => s.setActiveSticker);
  const remove = useStore((s) => s.removeStickerDef);
  if (!stickers.length)
    return (
      <div className="tool-options">
        <span className="hint">보관함이 비어 있어요 · 그림을 올가미(V)로 감싼 뒤 "스티커로"를 누르면 여기 모여요</span>
      </div>
    );
  return (
    <div className="tool-options sticker-tray">
      {stickers.map((d) => (
        <div key={d.id} className={`sticker-item ${active === d.id ? "active" : ""}`}>
          <button onClick={() => setActive(d.id)} aria-label="이 스티커 고르기">
            <StickerThumb d={d} />
          </button>
          <button className="sticker-del" onClick={() => remove(d.id)} aria-label="보관함에서 삭제">
            <X size={11} />
          </button>
        </div>
      ))}
      <span className="divider" />
      <span className="hint">고른 뒤 페이지를 탭하면 붙어요</span>
    </div>
  );
}
