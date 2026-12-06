import { Button as BpButton } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { INTENT, type Tone } from "./Pill";

export function Button({ tone = "muted", type = "button", onClick, disabled = false, className, children }:
  { tone?: Tone; type?: "button" | "submit"; onClick?: () => void; disabled?: boolean; className?: string; children: ReactNode }) {
  return <BpButton type={type} intent={INTENT[tone]} disabled={disabled} {...(onClick && { onClick })} {...(className && { className })}><span className="inline-flex items-center gap-1.5">{children}</span></BpButton>;
}
