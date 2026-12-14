import { EditorView, keymap, drawSelection, highlightActiveLine, placeholder } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { HighlightStyle, syntaxHighlighting, bracketMatching } from "@codemirror/language";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { tags as t } from "@lezer/highlight";

// Colors come from CSS variables so the theme switch needs no reconfiguration.
const mdHighlight = HighlightStyle.define([
  { tag: t.heading1, fontSize: "1.45em", fontWeight: "700", color: "var(--md-heading)" },
  { tag: t.heading2, fontSize: "1.25em", fontWeight: "700", color: "var(--md-heading)" },
  { tag: t.heading3, fontSize: "1.1em", fontWeight: "700", color: "var(--md-heading)" },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: "700", color: "var(--md-heading)" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--md-link)" },
  { tag: t.monospace, fontFamily: "var(--font-mono)", color: "var(--md-code)" },
  { tag: t.quote, color: "var(--md-quote)", fontStyle: "italic" },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator, t.labelName], color: "var(--md-mark)" },
  { tag: t.keyword, color: "var(--hl-keyword)" },
  { tag: [t.string, t.special(t.string)], color: "var(--hl-string)" },
  { tag: t.comment, color: "var(--hl-comment)", fontStyle: "italic" },
  { tag: [t.number, t.bool, t.atom], color: "var(--hl-number)" },
  { tag: [t.function(t.variableName), t.typeName, t.className], color: "var(--hl-func)" },
]);

const baseTheme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: "var(--fg)" },
  ".cm-scroller": { fontFamily: "var(--font-editor)", lineHeight: "1.65", padding: "28px 0" },
  ".cm-content": { maxWidth: "820px", margin: "0 auto", padding: "0 32px", caretColor: "var(--accent)" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor": { borderLeftColor: "var(--accent)", borderLeftWidth: "2px" },
  ".cm-activeLine": { backgroundColor: "var(--active-line)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--selection) !important",
  },
  ".cm-selectionMatch": { backgroundColor: "var(--selection-match)" },
  ".cm-placeholder": { color: "var(--muted)" },
  ".cm-panels": { backgroundColor: "var(--bg-alt)", color: "var(--fg)", borderColor: "var(--border)" },
});

export interface Editor {
  view: EditorView;
  /** Fresh state for a new tab (own undo history, selection…). */
  createState(doc: string): EditorState;
}

export function createEditor(
  parent: HTMLElement,
  onChange: (doc: string) => void,
  onScroll: (topLine: number) => void,
): Editor {
  const extensions = [
    history(),
    drawSelection(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    bracketMatching(),
    EditorView.lineWrapping,
    placeholder("Empieza a escribir markdown…"),
    markdown({ base: markdownLanguage, codeLanguages: languages }),
    syntaxHighlighting(mdHighlight),
    baseTheme,
    keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) onChange(u.state.doc.toString());
    }),
  ];
  const createState = (doc: string) => EditorState.create({ doc, extensions });

  const view = new EditorView({ parent, state: createState("") });

  view.scrollDOM.addEventListener("scroll", () => onScroll(topLine(view)), { passive: true });

  return { view, createState };
}

/** Fractional, 0-based source line at the top edge of the editor viewport. */
export function topLine(view: EditorView): number {
  // Height (relative to the document top) currently at the top edge of the scroller.
  const y = view.scrollDOM.getBoundingClientRect().top - view.documentTop;
  const block = view.lineBlockAtHeight(y);
  const line = view.state.doc.lineAt(block.from).number - 1;
  // Fractional progress through the top line keeps the sync smooth.
  const frac = block.height > 0 ? (y - block.top) / block.height : 0;
  return line + Math.max(0, Math.min(1, frac));
}
