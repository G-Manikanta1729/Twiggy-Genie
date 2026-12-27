import type { ReactNode } from "react";
import { detectIncompleteTrailingTable } from "../utils/sproutMenuText";

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith("/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://")
  );
}

function renderInline(text: string): ReactNode[] {
  // Tokenize bold, italic, inline code, and safe markdown links
  const pattern =
    /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  const parts = text.split(pattern);

  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink-950">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-surface-canvas px-1 py-0.5 font-mono text-[11px] text-ink-900"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const label = linkMatch[1]!;
      const href = linkMatch[2]!;
      if (isSafeUrl(href)) {
        return (
          <a
            key={idx}
            href={href}
            target={href.startsWith("http") ? "_blank" : undefined}
            rel={href.startsWith("http") ? "noopener noreferrer" : undefined}
            className="font-semibold text-sprout-700 underline"
          >
            {label}
          </a>
        );
      }
      return <span key={idx}>{label}</span>;
    }
    return <span key={idx}>{part}</span>;
  });
}

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(line.trim());
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function SafeMarkdown({
  content,
  isStreaming = false,
}: {
  content: string;
  isStreaming?: boolean;
}) {
  const streamingSplit = isStreaming
    ? detectIncompleteTrailingTable(content)
    : { hasTrailingPartialTable: false, completedPrefix: content };
  const effectiveContent = streamingSplit.completedPrefix;
  const lines = effectiveContent.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre
          key={blocks.length}
          className="my-1.5 overflow-x-auto rounded-lg bg-ink-950 p-2.5 font-mono text-[11px] text-white"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // Markdown table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1] ?? "")
    ) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (
        i < lines.length &&
        (lines[i] ?? "").trim().includes("|") &&
        (lines[i] ?? "").trim().length > 0
      ) {
        rows.push(splitTableRow(lines[i] ?? ""));
        i += 1;
      }
      blocks.push(
        <div
          key={blocks.length}
          className="my-2 max-w-full overflow-x-auto rounded-xl border border-surface-border bg-surface-canvas/50"
        >
          <table className="min-w-full border-collapse text-left text-[11px]">
            <thead>
              <tr className="border-b border-surface-border bg-white">
                {headers.map((h, idx) => (
                  <th key={idx} className="px-2.5 py-1.5 font-bold text-ink-950">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="border-b border-surface-border/60 last:border-none"
                >
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 text-ink-700">
                      {renderInline(row[cIdx] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Horizontal rule
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push(
        <hr key={blocks.length} className="my-2 border-surface-border" />,
      );
      i += 1;
      continue;
    }

    // Headings (h1 - h4)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const text = headingMatch[2]!;
      blocks.push(
        <p
          key={blocks.length}
          className={`font-display font-bold text-ink-950 ${
            level === 1 ? "text-sm" : level === 2 ? "text-[13px]" : "text-xs"
          } mt-2 mb-0.5`}
        >
          {renderInline(text)}
        </p>,
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith("> ")) {
      blocks.push(
        <blockquote
          key={blocks.length}
          className="my-1 border-l-2 border-sprout-500 pl-2.5 text-ink-700 italic"
        >
          {renderInline(trimmed.slice(2))}
        </blockquote>,
      );
      i += 1;
      continue;
    }

    // Unordered list (preserving nested bullet indentation)
    if (/^[-*]\s+/.test(trimmed)) {
      const items: Array<{ text: string; subItems: string[] }> = [];
      let baseIndent: number | null = null;
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? "").trim())) {
        const rawLine = lines[i] ?? "";
        const indent = rawLine.length - rawLine.trimStart().length;
        const itemText = rawLine.trim().replace(/^[-*]\s+/, "");
        if (baseIndent === null) {
          baseIndent = indent;
        }
        if (indent > baseIndent && items.length > 0) {
          items[items.length - 1]!.subItems.push(itemText);
        } else {
          items.push({ text: itemText, subItems: [] });
        }
        i += 1;
      }
      blocks.push(
        <ul key={blocks.length} className="my-1 list-disc space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>
              <span>{renderInline(item.text)}</span>
              {item.subItems.length > 0 && (
                <ul className="mt-0.5 list-[circle] space-y-0.5 pl-4 text-ink-600">
                  {item.subItems.map((sub, sIdx) => (
                    <li key={sIdx}>{renderInline(sub)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list (supporting nested unordered sub-bullets cleanly)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: Array<{ text: string; subItems: string[] }> = [];
      let baseIndent: number | null = null;
      while (i < lines.length) {
        const rawLine = lines[i] ?? "";
        const curTrim = rawLine.trim();
        const indent = rawLine.length - rawLine.trimStart().length;
        if (/^\d+\.\s+/.test(curTrim)) {
          if (baseIndent === null) baseIndent = indent;
          items.push({
            text: curTrim.replace(/^\d+\.\s+/, ""),
            subItems: [],
          });
          i += 1;
          continue;
        }
        if (
          /^[-*]\s+/.test(curTrim) &&
          baseIndent !== null &&
          indent > baseIndent &&
          items.length > 0
        ) {
          items[items.length - 1]!.subItems.push(
            curTrim.replace(/^[-*]\s+/, ""),
          );
          i += 1;
          continue;
        }
        break;
      }
      blocks.push(
        <ol key={blocks.length} className="my-1 list-decimal space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>
              <span>{renderInline(item.text)}</span>
              {item.subItems.length > 0 && (
                <ul className="mt-0.5 list-[circle] space-y-0.5 pl-4 text-ink-600">
                  {item.subItems.map((sub, sIdx) => (
                    <li key={sIdx}>{renderInline(sub)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    blocks.push(
      <p key={blocks.length} className="my-0.5 leading-relaxed">
        {renderInline(trimmed)}
      </p>,
    );
    i += 1;
  }

  return (
    <div className="space-y-1 text-xs">
      {blocks}
      {streamingSplit.hasTrailingPartialTable && (
        <div
          data-testid="streaming-table-placeholder"
          className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-surface-border bg-surface-canvas px-2.5 py-1 text-[11px] font-medium text-ink-500"
        >
          Preparing comparison table...
        </div>
      )}
    </div>
  );
}
