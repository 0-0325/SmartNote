import { useEffect, useState } from "react";
import { Pointer, Eraser, Hand, Highlighter, Lasso, PenLine, ScanText, Sparkles, Table2, Type, BookOpen } from "lucide-react";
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

// 이 도구들은 옵션 창(색·굵기·크기)을 버튼 탭으로 열고 닫는다:
// 처음 탭 = 도구 켜기, 켜진 상태에서 다시 탭 = 옵션 창 열기, 또 탭 = 닫기.
const TOGGLE_OPTION_TOOLS: Tool[] = ["pen", "highlighter", "eraser"];

const PEN_SIZES = [2, 4, 7];
const HL_SIZES = [14, 22, 32];
const ERASER_SIZES = [8, 14, 28];

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const penEraserHeld = useStore((s) => s.penEraserHeld);
  const penOnly = useStore((s) => s.settings.penOnly);
  const setSettings = useStore((s) => s.setSettings);
  const [optionsOpen, setOptionsOpen] = useState(false);

  // 단축키 등으로 도구가 바뀌면 옵션 창은 닫힌 상태로 시작
  useEffect(() => setOptionsOpen(false), [tool]);

  const onToolClick = (id: Tool) => {
    if (id === tool && TOGGLE_OPTION_TOOLS.includes(id)) setOptionsOpen((o) => !o);
    else setTool(id);
  };
  const showOptions = !TOGGLE_OPTION_TOOLS.includes(tool) || optionsOpen;

  return (
    <div className="toolbar float-ui" onPointerDown={(e) => e.stopPropagation()}>
      <div className="tool-group">
        {TOOLS.map((t) => {
          const active = penEraserHeld ? t.id === "eraser" : tool === t.id;
          const toggles = TOGGLE_OPTION_TOOLS.includes(t.id);
          return (
            <button
              key={t.id}
              className={`tool-btn ${active ? "active" : ""} ${penEraserHeld && t.id === "eraser" ? "temp" : ""} ${toggles ? "has-options" : ""} ${active && toggles && optionsOpen ? "options-open" : ""}`}
              onClick={() => onToolClick(t.id)}
              data-tip={active && toggles ? `${t.label} — 다시 누르면 옵션 ${optionsOpen ? "닫기" : "열기"}` : `${t.label} (${t.key})`}
              aria-expanded={toggles && tool === t.id ? optionsOpen : undefined}
            >
              {t.icon}
            </button>
          );
        })}
        <span className="divider" />
        <button className={`tool-btn convert ${tool === "convert" ? "active" : ""}`} onClick={() => setTool("convert")} data-tip="손글씨 → 텍스트: 글씨를 둘러싸세요 (C)">
          <ScanText size={18} />
          <span>텍스트 변환</span>
        </button>
        <button className={`tool-btn ai ${tool === "ai" ? "active" : ""}`} onClick={() => setTool("ai")} data-tip="풀이: 문제를 둘러싸면 답과 채점 (A)">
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
      {showOptions && <ToolOptions />}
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
