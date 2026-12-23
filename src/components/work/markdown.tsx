import * as React from "react";
import { cn } from "@/lib/utils";

/** Web addresses and paths inside the app. Anything else, such as javascript:, stays plain text. */
function safeHref(raw: string): string | null {
  if (/^\/(?![/\\])/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch { return null; }
}

const INLINE = /`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s]+\)/g;

function inline(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const t = m[0], key = m.index;
    if (key > last) out.push(text.slice(last, key));
    if (t.startsWith("`")) out.push(<code key={key} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em]">{t.slice(1, -1)}</code>);
    else if (t.startsWith("**")) out.push(<strong key={key} className="font-semibold">{t.slice(2, -2)}</strong>);
    else if (t.startsWith("*")) out.push(<em key={key}>{t.slice(1, -1)}</em>);
    else {
      const split = t.indexOf("](");
      const href = safeHref(t.slice(split + 2, -1));
      const label = t.slice(1, split);
      out.push(href ? <a key={key} href={href} {...(href.startsWith("/") ? {} : { target: "_blank", rel: "noopener noreferrer" })} className="text-primary underline underline-offset-4">{label}</a> : t);
    }
    last = key + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const HEADING = ["mt-8 text-[20px] font-semibold tracking-[-0.02em]", "mt-6 text-[17px] font-semibold tracking-[-0.01em]", "mt-5 text-[15px] font-semibold"];
const BULLET = /^\s*[-*]\s+/, NUMBER = /^\s*\d+\.\s+/, STARTS_BLOCK = /^(#{1,3}\s|```|>|\s*[-*]\s|\s*\d+\.\s)/;

/**
 * A small Markdown subset built from React elements: headings, lists, quotes, code, bold, italic
 * and links. Text is never turned into HTML, so nothing typed on a page can run as script.
 */
export function Markdown({ source }: { source: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length) {
    const key = i, line = lines[i];
    if (line.startsWith("```")) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) code.push(lines[i]);
      i++;
      blocks.push(<pre key={key} className="my-4 overflow-x-auto rounded-lg border bg-muted/50 p-4 font-mono text-[13px]">{code.join("\n")}</pre>);
      continue;
    }
    const h = /^(#{1,3})\s+(.*)/.exec(line);
    if (h) {
      const level = h[1].length;
      blocks.push(React.createElement(`h${level + 1}`, { key, className: HEADING[level - 1] }, inline(h[2])));
      i++;
      continue;
    }
    const bullet = [BULLET, NUMBER].find(re => re.test(line));
    if (bullet) {
      const items: string[] = [];
      for (; i < lines.length && bullet.test(lines[i]); i++) items.push(lines[i].replace(bullet, ""));
      const List = bullet === NUMBER ? "ol" : "ul";
      blocks.push(<List key={key} className={cn("my-3 space-y-1 pl-6", bullet === NUMBER ? "list-decimal" : "list-disc")}>{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</List>);
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      for (; i < lines.length && lines[i].startsWith(">"); i++) quote.push(lines[i].replace(/^>\s?/, ""));
      blocks.push(<blockquote key={key} className="my-4 border-l-2 border-primary pl-4 text-muted-foreground">{inline(quote.join(" "))}</blockquote>);
      continue;
    }
    if (/^---+$/.test(line.trim())) { blocks.push(<hr key={key} className="my-6" />); i++; continue; }
    if (!line.trim()) { i++; continue; }
    // The first line always belongs to this paragraph, so an odd line can't stop the loop from moving on.
    const text = [line];
    for (i++; i < lines.length && lines[i].trim() && !STARTS_BLOCK.test(lines[i]); i++) text.push(lines[i]);
    blocks.push(<p key={key} className="my-3">{inline(text.join(" "))}</p>);
  }
  return <div className="break-words text-[15px] leading-7">{blocks}</div>;
}
