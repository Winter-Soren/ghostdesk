"use client";
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

/** Native <dialog>: focus trap, Escape and inert background come from the platform. */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-auto w-[min(720px,calc(100vw-2rem))] rounded-sm border border-zinc-800 bg-panel p-0 text-zinc-300 shadow-2xl shadow-black"
    >
      <header className="flex items-center border-b border-zinc-800 px-4 py-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-300">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="ml-auto rounded-sm p-1 text-zinc-500 hover:text-zinc-200">
          <X className="size-4" />
        </button>
      </header>
      <div className="p-4">{open && children}</div>
    </dialog>
  );
}
