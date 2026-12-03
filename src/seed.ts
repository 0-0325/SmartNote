/**
 * 미리 넣어 둘 노트 (아티팩트를 게시할 때만 곁에 두는 seed.json).
 * 저장소에는 올리지 않는다: 사람의 메모라 공개 저장소에 두지 않고, 게시한 아티팩트(비공개)에만 싣는다.
 *
 * seed.json: { notes: [{ id, notebook, title, template?, height?, objects: NoteObj[] }] }
 * 처음 한 번만 넣는다 (id를 localStorage에 기억하고, 같은 제목의 페이지가 이미 있으면 건너뜀).
 */
import { useStore } from "./store";
import type { NoteObj, Template } from "./types";

interface SeedNote {
  id: string;
  notebook: string;
  title: string;
  template?: Template;
  height?: number;
  objects: NoteObj[];
}

const KEY = "smartnote:seeded";

function seenIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

function remember(id: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...seenIds(), id])]));
  } catch {
    /* 저장소를 못 쓰면 제목으로만 거른다 */
  }
}

let started = false;

export async function loadSeedNotes() {
  if (started) return;
  started = true;
  let notes: SeedNote[] = [];
  try {
    const r = await fetch("./seed.json", { cache: "no-store" });
    if (!r.ok) return;
    notes = ((await r.json()) as { notes?: SeedNote[] }).notes ?? [];
  } catch {
    return;
  }
  const done = seenIds();
  let firstPage: string | null = null;
  for (const n of notes) {
    if (done.includes(n.id)) continue;
    const st = useStore.getState();
    let nb = st.notebooks.find((b) => b.title === n.notebook);
    if (nb && nb.pageIds.some((pid) => st.pages[pid]?.title === n.title)) {
      remember(n.id);
      continue;
    }
    let pageId: string;
    if (!nb) {
      st.createNotebook(n.notebook);
      nb = useStore.getState().notebooks.find((b) => b.title === n.notebook)!;
      pageId = nb.pageIds[0];
    } else {
      pageId = st.addPage(nb.id);
    }
    const s = useStore.getState();
    s.renamePage(pageId, n.title);
    s.setTemplate(pageId, n.template ?? "blank");
    while ((n.height ?? 0) > useStore.getState().pages[pageId].height) useStore.getState().extendPage(pageId);
    s.updateObjects(pageId, () => n.objects, false);
    firstPage ??= pageId;
    remember(n.id);
  }
  if (firstPage) {
    const s = useStore.getState();
    const nbId = s.pages[firstPage].notebookId;
    s.openNotebook(nbId);
    s.openPage(firstPage);
    s.toast("종이 메모를 '아이디어 노트'에 넣어 두었어요.", "success");
  }
}
