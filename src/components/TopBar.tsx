import { useState } from "react";
import { BookOpen, Check, ChevronDown, Download, FileImage, FileText, ImagePlus, Loader2, Maximize2, Minus, Moon, PanelLeft, Plus, Redo2, RotateCcw, Settings, Sun, Undo2 } from "lucide-react";
import { useStore, activeNotebook, activePage, PAGE_H } from "../store";
import { objBBox } from "../geometry";
import { useView, viewApi } from "../viewport";
import type { Template } from "../types";
import { renderPage } from "../render";
import { modKey } from "../util";
import { getDownloads, isArtifact, isNative, isWebApp } from "../runtime";

const TEMPLATES: { id: Template; label: string }[] = [
  { id: "blank", label: "무지" },
  { id: "lined", label: "줄 노트" },
  { id: "grid", label: "모눈" },
  { id: "dot", label: "도트" },
];

export function TopBar() {
  const nb = useStore(activeNotebook);
  const page = useStore(activePage);
  const saveState = useStore((s) => s.saveState);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const canUndo = useStore((s) => (s.activePageId ? (s.history[s.activePageId]?.undo.length ?? 0) > 0 : false));
  const canRedo = useStore((s) => (s.activePageId ? (s.history[s.activePageId]?.redo.length ?? 0) > 0 : false));
  const zoom = useView((s) => s.zoom);
  const rot = useView((s) => s.rot);
  const theme = useStore((s) => s.settings.theme);
  const matCount = useStore((s) => s.materials.filter((m) => m.notebookId === s.activeNotebookId && m.enabled && m.status === "ready").length);
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const st = useStore.getState;

  // 실제로 적용된 테마 (명시 설정 → data-theme, system → 호스트 속성 또는 OS 설정)
  void theme;
  const attr = document.documentElement.dataset.theme;
  const isDark = attr ? attr === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;

  const exportPng = async () => {
    if (!page) return;
    setExportOpen(false);
    const c = await renderPage(page, 2);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
    if (blob) await saveFile(blob, `${nb?.title ?? "note"}-${page.title}.png`).catch((e: Error) => st().toast(e.message, "error"));
  };

  const exportPdf = async () => {
    if (!nb) return;
    setExportOpen(false);
    setBusy(true);
    try {
      const { jsPDF } = await import("jspdf");
      const pages = nb.pageIds.map((id) => st().pages[id]).filter(Boolean);
      let doc: InstanceType<typeof jsPDF> | null = null;
      const scale = 1.5;
      for (const p of pages) {
        const full = await renderPage(p, scale);
        // 아래로 이어진 쪽을 PDF 한 장씩으로 나눔 (내용 없는 마지막 빈 쪽은 생략)
        for (let top = 0; top < p.height; top += PAGE_H) {
          const h = Math.min(PAGE_H, p.height - top);
          const hasContent = p.objects.some((o) => {
            const b = objBBox(o);
            return b.y < top + h && b.y + b.h > top;
          });
          if (top > 0 && !hasContent) continue;
          const chunk = document.createElement("canvas");
          chunk.width = full.width;
          chunk.height = Math.round(h * scale);
          chunk.getContext("2d")!.drawImage(full, 0, Math.round(top * scale), full.width, chunk.height, 0, 0, full.width, chunk.height);
          const orient = p.width > h ? "l" : "p";
          if (!doc) doc = new jsPDF({ orientation: orient, unit: "px", format: [p.width, h], hotfixes: ["px_scaling"] });
          else doc.addPage([p.width, h], orient);
          doc.addImage(chunk.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, p.width, h);
        }
      }
      if (doc) await saveFile(doc.output("blob"), `${nb.title}.pdf`);
    } catch (e) {
      console.error(e);
      st().toast("PDF 내보내기에 실패했습니다.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <header className="topbar">
      <button className="icon-btn" title={`사이드바 ${sidebarOpen ? "숨기기" : "보이기"} (${modKey}+\\)`} onClick={() => st().toggleSidebar()}>
        <PanelLeft size={18} />
      </button>
      <div className="crumb">
        <span className="crumb-nb" style={{ "--c": nb?.color } as React.CSSProperties}>
          {nb?.title}
        </span>
        <span className="crumb-sep">/</span>
        <span className="crumb-page">{page?.title}</span>
        <span className={`save-state ${saveState}`}>
          {saveState === "saving" ? <Loader2 size={12} className="spin" /> : <Check size={12} />}
          {saveState === "saving" ? "저장 중" : "저장됨"}
        </span>
      </div>

      <div className="topbar-group">
        <button className="icon-btn" title={`실행 취소 (${modKey}+Z)`} disabled={!canUndo} onClick={() => st().undo()}>
          <Undo2 size={17} />
        </button>
        <button className="icon-btn" title={`다시 실행 (${modKey}+Shift+Z)`} disabled={!canRedo} onClick={() => st().redo()}>
          <Redo2 size={17} />
        </button>
      </div>

      <div className="topbar-group zoom">
        <button className="icon-btn" title="축소" onClick={() => viewApi.zoomBy(1 / 1.2)}>
          <Minus size={15} />
        </button>
        <button className="zoom-label" title="100%로" onClick={() => viewApi.setZoom(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <button className="icon-btn" title="확대" onClick={() => viewApi.zoomBy(1.2)}>
          <Plus size={15} />
        </button>
        <button className="icon-btn" title="폭에 맞추기" onClick={() => viewApi.fitWidth()}>
          <Maximize2 size={14} />
        </button>
        {rot !== 0 && (
          <button className="zoom-label rot-label" title="회전 원래대로" onClick={() => viewApi.resetRotation()}>
            <RotateCcw size={13} /> {Math.round((rot * 180) / Math.PI)}°
          </button>
        )}
      </div>

      <span className="spacer" />

      {page && (
        <div className="select-wrap" title="페이지 배경">
          <select value={page.template} onChange={(e) => st().setTemplate(page.id, e.target.value as Template)}>
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </div>
      )}

      <label className="icon-btn" title="이미지 삽입 (붙여넣기·끌어놓기도 가능)">
        <ImagePlus size={17} />
        <input
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) viewApi.insertImage(f);
            e.target.value = "";
          }}
        />
      </label>

      <button className={`btn soft ${matCount ? "accent" : ""}`} onClick={() => st().setPanel("materials")}>
        <BookOpen size={16} />
        <span className="hide-sm">강의자료</span>
        {matCount > 0 && <span className="badge">{matCount}</span>}
      </button>

      <div className="dropdown">
        <button className="btn soft" onClick={() => setExportOpen(!exportOpen)} disabled={busy}>
          {busy ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
          <span className="hide-sm">내보내기</span>
        </button>
        {exportOpen && (
          <div className="menu right" onMouseLeave={() => setExportOpen(false)}>
            <button onClick={exportPng}>
              <FileImage size={15} /> 현재 페이지 PNG
            </button>
            <button onClick={exportPdf}>
              <FileText size={15} /> 노트 전체 PDF
            </button>
          </div>
        )}
      </div>

      <button className="icon-btn" title="테마 전환" onClick={() => st().setSettings({ theme: isDark ? "light" : "dark" })}>
        {isDark ? <Sun size={17} /> : <Moon size={17} />}
      </button>
      <button className="icon-btn" title="설정" onClick={() => st().setPanel("settings")}>
        <Settings size={17} />
      </button>
    </header>
  );
}

/** 파일 저장: 아티팩트 안에서는 downloads 기능(보는 사람이 확인), 아니면 일반 다운로드 */
async function saveFile(data: Blob, name: string) {
  const filename = name.replace(/[\\/:*?"<>|]/g, "_");
  if (isNative) {
    // 안드로이드 앱: 임시 파일로 쓴 뒤 공유 시트(내 파일·드라이브 저장, 다른 앱으로 보내기)
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
    const base64 = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res((r.result as string).split(",")[1]);
      r.onerror = rej;
      r.readAsDataURL(data);
    });
    const { uri } = await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Cache });
    await Share.share({ title: filename, files: [uri] }).catch(() => {
      /* 사용자가 공유 창을 닫음 */
    });
    return;
  }
  if (isArtifact) {
    const dl = await getDownloads();
    if (!dl) throw new Error("이 화면에서는 파일을 저장할 수 없습니다.");
    try {
      await dl.save({ filename, data });
    } catch (e) {
      if ((e as { code?: string }).code === "declined") return;
      throw new Error("파일을 저장하지 못했습니다.");
    }
    return;
  }
  // iPad 홈 화면 웹앱: 공유 시트(파일에 저장, 다른 앱으로 보내기)가 가장 자연스러움
  if (isWebApp && typeof navigator.share === "function") {
    const file = new File([data], filename, { type: data.type || "application/octet-stream" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
      } catch {
        /* 사용자가 공유 창을 닫음 */
      }
      return;
    }
  }
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
