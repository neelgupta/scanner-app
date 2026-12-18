"use client";

/**
 * A small rich-text editor: bold, italic, underline, lists and links, and optionally headings, quotes and undo/redo.
 * Its HTML is the value. Used by the email template builder (text blocks, footer) and the Legal pages.
 */
import { type ReactNode, type RefObject, useEffect, useImperativeHandle, useRef, useState } from "react";

/** What other buttons on the page can do in the editor. */
export type RichTextHandle = { insert: (text: string) => void };

type Props = {
  /** Lets buttons outside the toolbar type into the editor (they should preventDefault on mousedown to keep the cursor). */
  handle?: RefObject<RichTextHandle | null>;
  html: string;
  onChange: (html: string) => void;
  label: string;
  minHeight?: number;
  /** Headings (H2, H3), paragraph, quote and divider tools, and undo / redo. */
  documentTools?: boolean;
  /** Paste only the text (formatting from Word or web pages breaks emails). */
  plainPaste?: boolean;
  /** Otherwise pasted HTML goes through this first (keeps headings and lists, drops the rest). */
  cleanPaste?: (html: string) => string;
  /** More tools at the toolbar's right end; `insert` types text where the cursor is. */
  extraTools?: (insert: (text: string) => void) => ReactNode;
};

export function RichText({ html, onChange, label, minHeight, documentTools, plainPaste, cleanPaste, extraTools, handle }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const saved = useRef<Range | null>(null);

  // Set once; after that the editor owns its content (re-setting it would move the cursor).
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== html) ref.current.innerHTML = html;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emit = () => onChange(ref.current?.innerHTML ?? "");
  /** Focus the editor; if the cursor isn't in it, put it at the end. */
  const focusIn = () => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && (!sel.rangeCount || !el.contains(sel.anchorNode))) {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }
  };
  const run = (cmd: string, arg?: string) => {
    focusIn();
    document.execCommand("defaultParagraphSeparator", false, "p");
    document.execCommand(cmd, false, arg);
    emit();
  };
  const insert = (text: string) => {
    focusIn();
    document.execCommand("insertText", false, text);
    emit();
  };

  useImperativeHandle(handle, () => ({ insert }));

  function startLink() {
    const sel = window.getSelection();
    saved.current = sel && sel.rangeCount && ref.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    setLinking("https://");
  }
  function applyLink() {
    const url = (linking ?? "").trim();
    setLinking(null);
    if (!url) return;
    focusIn();
    if (saved.current) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(saved.current);
    }
    if (!saved.current || saved.current.collapsed)
      document.execCommand("insertHTML", false, `<a href="${url.replace(/"/g, "&quot;")}">${url.replace(/</g, "&lt;")}</a>`);
    else document.execCommand("createLink", false, url);
    emit();
  }

  const tool = (content: ReactNode, title: string, fn: () => void) => (
    <button type="button" title={title} aria-label={title} onMouseDown={(e) => e.preventDefault()} onClick={fn}>
      {content}
    </button>
  );

  return (
    <div className="rte-wrap">
      <div className="rte-tools">
        {documentTools && (
          <>
            {tool("↶", "Undo", () => run("undo"))}
            {tool("↷", "Redo", () => run("redo"))}
            <span className="rte-sep" />
            {tool("H2", "Heading", () => run("formatBlock", "h2"))}
            {tool("H3", "Subheading", () => run("formatBlock", "h3"))}
            {tool("¶", "Normal text", () => run("formatBlock", "p"))}
            <span className="rte-sep" />
          </>
        )}
        {tool(<b>B</b>, "Bold", () => run("bold"))}
        {tool(<i>I</i>, "Italic", () => run("italic"))}
        {tool(<u>U</u>, "Underline", () => run("underline"))}
        <span className="rte-sep" />
        {tool("• List", "Bulleted list", () => run("insertUnorderedList"))}
        {tool("1. List", "Numbered list", () => run("insertOrderedList"))}
        {documentTools && tool("❝ Quote", "Quote", () => run("formatBlock", "blockquote"))}
        {documentTools && tool("―", "Divider line", () => run("insertHorizontalRule"))}
        {tool("Link", "Add a link", startLink)}
        {documentTools && tool("Unlink", "Remove the link", () => run("unlink"))}
        {tool("Clear", "Clear formatting", () => run("removeFormat"))}
        {extraTools && (
          <>
            <span style={{ flex: 1 }} />
            {extraTools(insert)}
          </>
        )}
      </div>
      {linking !== null && (
        <div className="rte-link">
          <input
            autoFocus
            value={linking}
            aria-label="Link address"
            onChange={(e) => setLinking(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              } else if (e.key === "Escape") setLinking(null);
            }}
          />
          <button type="button" onClick={applyLink}>
            Add link
          </button>
          <button type="button" className="link" onClick={() => setLinking(null)}>
            Cancel
          </button>
        </div>
      )}
      <div
        ref={ref}
        className={documentTools ? "rte rte-doc" : "rte"}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        style={minHeight ? { minHeight } : undefined}
        onInput={emit}
        onBlur={emit}
        onPaste={(e) => {
          e.preventDefault();
          const pasted = !plainPaste && cleanPaste ? e.clipboardData.getData("text/html") : "";
          if (pasted) document.execCommand("insertHTML", false, cleanPaste!(pasted));
          else document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          emit();
        }}
      />
    </div>
  );
}
