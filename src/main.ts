import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open, save, message } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { EditorState } from "@codemirror/state";
import { createEditor, topLine } from "./editor";
import { renderMarkdown, syncPreviewTo } from "./preview";
import "./styles.css";

type Mode = "editor" | "split" | "preview";

interface Tab {
  id: number;
  path: string | null;
  savedText: string;
  dirty: boolean;
  /** Editor state while the tab is in the background (the live one is in the view). */
  state: EditorState;
  editorScroll: number;
  /** "Sin título N" number for unsaved tabs. */
  untitled: number;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const workspace = $("#workspace");
const previewPane = $("#preview-pane");
const preview = $("#preview");
const divider = $("#divider");
const tabsEl = $("#tabs");
const filePathEl = $("#file-path");
const statsEl = $("#stats");

const appWindow = getCurrentWindow();
const MD_EXT = /\.(md|markdown|mdown|txt)$/i;
const MD_FILTERS = [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "txt"] }];

let tabs: Tab[] = [];
let active!: Tab;
let nextId = 1;
let lastEditorLine = 0;

// ---------- Editor & preview ----------

let renderTimer: number | undefined;
function renderPreview(text: string, immediate = false) {
  clearTimeout(renderTimer);
  const run = () => {
    preview.innerHTML = renderMarkdown(text);
    syncPreviewTo(previewPane, lastEditorLine);
  };
  if (immediate) run();
  else renderTimer = window.setTimeout(run, text.length > 50_000 ? 150 : 30);
}

function updateStats(text: string) {
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  statsEl.textContent = `${words.toLocaleString("es")} palabras · ${text.length.toLocaleString("es")} caracteres`;
}

const editor = createEditor(
  $("#editor-pane"),
  (text) => {
    renderPreview(text);
    updateStats(text);
    const dirty = text !== active.savedText;
    if (dirty !== active.dirty) {
      active.dirty = dirty;
      renderTabs();
      refreshTitle();
    }
  },
  (line) => {
    lastEditorLine = line;
    syncPreviewTo(previewPane, line);
  },
);
const view = editor.view;

const tabText = (tab: Tab) => (tab === active ? view.state : tab.state).doc.toString();

// ---------- Tabs ----------

const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase(); // Windows paths
const tabName = (tab: Tab) =>
  tab.path ? baseName(tab.path) : tab.untitled > 1 ? `Sin título ${tab.untitled}` : "Sin título";

