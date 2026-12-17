"use client";

/**
 * Email → Templates → a template. Three columns: Blocks (to add) and Files on the left; the email's details and its
 * blocks in the middle (drag a block's handle to reorder); the live preview on the right, as it would look in an
 * inbox, on a computer or a phone. Variables go in with the { } button next to each field.
 */
import { SearchSelect } from "./SearchSelect";
import { useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Block, type BlockType, CATEGORIES, type MailButton, VARIABLES, categoryOf, isAuto, newBlock, newButton } from "@/lib/mailShared";
import { api } from "./client";
import { Dialog, type DialogSpec } from "./Dialog";
import { PreviewDialog, SendDialog } from "./EmailTemplatesView";
import { InboxPreview, type MailTemplate, Toggle, fileToBase64, kb, previewImageUrl, previewOf, useEmailPerms, useFail } from "./emailClient";

type Draft = {
  name: string;
  category: string;
  subject: string;
  blocks: Block[];
  replyTo: string;
  defaultCc: string;
  defaultBcc: string;
  footer: string;
};

const starter = (category: string): Draft => ({
  name: "",
  category,
  subject: "",
  blocks: [
    { ...newBlock("image", 0), width: 16 },
    { ...newBlock("text", 1), content: "<p>Hi {{first_name}},</p><p>Write your message here.</p><p>Thanks,<br>The NoKard team</p>" },
    { ...newBlock("customButton", 2) },
  ],
  replyTo: "",
  defaultCc: "",
  defaultBcc: "",
  footer: "",
});

const toDraft = (t: MailTemplate): Draft => ({
  name: t.name,
  category: t.category,
  subject: t.subject,
  // A template made without blocks: its body becomes one text block.
  blocks: t.blocks.length ? t.blocks : [{ ...newBlock("text", 0), content: t.body }],
  replyTo: t.replyTo ?? "",
  defaultCc: t.defaultCc ?? "",
  defaultBcc: t.defaultBcc ?? "",
  footer: t.footer ?? "",
});

// ---------- Icons ----------

const I = {
  text: "M4 7V5h16v2M9 19h6M12 5v14",
  image: "M3 5h18v14H3zM8.5 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 19",
  buttonGroup: "M3 8h8v8H3zM13 8h8v8h-8z",
  customButton: "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1",
  divider: "M4 12h16",
  spacer: "M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4",
  grip: "M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01",
  up: "M12 19V5M5 12l7-7 7 7",
  down: "M12 5v14M19 12l-7 7-7-7",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  trash: "M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6",
  back: "M19 12H5M12 19l-7-7 7-7",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
  save: "M5 3h11l5 5v13H5zM8 3v5h8M8 21v-7h8v7",
  desktop: "M3 4h18v12H3zM8 20h8M12 16v4",
  phone: "M7 2h10v20H7zM11 18h2",
  expand: "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
  upload: "M12 16V4M7 9l5-5 5 5M4 20h16",
  clip: "M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7",
  receipt: "M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6",
};

