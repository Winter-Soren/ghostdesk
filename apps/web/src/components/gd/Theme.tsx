"use client";
import { Classes, HotkeysProvider } from "@blueprintjs/core";
import { useEffect, useState, type ReactNode } from "react";

/** Wraps a view: sets Blueprint's dark class when the page's data-theme is night, and the system font. Put it once around your app (layout.tsx). */
export function Theme({ children, className = "" }: { children: ReactNode; className?: string }) {
  const [night, setNight] = useState(true);
  useEffect(() => {
    const sync = () => setNight((document.documentElement.dataset.theme ?? "night") !== "day");
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);
  return <div className={`gd-root ${night ? Classes.DARK : ""} ${className}`}><HotkeysProvider>{children}</HotkeysProvider></div>;
}
