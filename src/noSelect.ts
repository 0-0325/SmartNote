/**
 * 터치·펜으로 앱 화면 글자가 선택되지 않게 하는 안전장치.
 *
 * CSS(user-select: none)로 대부분 막히지만, 안드로이드 WebView는 길게 누르기나
 * 펜을 끌며 누르기에서 선택을 시작하는 경우가 있다. 입력 칸·편집 중인 글이 아닌
 * 곳에서 선택이 시작되면 막고, 펜·손가락을 댈 때 남아 있는 선택을 걷어 낸다.
 */
function editable(node: EventTarget | Node | null): boolean {
  let el: Node | null = node as Node | null;
  if (el && el.nodeType !== 1) el = el.parentNode;
  if (!(el instanceof Element)) return false;
  if (el.closest("input, textarea, select, [contenteditable='true']")) return true;
  // 일부러 고를 수 있게 한 곳 (답 본문 등). 안쪽 요소는 계산값이 auto이므로 조상을 따라 올라가
  // 처음 만나는 text·all이면 고를 수 있고, none이면 고를 수 없다
  for (let cur: Element | null = el; cur; cur = cur.parentElement) {
    const us = getComputedStyle(cur).userSelect || (getComputedStyle(cur) as unknown as Record<string, string>).webkitUserSelect;
    if (us === "text" || us === "all" || us === "contain") return true;
    if (us === "none") return false;
  }
  return false;
}

export function installNoSelect() {
  document.addEventListener("selectstart", (e) => {
    if (!editable(e.target)) e.preventDefault();
  });
  // 길게 누를 때 뜨는 메뉴 (안드로이드 WebView)
  document.addEventListener("contextmenu", (e) => {
    const pe = e as PointerEvent;
    if (pe.pointerType && pe.pointerType !== "mouse" && !editable(e.target)) e.preventDefault();
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "mouse" || editable(e.target)) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && !editable(sel.anchorNode)) sel.removeAllRanges();
    },
    true,
  );
}
