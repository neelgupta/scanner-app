"use client";

/**
 * A row's "⋮" button with its actions in a dropdown. The menu is positioned against the window (not the table),
 * so the table's horizontal scroll doesn't clip it; it opens upwards near the bottom of the screen.
 * Closes on a click outside, Escape, scrolling or resizing. Arrow keys move between items.
 */
import { useEffect, useRef, useState } from "react";

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean };

type Pos = { right: number; top: number | "auto"; bottom?: number };

export function RowMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [pos, setPos] = useState<Pos | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pos) return;
    const buttons = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    buttons()[0]?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setPos(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Tab") {
        setPos(null);
        if (e.key === "Escape") button.current?.focus();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const list = buttons();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        list[(i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length]?.focus();
      }
    };
    const close = () => setPos(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);

  function toggle() {
    if (pos) return setPos(null);
    const r = button.current!.getBoundingClientRect();
    const right = window.innerWidth - r.right;
    const height = items.length * 38 + 14;
    // Upwards needs top: "auto", or the .menu class's own `top` pushes the menu off the screen.
    setPos(r.bottom + 4 + height > window.innerHeight ? { right, top: "auto", bottom: window.innerHeight - r.top + 4 } : { right, top: r.bottom + 4 });
  }

  // Nothing the signed-in person may do here: no button at all.
  if (!items.length) return null;
  return (
    <>
      <button ref={button} type="button" className="kebab" aria-label={label} aria-haspopup="menu" aria-expanded={!!pos} onClick={toggle}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>
      {pos && (
        <div ref={menu} role="menu" className="menu" style={{ position: "fixed", ...pos }}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={item.danger ? "danger" : undefined}
              onClick={() => {
                setPos(null);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
