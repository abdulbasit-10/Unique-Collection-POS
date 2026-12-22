"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { Text } from "./language";

export function CounterSidebar({ brand, children, store }: { brand: ReactNode; children: ReactNode; store: ReactNode }) {
  const [open, setOpen] = useState(false);
  const controlsId = useId();
  const toggle = useRef<HTMLButtonElement>(null);

  return <aside className="sidebar no-print" onKeyDown={(event) => {
    if (event.key !== "Escape" || !open) return;
    setOpen(false);
    toggle.current?.focus();
  }}>
    {brand}
    <button ref={toggle} className="sidebar-toggle" type="button" aria-expanded={open} aria-controls={controlsId} onClick={() => setOpen(!open)}>
      {open ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
      <Text>Menu</Text>
    </button>
    <div id={controlsId} className="sidebar-links" data-open={open} onClick={(event) => {
      if (!(event.target instanceof Element) || !event.target.closest("a[href], button")) return;
      if (open) {
        setOpen(false);
        toggle.current?.focus();
      }
    }}>
      {children}
    </div>
    {store}
  </aside>;
}
