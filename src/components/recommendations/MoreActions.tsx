"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/Button";

// FINAL_UI_UX_POLISH_PLAN.md 8a: the review header keeps one primary action in view; the advisor's other ways to change
// the proposal are listed here. A plain disclosure (a button that shows a list of buttons and links), closed by Escape,
// by choosing an item or by a click elsewhere.

const Close = React.createContext<() => void>(() => {});

export function MoreActions({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  const toggle = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <Button ref={toggle} variant="secondary" aria-expanded={open} aria-controls="rec-more-actions" onClick={() => setOpen((v) => !v)} data-testid="more-actions">
        More actions
        <ChevronDown className="ml-1 h-4 w-4" aria-hidden />
      </Button>
      {open && (
        <Close.Provider value={() => setOpen(false)}>
          <ul id="rec-more-actions" className="absolute left-0 z-20 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-md bg-white p-1 shadow-lg ring-1 ring-ink-200" data-testid="more-actions-list">
            {children}
          </ul>
        </Close.Provider>
      )}
    </div>
  );
}

const ITEM = "flex min-h-11 w-full items-center gap-2 rounded px-3 py-2 text-left text-[13px] text-ink-900 hover:bg-slatey-50 focus-visible:bg-slatey-50 sm:min-h-0";

/** One entry: a button (onClick) or a link (href). Choosing it closes the list. */
export function MoreActionsItem({ onClick, href, icon, testId, children }: { onClick?: () => void; href?: string; icon?: React.ReactNode; testId?: string; children: React.ReactNode }) {
  const close = React.useContext(Close);
  return (
    <li>
      {href ? (
        <Link href={href} className={ITEM} data-testid={testId} onClick={close}>
          {icon}
          {children}
        </Link>
      ) : (
        <button
          type="button"
          className={ITEM}
          data-testid={testId}
          onClick={() => {
            close();
            onClick?.();
          }}
        >
          {icon}
          {children}
        </button>
      )}
    </li>
  );
}
