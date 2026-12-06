export interface TextPart {
  text: string;
  href?: string;
}

/** Splits an error message into plain text and https links, so a faucet URL in it is clickable. A trailing ")" or "." is not part of the link. */
export function splitLinks(message: string): TextPart[] {
  const parts: TextPart[] = [];
  let from = 0;
  for (const m of message.matchAll(/https:\/\/[^\s)]*[^\s).,]/g)) {
    if (m.index > from) parts.push({ text: message.slice(from, m.index) });
    parts.push({ text: m[0], href: m[0] });
    from = m.index + m[0].length;
  }
  if (from < message.length) parts.push({ text: message.slice(from) });
  return parts;
}
