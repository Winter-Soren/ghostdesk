"use client";
import { Tag } from "@blueprintjs/core";
import { GRADE_TOKEN, STATUS, type Status } from "./useTokens";

/** An agent's standing with the CEO. Blueprint Tag, minimal, coloured by the status token. */
export function StatusTag({ status }: { status: Status }) {
  const s = STATUS[status];
  return <Tag minimal className="gd-tag" style={{ ["--gd-c" as string]: `var(--${s.token})` }}>{s.label}</Tag>;
}

/** Credit tier (AAA…D) with the 300–850 score. */
export function GradeTag({ grade, score }: { grade: string; score?: number }) {
  return (
    <Tag minimal className="gd-tag gd-tag--mono" style={{ ["--gd-c" as string]: `var(--${GRADE_TOKEN[grade] ?? "ink-3"})` }}>
      {grade}{score !== undefined ? ` ${score}` : ""}
    </Tag>
  );
}
