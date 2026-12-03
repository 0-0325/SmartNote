import { loadSeedNotes } from "./seed";
import { useEffect } from "react";
import { useStore } from "./store";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { Toolbar } from "./components/Toolbar";
import { Canvas, isTyping } from "./components/Canvas";
import { MaterialsPanel, SettingsPanel, Toasts } from "./components/Panels";
import { viewApi } from "./viewport";
import { translateObj } from "./geometry";
import type { Tool } from "./types";
import { uid } from "./util";
import { cancelMagic } from "./magic";
import { cancelConversion } from "./handwriting";

const initialTheme = document.documentElement.dataset.theme;
const TOOL_KEYS: Record<string, Tool> = { p: "pen", h: "highlighter", e: "eraser", v: "select", t: "text", b: "table", a: "ai", c: "convert", m: "magic" };

export default function App() {
  const loaded = useStore((s) => s.loaded);
  const panel = useStore((s) => s.panel);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const theme = useStore((s) => s.settings.theme);

  useEffect(() => {
    void useStore.getState().init().then(loadSeedNotes);
  }, []);

  // 테마
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      // system: 호스트(claude.ai)가 준 data-theme 또는 OS 설정(CSS 미디어 쿼리)을 그대로 따름
      if (theme === "system") {
        if (initialTheme) document.documentElement.dataset.theme = initialTheme;
        else delete document.documentElement.dataset.theme;
      } else document.documentElement.dataset.theme = theme;
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  // 단축키
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const st = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const pid = st.activePageId;

      if (mod && k === "z") {
        e.preventDefault();
        e.shiftKey ? st.redo() : st.undo();
        return;
      }
      if (mod && e.key === "\\") {
        e.preventDefault();
        st.toggleSidebar();
        return;
      }
      if (mod && k === "y") {
        e.preventDefault();
        st.redo();
        return;
      }
      if (mod && (k === "=" || k === "+")) {
        e.preventDefault();
        viewApi.zoomBy(1.1);
        return;
      }
      if (mod && k === "-") {
        e.preventDefault();
        viewApi.zoomBy(1 / 1.1);
        return;
      }
      if (mod && k === "0") {
        e.preventDefault();
        viewApi.fitWidth();
        return;
      }
      if (!pid) return;
      const page = st.pages[pid];
      const sel = page.objects.filter((o) => st.selection.includes(o.id));

      // 복사/붙여넣기는 Canvas의 copy/paste 이벤트에서 처리
      if (mod && k === "d" && sel.length) {
        e.preventDefault();
        const copies = sel.map((o) => ({ ...translateObj(o, 24, 24), id: uid() }));
        st.updateObjects(pid, (objs) => [...objs, ...copies]);
        st.setSelection(copies.map((c) => c.id));
        return;
      }
      if (mod && k === "a" && st.tool === "select") {
        e.preventDefault();
        st.setSelection(page.objects.filter((o) => o.type !== "answer").map((o) => o.id));
        return;
      }
      if (mod) return;

      if ((e.key === "Delete" || e.key === "Backspace") && sel.length) {
        e.preventDefault();
        st.updateObjects(pid, (objs) => objs.filter((o) => !st.selection.includes(o.id)));
        st.setSelection([]);
        return;
      }
      if (e.key === "Escape") {
        if (st.conversion) cancelConversion();
        cancelMagic();
        st.setSelection([]);
        st.setPanel(null);
        return;
      }
      if (e.key === "[" || e.key === "]") {
        const d = e.key === "]" ? 1 : -1;
        if (st.tool === "pen" || st.tool === "highlighter") {
          const cur = st[st.tool].size;
          st.setToolStyle(st.tool, { size: Math.max(1, Math.min(48, cur + d * (st.tool === "pen" ? 1 : 4))) });
        } else if (st.tool === "eraser") st.setEraserSize(Math.max(4, Math.min(60, st.eraserSize + d * 4)));
        return;
      }
      if (e.key === "PageDown" || e.key === "PageUp") {
        const nb = st.notebooks.find((n) => n.id === page.notebookId)!;
        const i = nb.pageIds.indexOf(pid) + (e.key === "PageDown" ? 1 : -1);
        if (i >= 0 && i < nb.pageIds.length) st.openPage(nb.pageIds[i]);
        return;
      }
      if (TOOL_KEYS[k] && !e.altKey) st.setTool(TOOL_KEYS[k]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!loaded)
    return (
      <div className="boot">
        <div className="logo big" />
      </div>
    );

  return (
    <div className={`app ${sidebarOpen ? "" : "no-sidebar"}`}>
      <Sidebar />
      {/* 좁은 화면: 사이드바 바깥을 누르면 닫기 */}
      {sidebarOpen && <div className="sidebar-backdrop" onPointerDown={() => useStore.getState().toggleSidebar()} />}
      <main className="main">
        <TopBar />
        <div className="stage">
          <Canvas />
          <Toolbar />
        </div>
      </main>
      {panel === "materials" && <MaterialsPanel />}
      {panel === "settings" && <SettingsPanel />}
      <Toasts />
    </div>
  );
}
