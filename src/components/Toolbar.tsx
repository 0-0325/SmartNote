import { useEffect, useRef, useState } from "react";
import { GripHorizontal, GripVertical, Pointer, Eraser, Hand, Highlighter, Lasso, PenLine, ScanText, Sparkles, Table2, Type, BookOpen, Wand2, ImagePlus } from "lucide-react";
import { importMemoPhoto } from "../magic";
import { viewApi } from "../viewport";
import { useStore, PEN_COLORS, HL_COLORS } from "../store";
import { TextSizeSelect } from "./TextSizeSelect";
import type { Tool } from "../types";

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

/** 도구 모음 자리: 위·아래·왼쪽·오른쪽 모서리(펼친 툴바) 또는 네 꼭짓점(한 도구만 보이는 원) */
export type Dock = "top" | "bottom" | "left" | "right" | "tl" | "tr" | "bl" | "br";
const CORNERS: Dock[] = ["tl", "tr", "bl", "br"];
const LONG_PRESS_MS = 420;
/** 꼭짓점으로 끌려가는 거리 (두 변에서 모두 이만큼 안쪽이면 꼭짓점) */
const CORNER_PULL = 150;

/** 끄는 자리 → 붙을 곳. 꼭짓점 근처면 꼭짓점, 아니면 가장 가까운 모서리 */
export function snapDock(x: number, y: number, w: number, h: number): Dock {
  const dl = x, dr = w - x, dt = y, db = h - y;
  const nearX = Math.min(dl, dr) < CORNER_PULL, nearY = Math.min(dt, db) < CORNER_PULL;
  if (nearX && nearY) return `${dt <= db ? "t" : "b"}${dl <= dr ? "l" : "r"}` as Dock;
  const m = Math.min(dl, dr, dt, db);
  return m === dt ? "top" : m === db ? "bottom" : m === dl ? "left" : "right";
}