function nextUntitled(): number {
  const used = new Set(tabs.filter((t) => !t.path).map((t) => t.untitled));
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

function newTab(text = "", path: string | null = null): Tab {
  const tab: Tab = {
    id: nextId++,
    path,
    savedText: text,
    dirty: false,
    state: editor.createState(text),
    editorScroll: 0,
    untitled: path ? 0 : nextUntitled(),
  };
  tabs.splice(active ? tabs.indexOf(active) + 1 : tabs.length, 0, tab);
  activate(tab);
  return tab;
}

function activate(tab: Tab) {
  if (active && active !== tab && tabs.includes(active)) {
    active.state = view.state;
    active.editorScroll = view.scrollDOM.scrollTop;
  }
  active = tab;
  view.setState(tab.state);
  const text = view.state.doc.toString();
  requestAnimationFrame(() => {
    view.scrollDOM.scrollTop = tab.editorScroll;
    lastEditorLine = topLine(view);
    renderPreview(text, true);
  });
  updateStats(text);
  renderTabs();
  refreshTitle();
  view.focus();
}

/** An untitled, empty, untouched tab that can be replaced by an opened file. */
const isPristine = (tab: Tab) => !tab.path && !tab.dirty && view.state.doc.length === 0 && tab === active;

async function askSave(tab: Tab): Promise<"save" | "discard" | "cancel"> {
  const res = await message(`¿Guardar los cambios de «${tabName(tab)}»?`, {
    title: "mdDisplay",
    kind: "warning",
    buttons: { yes: "Guardar", no: "No guardar", cancel: "Cancelar" },
  });
  if (res === "Yes" || res === "Guardar") return "save";
  if (res === "No" || res === "No guardar") return "discard";
  return "cancel";
}

async function closeTab(tab: Tab): Promise<boolean> {
  if (tab.dirty) {
    if (tab !== active) activate(tab);
    const choice = await askSave(tab);
    if (choice === "cancel") return false;
    if (choice === "save" && !(await saveTab(tab))) return false;
  }
  const idx = tabs.indexOf(tab);
  tabs.splice(idx, 1);
  if (!tabs.length) {
    active = undefined as unknown as Tab;
    newTab();
  } else if (tab === active) {
    activate(tabs[Math.min(idx, tabs.length - 1)]);
  } else {
    renderTabs();
  }
  return true;
}

function cycleTab(delta: number) {
  const i = tabs.indexOf(active);
  activate(tabs[(i + delta + tabs.length) % tabs.length]);
}

function renderTabs() {
  tabsEl.replaceChildren(
    ...tabs.map((tab) => {
      const el = document.createElement("div");
      el.className = "tab" + (tab === active ? " active" : "") + (tab.dirty ? " dirty" : "");
      el.title = tab.path ?? "Sin guardar";
      el.dataset.id = String(tab.id);

      const name = document.createElement("span");
      name.className = "tab-name";
      name.textContent = tabName(tab);

      const close = document.createElement("button");
      close.className = "tab-close";
      close.title = "Cerrar (Ctrl+W)";
      close.setAttribute("aria-label", "Cerrar pestaña");

      el.append(name, close);
      return el;
    }),
  );
  tabsEl.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

const tabFromEvent = (e: Event) => {
  const id = Number((e.target as HTMLElement).closest<HTMLElement>(".tab")?.dataset.id);
  return tabs.find((t) => t.id === id);
};

tabsEl.addEventListener("mousedown", (e) => {
  const tab = tabFromEvent(e);
  if (!tab) return;
  if (e.button === 1) { e.preventDefault(); closeTab(tab); return; } // middle click
  if (e.button === 0 && !(e.target as HTMLElement).closest(".tab-close")) activate(tab);
});
tabsEl.addEventListener("click", (e) => {
  const tab = tabFromEvent(e);
  if (tab && (e.target as HTMLElement).closest(".tab-close")) closeTab(tab);
});
// Double click on the empty part of the tab bar → new tab.
$("#tabbar").addEventListener("dblclick", (e) => {
  if (!(e.target as HTMLElement).closest(".tab, button")) newTab();
});
$("#new-tab").addEventListener("click", () => newTab());
// Vertical wheel scrolls the tab strip horizontally.
tabsEl.addEventListener("wheel", (e) => {
  if (e.deltaY) { tabsEl.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });

// ---------- Title / status ----------

function refreshTitle() {
  filePathEl.textContent = active.path ?? "Sin guardar";
  filePathEl.title = active.path ?? "";
  appWindow.setTitle(`${active.dirty ? "● " : ""}${tabName(active)} — mdDisplay`);
}

// ---------- Files ----------

async function openPaths(paths: string[]) {
  for (const path of paths) {
    const existing = tabs.find((t) => t.path && samePath(t.path, path));
    if (existing) { activate(existing); continue; }
    try {
      const text = await invoke<string>("read_file", { path });
      if (isPristine(active)) {
        // Reuse the empty start tab instead of leaving it behind.
        Object.assign(active, { path, savedText: text, dirty: false, untitled: 0, editorScroll: 0 });
        active.state = editor.createState(text);
        activate(active);
      } else {
        newTab(text, path);
      }
    } catch (e) {
      await message(String(e), { title: "Error al abrir", kind: "error" });
    }
  }
}

async function openFile() {
  const picked = await open({ multiple: true, directory: false, filters: MD_FILTERS });
  if (picked) await openPaths(Array.isArray(picked) ? picked : [picked]);
}

/** Suggested file name for an unsaved document: its first heading, if any. */
function suggestedName(text: string): string {
  const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/m.exec(text)?.[1];
  const clean = heading?.replace(/[<>:"/\\|?*\x00-\x1f]/g, "").replace(/[`*_~[\]]/g, "").trim().slice(0, 80);
  return `${clean || "documento"}.md`;
}

async function saveTab(tab: Tab, forceDialog = false): Promise<boolean> {
  const text = tabText(tab);
  let path = tab.path;
  if (!path || forceDialog) {
    path = await save({ filters: MD_FILTERS, defaultPath: tab.path ?? suggestedName(text) });
    if (!path) return false;
    // Saving onto a file that's open in another tab: that tab becomes stale, close it.
    const clash = tabs.find((t) => t !== tab && t.path && samePath(t.path, path!));
    if (clash) tabs.splice(tabs.indexOf(clash), 1);
  }
  try {
    await invoke("write_file", { path, contents: text });
    tab.path = path;
    tab.untitled = 0;
    tab.savedText = text;
    tab.dirty = tabText(tab) !== text; // user may have typed while the dialog was open
    renderTabs();
    if (tab === active) refreshTitle();
    return true;
  } catch (e) {
    await message(String(e), { title: "Error al guardar", kind: "error" });
    return false;
  }
}

// ---------- View mode, theme, divider ----------

function setMode(mode: Mode) {
  workspace.dataset.mode = mode;
  document.querySelectorAll<HTMLButtonElement>(".segmented button").forEach((b) =>
    b.classList.toggle("active", b.dataset.mode === mode),
  );
  localStorage.setItem("mode", mode);
  if (mode !== "preview") view.focus();
  if (mode !== "editor") requestAnimationFrame(() => syncPreviewTo(previewPane, lastEditorLine));
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("theme", next);
}

function setSplit(pct: number) {
  pct = Math.min(80, Math.max(20, pct));
  workspace.style.setProperty("--split", `${pct}%`);
  localStorage.setItem("split", String(pct));
}

divider.addEventListener("pointerdown", (e) => {
  divider.setPointerCapture(e.pointerId);
  workspace.classList.add("resizing");
  const rect = workspace.getBoundingClientRect();
  const move = (ev: PointerEvent) => setSplit(((ev.clientX - rect.left) / rect.width) * 100);
  const up = () => {
    workspace.classList.remove("resizing");
    divider.removeEventListener("pointermove", move);
    divider.removeEventListener("pointerup", up);
  };
  divider.addEventListener("pointermove", move);
  divider.addEventListener("pointerup", up);
});
divider.addEventListener("dblclick", () => setSplit(50));

document.querySelectorAll<HTMLButtonElement>(".segmented button").forEach((b) =>
  b.addEventListener("click", () => setMode(b.dataset.mode as Mode)),
);
$("#theme-toggle").addEventListener("click", toggleTheme);

// ---------- Links in the preview ----------

preview.addEventListener("click", async (e) => {
  const a = (e.target as HTMLElement).closest("a");
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute("href") ?? "";
  if (href.startsWith("#")) {
    document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ behavior: "smooth" });
  } else if (/^(https?:|mailto:)/i.test(href)) {
    await openUrl(href);
  } else if (/\.(md|markdown)$/i.test(href) && active.path) {
    // Relative link to another markdown file next to the current one → opens in a new tab.
    const dir = active.path.replace(/[\\/][^\\/]*$/, "");
    await openPaths([`${dir}\\${decodeURIComponent(href).replace(/\//g, "\\")}`]);
  }
});

// ---------- Keyboard shortcuts ----------

window.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  let action: (() => unknown) | undefined;

  if (k === "tab" || k === "pagedown" || k === "pageup") {
    action = () => cycleTab(k === "pageup" || (k === "tab" && e.shiftKey) ? -1 : 1);
  } else if (e.shiftKey) {
    if (k === "s") action = () => saveTab(active, true);
    else if (k === "l") action = toggleTheme;
  } else {
    action = ({
      n: () => newTab(),
      t: () => newTab(),
      o: openFile,
      s: () => saveTab(active),
      w: () => closeTab(active),
      "1": () => setMode("editor"),
      "2": () => setMode("split"),
      "3": () => setMode("preview"),
    } as Record<string, () => unknown>)[k];
  }
  if (action) {
    e.preventDefault();
    e.stopPropagation();
    action();
  }
}, true);

// ---------- Window events ----------

appWindow.onCloseRequested(async (event) => {
  const dirty = tabs.filter((t) => t.dirty);
  if (!dirty.length) return;
  const res = await message(
    dirty.length === 1
      ? `«${tabName(dirty[0])}» tiene cambios sin guardar.`
      : `Hay ${dirty.length} documentos con cambios sin guardar.`,
    { title: "mdDisplay", kind: "warning", buttons: { yes: "Guardar todo", no: "No guardar", cancel: "Cancelar" } },
  );
  if (res === "No" || res === "No guardar") return;
  if (res === "Yes" || res === "Guardar todo") {
    for (const tab of dirty) {
      activate(tab);
      if (!(await saveTab(tab))) { event.preventDefault(); return; }
    }
    return;
  }
  event.preventDefault();
});

getCurrentWebview().onDragDropEvent((event) => {
  if (event.payload.type !== "drop") return;
  const paths = event.payload.paths.filter((p) => MD_EXT.test(p));
  if (paths.length) openPaths(paths);
});

// Second launches (double-click on a .md, or opening the app again) are routed here.
listen<string[]>("open-files", ({ payload }) => {
  if (payload.length) openPaths(payload);
  else newTab();
});

// ---------- Startup ----------

setSplit(Number(localStorage.getItem("split")) || 50);
setMode((localStorage.getItem("mode") as Mode) || "split");
newTab();
invoke<string[]>("initial_files").then((paths) => {
  if (paths.length) openPaths(paths);
});
