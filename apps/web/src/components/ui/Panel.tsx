import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function Panel({ title, icon: Icon, actions, className = "", children }: { title: string; icon: LucideIcon; actions?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={`flex min-h-0 flex-col overflow-hidden rounded-sm border border-zinc-800/80 bg-panel ${className}`}>
      <header className="flex h-8 shrink-0 items-center gap-2 border-b border-zinc-800/80 px-3 text-[11px] uppercase tracking-[0.14em] text-zinc-500">
        <Icon aria-hidden className="size-3.5 text-zinc-600" />
        <h2 className="font-semibold text-zinc-400">{title}</h2>
        <div className="ml-auto flex items-center gap-2 normal-case tracking-normal">{actions}</div>
      </header>
      <div className="relative min-h-0 flex-1">{children}</div>
    </section>
  );
}