function Svg({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

const PALETTE: { type: BlockType; title: string; desc: string }[] = [
  { type: "text", title: "Text block", desc: "Rich text with formatting & variables" },
  { type: "image", title: "Image", desc: "NoKard logo or an uploaded picture" },
  { type: "buttonGroup", title: "Button group", desc: "Two buttons, e.g. Open app / Contact us" },
  { type: "customButton", title: "Custom button", desc: "One button with a link or a variable link" },
  { type: "divider", title: "Divider", desc: "Horizontal line separator" },
  { type: "spacer", title: "Spacer", desc: "Adjustable vertical space" },
];
const titleOf = (t: BlockType) => PALETTE.find((p) => p.type === t)?.title ?? t;

// ---------- Variables ----------

/** The { } button: a list of variables; picking one puts it into the field. */
function VarMenu({ onPick, label = "Insert variable", wide }: { onPick: (token: string) => void; label?: string; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className="var-menu" ref={box}>
      <button
        type="button"
        className={wide ? "var-btn wide" : "var-btn"}
        title={label}
        aria-label={label}
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        {"{ }"}
        {wide && <span>Variable</span>}
      </button>
      {open && (
        <div className="var-pop" role="menu">
          {VARIABLES.map((v) => (
            <button
              key={v.token}
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(`{{${v.token}}}`);
                setOpen(false);
              }}
            >
              <span>{v.label}</span>
              <code>{`{{${v.token}}}`}</code>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A text field with a { } button that puts a variable where the cursor is. */
function VarInput({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const ref = useRef<HTMLInputElement>(null);
  function insert(text: string) {
    const el = ref.current;
    const a = el?.selectionStart ?? value.length;
    const b = el?.selectionEnd ?? a;
    onChange(value.slice(0, a) + text + value.slice(b));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(a + text.length, a + text.length);
    });
  }
  return (
    <div className="input-group">
      <input {...rest} ref={ref} value={value} onChange={(e) => onChange(e.target.value)} />
      <VarMenu onPick={insert} />
    </div>
  );
}

/** A small rich-text editor (bold, italic, underline, lists, links, variables). Its HTML is the block's content. */
function RichText({ html, onChange, label, minHeight }: { html: string; onChange: (html: string) => void; label: string; minHeight?: number }) {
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

  const tool = (content: ReactNode, title: string, fn: () => void, cls?: string) => (
    <button type="button" className={cls} title={title} aria-label={title} onMouseDown={(e) => e.preventDefault()} onClick={fn}>
      {content}
    </button>
  );

  return (
    <div className="rte-wrap">
      <div className="rte-tools">
        {tool(<b>B</b>, "Bold", () => run("bold"))}
        {tool(<i>I</i>, "Italic", () => run("italic"))}
        {tool(<u>U</u>, "Underline", () => run("underline"))}
        <span className="rte-sep" />
        {tool("• List", "Bulleted list", () => run("insertUnorderedList"))}
        {tool("1. List", "Numbered list", () => run("insertOrderedList"))}
        {tool("Link", "Add a link", startLink)}
        {tool("Clear", "Clear formatting", () => run("removeFormat"))}
        <span style={{ flex: 1 }} />
        <VarMenu
          wide
          onPick={(t) => {
            focusIn();
            document.execCommand("insertText", false, t);
            emit();
          }}
        />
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
        className="rte"
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        style={minHeight ? { minHeight } : undefined}
        onInput={emit}
        onBlur={emit}
        onPaste={(e) => {
          // Pasted text comes in plain: formatting from Word or web pages breaks emails.
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          emit();
        }}
      />
    </div>
  );
}

// ---------- Block editors ----------

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? "on" : undefined} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const ALIGN = [
  { value: "left" as const, label: "Left" },
  { value: "center" as const, label: "Centre" },
  { value: "right" as const, label: "Right" },
];

function Slider({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>
        {label}: <strong>{value}{unit}</strong>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function ButtonEditor({ b, onChange, title }: { b: MailButton; onChange: (b: MailButton) => void; title?: string }) {
  const set = <K extends keyof MailButton>(k: K, v: MailButton[K]) => onChange({ ...b, [k]: v });
  return (
    <div className="button-edit">
      {title && <div className="button-edit-title">{title}</div>}
      <div className="two-col">
        <label>
          Label
          <VarInput value={b.label} onChange={(v) => set("label", v)} maxLength={80} />
        </label>
        <label>
          Link
          <VarInput value={b.url} onChange={(v) => set("url", v)} maxLength={500} placeholder="https://… or {{app_link}}" />
        </label>
      </div>
      <div className="row wrap" style={{ gap: 14, alignItems: "flex-end" }}>
        <div>
          <div className="mini-label">Style</div>
          <Segmented
            label="Button style"
            value={b.style}
            onChange={(v) => set("style", v)}
            options={[
              { value: "primary", label: "Filled" },
              { value: "secondary", label: "Soft" },
              { value: "outline", label: "Outline" },
            ]}
          />
        </div>
        <label className="swatch">
          <span className="mini-label">Colour</span>
          <input type="color" value={b.bgColor ?? "#3459e6"} onChange={(e) => set("bgColor", e.target.value)} />
        </label>
      </div>
      <details className="more">
        <summary>Size &amp; shape</summary>
        <div className="two-col">
          <Slider label="Corners" value={b.radius ?? 8} min={0} max={40} unit=" px" onChange={(v) => set("radius", v)} />
          <Slider label="Text size" value={b.fontSize ?? 15} min={10} max={28} unit=" px" onChange={(v) => set("fontSize", v)} />
          <Slider label="Height" value={b.paddingY ?? 12} min={4} max={40} unit=" px" onChange={(v) => set("paddingY", v)} />
          <Slider label="Width" value={b.paddingX ?? 22} min={4} max={80} unit=" px" onChange={(v) => set("paddingX", v)} />
        </div>
      </details>
    </div>
  );
}

function BlockEditor({ b, templateId, onChange }: { b: Block; templateId: string; onChange: (b: Block) => void }) {
  const fail = useFail();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Block>(k: K, v: Block[K]) => onChange({ ...b, [k]: v });

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { imageId } = await api<{ imageId: string }>("PUT", `/admin/api/email-templates/${templateId}/image`, { data: await fileToBase64(file) });
      onChange({ ...b, imageSource: "custom", customImage: imageId });
    } catch (e) {
      setError(fail(e));
    } finally {
      setUploading(false);
    }
  }

  switch (b.type) {
    case "text":
      return <RichText html={b.content ?? ""} onChange={(v) => set("content", v)} label="Text" />;
    case "image": {
      const src = previewImageUrl(b);
      return (
        <>
          <Segmented
            label="Picture"
            value={b.imageSource ?? "brand"}
            onChange={(v) => set("imageSource", v)}
            options={[
              { value: "brand", label: "NoKard logo" },
              { value: "custom", label: "Custom" },
            ]}
          />
          <div className="image-pick">
            {src ? <img src={src} alt="" /> : <span className="muted">No picture yet</span>}
            <div>
              {b.imageSource === "custom" ? (
                <label className="file-btn">
                  <Svg d={I.upload} size={16} /> {uploading ? "Uploading…" : b.customImage ? "Change picture" : "Upload picture"}
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden disabled={uploading} onChange={(e) => upload(e.target.files?.[0])} />
                </label>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  The NoKard logo, as a picture every mail app shows.
                </p>
              )}
              {b.imageSource === "custom" && <p className="muted small-line">PNG or JPEG, up to 2 MB. Shown at most 1200 px wide.</p>}
              {error && <p className="small-error">{error}</p>}
            </div>
          </div>
          <div className="row wrap" style={{ gap: 20, alignItems: "flex-end" }}>
            <div>
              <div className="mini-label">Align</div>
              <Segmented label="Align" value={b.align ?? "center"} onChange={(v) => set("align", v)} options={ALIGN} />
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <Slider label="Width" value={b.width ?? 100} min={5} max={100} unit="%" onChange={(v) => set("width", v)} />
            </div>
          </div>
        </>
      );
    }
    case "customButton":
      return (
        <>
          <ButtonEditor b={b.button ?? newButton()} onChange={(x) => set("button", x)} />
          <div className="row wrap" style={{ gap: 20, alignItems: "flex-end" }}>
            <div>
              <div className="mini-label">Align</div>
              <Segmented label="Align" value={b.align ?? "center"} onChange={(v) => set("align", v)} options={ALIGN} />
            </div>
            <label className="check blk-check">
              <input type="checkbox" checked={!!b.fullWidth} onChange={(e) => set("fullWidth", e.target.checked)} /> Full width
            </label>
          </div>
        </>
      );
    case "buttonGroup": {
      const btns = b.buttons?.length === 2 ? b.buttons : [newButton(), { ...newButton("Contact us", "mailto:{{support_email}}"), style: "outline" as const }];
      return (
        <>
          {btns.map((x, i) => (
            <ButtonEditor key={i} title={i ? "Second button" : "First button"} b={x} onChange={(nb) => set("buttons", btns.map((o, j) => (j === i ? nb : o)))} />
          ))}
          <div className="row wrap" style={{ gap: 20 }}>
            <div>
              <div className="mini-label">Layout</div>
              <Segmented
                label="Layout"
                value={b.layout ?? "horizontal"}
                onChange={(v) => set("layout", v)}
                options={[
                  { value: "horizontal", label: "Side by side" },
                  { value: "vertical", label: "Stacked" },
                ]}
              />
            </div>
            <div>
              <div className="mini-label">Align</div>
              <Segmented label="Align" value={b.align ?? "center"} onChange={(v) => set("align", v)} options={ALIGN} />
            </div>
          </div>
        </>
      );
    }
    case "spacer":
      return <Slider label="Height" value={b.height ?? 24} min={4} max={120} unit=" px" onChange={(v) => set("height", v)} />;
    default:
      return <p className="muted" style={{ margin: 0 }}>A thin line across the email.</p>;
  }
}

// ---------- The builder ----------

export default function TemplateBuilder({ id, initialCategory }: { id: string; initialCategory?: string }) {
  const fail = useFail();
  const perm = useEmailPerms();
  const router = useRouter();
  const isNew = id === "new";
  const [saved, setSaved] = useState<MailTemplate | null>(null);
  const [draft, setDraft] = useState<Draft | null>(isNew ? starter(categoryOf(initialCategory ?? "")?.value ?? "general") : null);
  const [dirty, setDirty] = useState(false);
  const [side, setSide] = useState<"blocks" | "files">("blocks");
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [focus, setFocus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const [full, setFull] = useState(false);
  const [sending, setSending] = useState(false);
  const [drag, setDrag] = useState<{ armed: string | null; id: string | null }>({ armed: null, id: null });

  useEffect(() => {
    if (isNew) return;
    api<{ template: MailTemplate }>("GET", `/admin/api/email-templates/${id}`).then(
      (r) => {
        setSaved(r.template);
        setDraft(toDraft(r.template));
      },
      (e) => setError(fail(e)),
    );
  }, [id, isNew, fail]);

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = useCallback((f: (d: Draft) => Draft) => {
    setDraft((d) => (d ? f(d) : d));
    setDirty(true);
    setNote(null);
  }, []);

  const preview = useMemo(() => (draft ? previewOf({ subject: draft.subject, body: "", blocks: draft.blocks, footer: draft.footer }) : null), [draft]);

  if (!draft) return error ? <p className="error">{error}</p> : <p className="center">Loading…</p>;

  const setBlocks = (f: (b: Block[]) => Block[]) => update((d) => ({ ...d, blocks: f(d.blocks).map((b, i) => ({ ...b, order: i })) }));
  const addBlock = (type: BlockType) => {
    const b = newBlock(type, draft.blocks.length);
    setBlocks((bs) => [...bs, b]);
    setFocus(b.id);
    requestAnimationFrame(() => document.getElementById(`block-${b.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };
  const move = (i: number, j: number) =>
    setBlocks((bs) => {
      if (j < 0 || j >= bs.length || i === j) return bs;
      const n = [...bs];
      const [x] = n.splice(i, 1);
      n.splice(j, 0, x);
      return n;
    });

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const d = draft!;
      const body = { ...d, replyTo: d.replyTo || null, defaultCc: d.defaultCc || null, defaultBcc: d.defaultBcc || null, footer: d.footer || null };
      const r = isNew
        ? await api<{ template: MailTemplate }>("POST", "/admin/api/email-templates", body)
        : await api<{ template: MailTemplate }>("PUT", `/admin/api/email-templates/${id}`, body);
      setDirty(false);
      setSaved(r.template);
      setNote(isNew ? "Saved as a draft. Publish it when it's ready." : "Saved.");
      if (isNew) router.replace(`/admin/email/templates/${r.template.id}`);
    } catch (e) {
      setError(fail(e));
    } finally {
      setBusy(false);
    }
  }

  async function publish(on: boolean) {
    if (!saved) return;
    if (on && dirty) return setError("Save your changes before publishing.");
    try {
      await api("PATCH", `/admin/api/email-templates/${saved.id}/publish`, { published: on });
      setSaved({ ...saved, published: on });
      setError(null);
      setNote(on ? (isAuto(saved.category) ? "Published: NoKard now sends this when it happens." : "Published.") : "Back to draft: it won't be sent automatically.");
    } catch (e) {
      setError(fail(e));
    }
  }

  function remove() {
    if (!saved) return;
    setDialog({
      title: `Delete ${saved.name}?`,
      message: "This can't be undone.",
      confirmLabel: "Delete",
      danger: true,
      onConfirm: async () => {
        try {
          await api("DELETE", `/admin/api/email-templates/${saved.id}`);
          setDirty(false);
          router.push("/admin/email");
        } catch (e) {
          return fail(e);
        }
      },
    });
  }

  const cat = categoryOf(draft.category);
  const iconBtn = (d: string, label: string, fn: () => void, opts: { disabled?: boolean; danger?: boolean } = {}) => (
    <button type="button" className={opts.danger ? "icon-btn danger" : "icon-btn"} title={label} aria-label={label} disabled={opts.disabled} onClick={fn}>
      <Svg d={d} size={16} />
    </button>
  );

  return (
    <div className="tb">
      <header className="tb-top">
        <button type="button" className="tb-back" onClick={() => router.push("/admin/email")}>
          <Svg d={I.back} size={16} /> Back
        </button>
        <input
          className="tb-name"
          value={draft.name}
          placeholder="Untitled template"
          aria-label="Template name"
          maxLength={150}
          onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
        />
        <div className="tb-actions">
          {saved && (
            <span className="tb-status">
              <Toggle on={saved.published} label="Published" disabled={!perm.edit} onChange={publish} />
              <span className={saved.published ? "badge on" : "badge off"}>{saved.published ? "PUBLISHED" : "DRAFT"}</span>
            </span>
          )}
          {saved && perm.del && iconBtn(I.trash, "Delete template", remove, { danger: true })}
          {perm.edit && (
            <button type="button" className="btn-outline" onClick={() => setSending(true)} disabled={!saved || dirty} title={!saved || dirty ? "Save first" : "Send to chosen users"}>
              <Svg d={I.send} size={16} /> Send
            </button>
          )}
          {(isNew ? perm.create : perm.edit) && (
            <button type="button" className="primary btn-icon" onClick={save} disabled={busy || (!dirty && !isNew)}>
              <Svg d={I.save} size={16} /> {busy ? "Saving…" : dirty || isNew ? "Save" : "Saved"}
            </button>
          )}
        </div>
      </header>
      {(error || note) && (
        <div className="tb-msgs">
          {error && <p className="error">{error}</p>}
          {note && !error && <p className="small-line" role="status">✓ {note}</p>}
        </div>
      )}

      <div className="tb-grid">
        {/* Left: blocks to add, or the files */}
        <aside className="tb-side">
          <Segmented
            label="Panel"
            value={side}
            onChange={setSide}
            options={[
              { value: "blocks", label: "Blocks" },
              { value: "files", label: "Files" },
            ]}
          />
          {side === "blocks" ? (
            <div className="palette">
              {PALETTE.map((p) => (
                <button key={p.type} type="button" className="palette-card" onClick={() => addBlock(p.type)}>
                  <span className="palette-icon">
                    <Svg d={I[p.type]} />
                  </span>
                  <span>
                    <strong>{p.title}</strong>
                    <small>{p.desc}</small>
                  </span>
                </button>
              ))}
            </div>
          ) : saved ? (
            <FilesPanel template={saved} onChange={setSaved} />
          ) : (
            <p className="muted pad">Save the template first, then add files.</p>
          )}
        </aside>

        {/* Middle: details and blocks */}
        <div className="tb-main">
          <section className="card tb-card">
            <label>
              Email subject <span className="muted-inline">— what people see in their inbox</span>
              <VarInput value={draft.subject} onChange={(v) => update((d) => ({ ...d, subject: v }))} maxLength={300} placeholder="e.g. Welcome to NoKard, {{first_name}}" />
            </label>
            <p className="hint">Use the {"{ }"} button to insert a variable. Don&apos;t type your own names like {"{{firstname}}"}.</p>
            <div className="field-block">
              <span className="field-label">Category</span>
              <SearchSelect
                block
                label="Category"
                placeholder="Search categories…"
                value={draft.category}
                options={CATEGORIES.map((c) => ({ value: c.value, label: `${c.group === "auto" ? "⚡ " : ""}${c.label}`, sub: c.group === "auto" ? "Automatic" : "Sent by hand" }))}
                onChange={(v) => update((d) => ({ ...d, category: v }))}
              />
            </div>
            <p className="hint">{cat?.when}</p>
            <div className="three-col">
              <label>
                Reply-To
                <input value={draft.replyTo} onChange={(e) => update((d) => ({ ...d, replyTo: e.target.value }))} placeholder="reply@example.com" />
              </label>
              <label>
                Default CC
                <input value={draft.defaultCc} onChange={(e) => update((d) => ({ ...d, defaultCc: e.target.value }))} placeholder="cc@example.com" />
              </label>
              <label>
                Default BCC
                <input value={draft.defaultBcc} onChange={(e) => update((d) => ({ ...d, defaultBcc: e.target.value }))} placeholder="bcc@example.com" />
              </label>
            </div>
          </section>

          <p className="tb-note">Note: insert variables with the {"{ }"} button instead of typing them, so they&apos;re filled in correctly when the email is sent.</p>

          {draft.blocks.map((b, i) => (
            <section
              key={b.id}
              id={`block-${b.id}`}
              className={["blk", focus === b.id && "on", drag.id === b.id && "dragging"].filter(Boolean).join(" ")}
              draggable={drag.armed === b.id}
              onFocusCapture={() => setFocus(b.id)}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", b.id);
                setDrag({ armed: b.id, id: b.id });
              }}
              onDragOver={(e) => {
                if (!drag.id) return;
                e.preventDefault();
                if (drag.id !== b.id) move(draft.blocks.findIndex((x) => x.id === drag.id), i);
              }}
              onDragEnd={() => setDrag({ armed: null, id: null })}
            >
              <div className="blk-head">
                <span
                  className="blk-grip"
                  title="Drag to move"
                  onMouseDown={() => setDrag({ armed: b.id, id: null })}
                  onMouseUp={() => setDrag({ armed: null, id: null })}
                >
                  <Svg d={I.grip} size={16} />
                </span>
                <span className="blk-icon">
                  <Svg d={I[b.type]} size={16} />
                </span>
                <span className="blk-title">{titleOf(b.type)}</span>
                <span className="blk-tools">
                  {iconBtn(I.up, "Move up", () => move(i, i - 1), { disabled: !i })}
                  {iconBtn(I.down, "Move down", () => move(i, i + 1), { disabled: i === draft.blocks.length - 1 })}
                  {iconBtn(I.copy, "Duplicate", () =>
                    setBlocks((bs) => [...bs.slice(0, i + 1), { ...structuredClone(b), id: Math.random().toString(36).slice(2, 10) }, ...bs.slice(i + 1)]),
                  )}
                  {iconBtn(I.trash, "Remove block", () => setBlocks((bs) => bs.filter((x) => x.id !== b.id)), { danger: true })}
                </span>
              </div>
              <div className="blk-body">
                <BlockEditor b={b} templateId={saved?.id ?? "new"} onChange={(nb) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? nb : x)))} />
              </div>
            </section>
          ))}
          {!draft.blocks.length && (
            <div className="blk-empty">
              <strong>No blocks yet</strong>
              <span className="muted">Add a text block, an image or a button from the left.</span>
            </div>
          )}

          <section className="blk">
            <div className="blk-head">
              <span className="blk-title">Footer</span>
              <span className="muted-inline">small grey text under the email: a signature, address or legal line</span>
            </div>
            <div className="blk-body">
              <RichText html={draft.footer} onChange={(v) => update((d) => ({ ...d, footer: v }))} label="Footer" minHeight={56} />
            </div>
          </section>
        </div>

        {/* Right: live preview */}
        <aside className="tb-preview">
          <div className="tb-preview-head">
            <span className="caps">Live preview</span>
            <span className="row" style={{ gap: 6 }}>
              <span className="seg small" role="radiogroup" aria-label="Preview size">
                <button type="button" role="radio" aria-checked={device === "desktop"} className={device === "desktop" ? "on" : undefined} title="Computer" onClick={() => setDevice("desktop")}>
                  <Svg d={I.desktop} size={16} />
                </button>
                <button type="button" role="radio" aria-checked={device === "phone"} className={device === "phone" ? "on" : undefined} title="Phone" onClick={() => setDevice("phone")}>
                  <Svg d={I.phone} size={16} />
                </button>
              </span>
              {iconBtn(I.expand, "Full screen preview", () => setFull(true))}
            </span>
          </div>
          <div className="tb-preview-body">
            {preview && <InboxPreview subject={preview.subject} html={preview.html} width={device === "phone" ? 360 : undefined} />}
          </div>
          <p className="muted small-line">With sample values. Lines whose variables are empty are left out.</p>
        </aside>
      </div>
      {full && <PreviewDialog template={{ name: draft.name || "Preview", subject: draft.subject, body: "", blocks: draft.blocks, footer: draft.footer }} onClose={() => setFull(false)} />}
      {sending && saved && <SendDialog template={saved} onClose={() => setSending(false)} />}
      {dialog && <Dialog spec={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Files: the same files for everyone, and the file made for each person (the GST invoice of their payment). */
function FilesPanel({ template, onChange }: { template: MailTemplate; onChange: (t: MailTemplate) => void }) {
  const fail = useFail();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    let t = template;
    try {
      for (const file of Array.from(files)) {
        const { file: f } = await api<{ file: MailTemplate["files"][number] }>("POST", `/admin/api/email-templates/${template.id}/attachments`, {
          filename: file.name,
          mime: file.type || "application/octet-stream",
          data: await fileToBase64(file),
        });
        t = { ...t, files: [...t.files, f] };
        onChange(t);
      }
    } catch (e) {
      setError(fail(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(fileId: string) {
    try {
      await api("DELETE", `/admin/api/email-templates/${template.id}/attachments/${fileId}`);
      onChange({ ...template, files: template.files.filter((f) => f.id !== fileId) });
    } catch (e) {
      setError(fail(e));
    }
  }

  async function invoice(on: boolean) {
    try {
      await api("PATCH", `/admin/api/email-templates/${template.id}/files`, { attachInvoice: on });
      onChange({ ...template, attachInvoice: on });
    } catch (e) {
      setError(fail(e));
    }
  }

  return (
    <div className="files-panel">
      <div className="caps">Attachments</div>
      <p className="muted">Files go with every email of this template. The invoice is made for each person.</p>
      <label className="add-files">
        <Svg d={I.upload} size={16} /> {busy ? "Uploading…" : "Add files"}
        <input type="file" multiple hidden disabled={busy} onChange={(e) => add(e.target.files)} />
      </label>
      <div className="opt-card">
        <Svg d={I.receipt} size={18} />
        <div>
          <strong>Attach the GST invoice</strong>
          <small>The PDF of the person&apos;s payment. Only for “Plan bought” emails, once invoice details are set in Settings.</small>
          {template.attachInvoice && template.category !== "plan_purchased" && <small className="warn-text">This template isn&apos;t a “Plan bought” email, so no invoice goes with it.</small>}
        </div>
        <Toggle on={template.attachInvoice} label="Attach the GST invoice" onChange={invoice} />
      </div>
      {template.files.length ? (
        <ul className="file-list">
          {template.files.map((f) => (
            <li key={f.id}>
              <Svg d={I.clip} size={15} />
              <span className="file-name" title={f.filename}>
                {f.filename}
              </span>
              <span className="muted">{kb(f.size)}</span>
              <button type="button" className="icon-btn danger" aria-label={`Remove ${f.filename}`} title="Remove" onClick={() => remove(f.id)}>
                <Svg d={I.trash} size={15} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="files-empty">
          <Svg d={I.clip} size={15} /> No attachments yet.
        </p>
      )}
      <p className="muted small-line">Up to 5 files, 5 MB each.</p>
      {error && <p className="small-error">{error}</p>}
    </div>
  );
}
