"use client";
import { Dialog, DialogBody } from "@blueprintjs/core";
import type { ReactNode } from "react";

/** Blueprint Dialog: focus trap, Escape and the backdrop come from the toolkit. Mounted under the Theme root so it follows night/day. */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return (
    <Dialog isOpen={open} onClose={onClose} title={title} style={{ width: "min(720px, calc(100vw - 2rem))" }} portalClassName="gd-root" className="gd-dialog">
      <DialogBody>{open && children}</DialogBody>
    </Dialog>
  );
}
