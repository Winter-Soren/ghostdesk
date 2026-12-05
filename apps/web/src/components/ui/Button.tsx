import type { ButtonHTMLAttributes } from "react";
import { TONES, type Tone } from "./Pill";

export function Button({ tone = "muted", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex h-7 items-center whitespace-nowrap gap-1.5 rounded-sm border px-2.5 text-[11px] font-semibold uppercase tracking-wider transition hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-40 ${TONES[tone]} ${className}`}
    />
  );
}
