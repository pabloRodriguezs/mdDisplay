import markdownit, { type MarkdownIt, type Token } from "markdown-it";
import hljs from "highlight.js/lib/common";
import DOMPurify from "dompurify";

const md: MarkdownIt = markdownit({
  html: true,
  linkify: true,
  typographer: true,
  highlight(code, lang) {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return `<pre class="hljs"><code>${hljs.highlight(code, { language: lang, ignoreIllegals: true }).value}</code></pre>`;
      } catch { /* fall through */ }
    }
    return `<pre class="hljs"><code>${md.utils.escapeHtml(code)}</code></pre>`;
  },
});

// Tag block-level tokens with their source line so the preview can follow the editor.
md.core.ruler.push("source_lines", (state) => {
  for (const tok of state.tokens) {
    if (tok.map && tok.nesting !== -1 && tok.level === 0) {
      tok.attrSet("data-line", String(tok.map[0]));
    }
  }
});

// Fenced code blocks bypass attrs in the default renderer; wrap them so they keep data-line.
const defaultFence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, idx, opts, env, self) => {
  const line = tokens[idx].attrGet("data-line");
  const html = defaultFence(tokens, idx, opts, env, self);
  return line === null ? html : `<div data-line="${line}">${html}</div>`;
};

// GitHub-style task lists: "- [ ] todo" / "- [x] done".
md.core.ruler.push("task_lists", (state) => {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline.type !== "inline" || tokens[i - 1].type !== "paragraph_open" || tokens[i - 2].type !== "list_item_open") continue;
    const m = /^\[([ xX])\]\s/.exec(inline.content);
    if (!m || !inline.children?.length || inline.children[0].type !== "text") continue;
    const first = inline.children[0];
    first.content = first.content.slice(m[0].length);
    const box = new state.Token("html_inline", "", 0) as Token;
    box.content = `<input type="checkbox" tabindex="-1"${m[1] === " " ? "" : " checked"}> `;
    inline.children.unshift(box);
    tokens[i - 2].attrJoin("class", "task-item");
  }
});

// Heading ids so in-document links (#section) work.
md.core.ruler.push("heading_ids", (state) => {
  const used = new Map<string, number>();
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== "heading_open") continue;
    const text = tokens[i + 1]?.content ?? "";
    let slug = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-") || "section";
    const n = used.get(slug) ?? 0;
    used.set(slug, n + 1);
    if (n) slug += `-${n}`;
    tokens[i].attrSet("id", slug);
  }
});

export function renderMarkdown(src: string): string {
  return DOMPurify.sanitize(md.render(src), { ADD_ATTR: ["data-line"], SANITIZE_NAMED_PROPS: false });
}

/** Scroll the preview so the block at (fractional, 0-based) source `line` sits at the top. */
export function syncPreviewTo(container: HTMLElement, line: number) {
  const blocks = Array.from(container.querySelectorAll<HTMLElement>("[data-line]"));
  if (!blocks.length) return;
  if (line <= 0.01) { container.scrollTop = 0; return; }

  let prev = blocks[0];
  let next: HTMLElement | null = null;
  for (const el of blocks) {
    if (Number(el.dataset.line) <= line) prev = el;
    else { next = el; break; }
  }
  const prevLine = Number(prev.dataset.line);
  const base = container.getBoundingClientRect().top - container.scrollTop;
  const prevTop = prev.getBoundingClientRect().top - base;
  let target = prevTop;
  if (next) {
    const nextLine = Number(next.dataset.line);
    const nextTop = next.getBoundingClientRect().top - base;
    target = prevTop + ((line - prevLine) / (nextLine - prevLine)) * (nextTop - prevTop);
  } else {
    target = prevTop + (line - prevLine) * 20;
  }
  container.scrollTop = Math.max(0, target - 28);
}