const EXTRA_ICONS: Partial<Record<Tool, React.ReactNode>> = {
  magic: <Wand2 size={19} />,
  convert: <ScanText size={19} />,
  ai: <Sparkles size={19} />,
};

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const penEraserHeld = useStore((s) => s.penEraserHeld);
  const penOnly = useStore((s) => s.settings.penOnly);
  const dock = useStore((s) => s.settings.toolbarDock ?? "top");
  const setSettings = useStore((s) => s.setSettings);
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; snap: Dock } | null>(null);
  const [cornerOpen, setCornerOpen] = useState(false);
  const corner = CORNERS.includes(dock);

  /** 툴바(아무 버튼 위에서나)를 길게 누르면 원으로 접혀 손에 붙고, 놓은 곳 근처의 모서리·꼭짓점에 자석처럼 붙는다 */
  const onPointerDownCapture = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement;
    if (target.closest("input, select, textarea, .grid-picker")) return;
    const stage = ref.current?.parentElement;
    if (!stage) return;
    const sx = e.clientX, sy = e.clientY, id = e.pointerId;
    let active = false;
    const at = (cx: number, cy: number) => {
      const r = stage.getBoundingClientRect();
      const x = Math.max(0, Math.min(r.width, cx - r.left)), y = Math.max(0, Math.min(r.height, cy - r.top));
      return { x, y, snap: snapDock(x, y, r.width, r.height) };
    };
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
    // 손잡이(⠿)는 누르고 끌면 바로, 그 밖은 길게 눌러야 옮긴다
    const onGrip = !!target.closest(".tool-grip");
    if (onGrip) e.preventDefault();
    const begin = () => {
      active = true;
      setCornerOpen(false);
      setDrag(at(sx, sy));
      navigator.vibrate?.(10);
    };
    const timer = onGrip ? 0 : window.setTimeout(begin, LONG_PRESS_MS);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (!active) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) <= (onGrip ? 3 : 6)) return;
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
      setTimeout(() => window.removeEventListener("click", swallow, true), 50);
      setDrag(null);
      if (ev.type === "pointerup") setSettings({ toolbarDock: at(ev.clientX, ev.clientY).snap });
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  };

  // 꼭짓점 원을 눌러 펼친 도구 목록: 바깥을 누르거나 도구를 고르면 닫힘
  useEffect(() => {
    if (!cornerOpen) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setCornerOpen(false);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [cornerOpen]);
  useEffect(() => setCornerOpen(false), [dock]);

  const pick = (t: Tool) => {
    setTool(t);
    if (corner) setCornerOpen(false);
  };
  const currentIcon = TOOLS.find((t) => t.id === tool)?.icon ?? EXTRA_ICONS[tool] ?? <PenLine size={19} />;
  const shownDock: Dock = drag ? drag.snap : dock;
  const vertical = dock === "left" || dock === "right" || (corner && cornerOpen);

  if (drag) {
    return (
      <>
        <div className={`dock-preview dock-${drag.snap}`} />
        <div ref={ref} className="toolbar float-ui dragging" style={{ left: drag.x, top: drag.y }}>
          <div className="tool-orb">{currentIcon}</div>
        </div>
      </>
    );
  }

  const tools = (
    <div className={`tool-group ${vertical ? "vertical" : ""}`}>
      {!corner && (
        <span className="tool-grip" data-tip="끌어서 옮기기 (모서리·꼭짓점에 붙어요)" aria-label="도구 모음 옮기기">
          {vertical ? <GripHorizontal size={16} /> : <GripVertical size={16} />}
        </span>
      )}
      {TOOLS.map((t) => (
        <button key={t.id} className={`tool-btn ${(penEraserHeld ? t.id === "eraser" : tool === t.id) ? "active" : ""} ${penEraserHeld && t.id === "eraser" ? "temp" : ""}`} onClick={() => pick(t.id)} data-tip={`${t.label} (${t.key})`}>
          {t.icon}
        </button>
      ))}
      <button className={`tool-btn magic ${tool === "magic" ? "active" : ""}`} onClick={() => pick("magic")} data-tip="Magic Pen: 고칠 곳을 두르고 원하는 걸 쓰세요 (M)">
        <Wand2 size={18} />
        <span>Magic Pen</span>
      </button>
      <ImportMemo />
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
      data-tip-hint="길게 눌러 옮기기"
    >
      {corner ? (
        <>
          <button className={`tool-orb ${cornerOpen ? "open" : ""}`} onClick={() => setCornerOpen((v) => !v)} data-tip="도구 고르기 · 길게 눌러 옮기기" aria-expanded={cornerOpen}>
            {currentIcon}
          </button>
          {cornerOpen && tools}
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
  if (tool === "magic")
    return (
      <div className="tool-options">
        <span className="hint magic">① 고칠 곳을 두르면 무지개로 빛나요 ② 원하는 걸 키보드로 입력하거나 옆에 펜·마우스로 쓰세요 (예: 글로, 원으로, 개조식으로 정렬) ③ Enter 또는 잠시 멈추면 Claude가 고쳐요</span>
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

/** 메모 사진(iPad·종이) → 이 페이지에 누끼·텍스트·화살표 객체로 */
function ImportMemo() {
  const ref = useRef<HTMLInputElement>(null);
  const pageId = useStore((s) => s.activePageId);
  return (
    <>
      <button className="tool-btn" onClick={() => ref.current?.click()} data-tip="메모 사진 가져오기: 도형·그림은 누끼, 글은 텍스트로">
        <ImagePlus size={18} />
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f || !pageId) return;
          // 지금 보이는 화면의 왼쪽 위 근처에 놓는다 (툴바 아래)
          const v = viewApi.visibleRect();
          void importMemoPhoto(pageId, f, v ? { x: Math.max(20, v.x + 40), y: Math.max(20, v.y + 120) } : { x: 40, y: 40 });
        }}
      />
    </>
  );
}
