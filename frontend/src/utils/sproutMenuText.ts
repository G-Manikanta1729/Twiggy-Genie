import type { SproutToolTrace } from "../lib/api";

const MENU_ATTRIBUTE_BULLET_RE =
  /^\s*[-*•]\s*(?:\*\*[^*]+\*\*\s*\((?:ID:\s*)?[A-Z]\d+\)|\*\*?(?:Price|Rating|Prep\s*Time|Spice(?:\s*Level)?|Allergens?|Veg\s*Type|Diet(?:ary)?)\*?\*?\s*:|(?:Price|Rating|Prep\s*Time|Spice(?:\s*Level)?|Allergens?|Veg\s*Type|Diet(?:ary)?)\s*:)/i;

const MENU_DISH_ID_BULLET_RE =
  /^\s*[-*•]\s*[^:\n]{2,80}\((?:ID:\s*)?[A-Z]\d+\)\s*$/i;

const ATTRIBUTE_ONLY_RE =
  /^\s*[-*•]\s*\*?\*?(?:Price|Rating|Prep\s*Time|Spice(?:\s*Level)?|Allergens?|Veg\s*Type|Diet(?:ary)?)\*?\*?\s*:/i;

export function hasRenderedMenuCard(
  toolTraces?: SproutToolTrace[] | null,
): boolean {
  if (!Array.isArray(toolTraces)) return false;
  return toolTraces.some((trace) => {
    if (trace.tool !== "get_menu" || !trace.ok || !trace.data || typeof trace.data !== "object") {
      return false;
    }
    const items = (trace.data as { items?: Array<{ safety?: { safe?: boolean } }> }).items;
    return Array.isArray(items) && items.some((d) => d.safety?.safe !== false);
  });
}

/**
 * When a get_menu structured UI card already renders all safe dishes and metadata,
 * strips redundant flat per-dish attribute bullet dumps emitted by fallback LLMs
 * (e.g. Price/Rating/Prep Time/Spice Level/Allergens bullets), while preserving
 * all intro text, dietary/allergen cautions, follow-up answers, and unstructured prose.
 */
export function compactRedundantMenuText(
  content: string,
  toolTraces?: SproutToolTrace[] | null,
): { text: string; compacted: boolean } {
  if (!content || !hasRenderedMenuCard(toolTraces)) {
    return { text: content, compacted: false };
  }

  const lines = content.replace(/\r\n/g, "\n").split("\n");
  let attrBulletCount = 0;
  for (const line of lines) {
    if (ATTRIBUTE_ONLY_RE.test(line)) {
      attrBulletCount += 1;
    }
  }

  // Leave short summaries, comparisons, and non-enumerated replies completely untouched
  if (attrBulletCount < 4) {
    return { text: content, compacted: false };
  }

  const kept: string[] = [];
  for (const line of lines) {
    if (MENU_ATTRIBUTE_BULLET_RE.test(line) || MENU_DISH_ID_BULLET_RE.test(line)) {
      continue;
    }
    kept.push(line);
  }

  const cleaned = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!cleaned) {
    return {
      text: "Here is the structured menu above with prices, ratings, prep time, spice level, allergen tags, and Add/Compare actions. Let me know which dish you'd like to explore or add to your cart.",
      compacted: true,
    };
  }

  return { text: cleaned, compacted: true };
}

const VALID_SEPARATOR_RE = /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/;
const PARTIAL_SEPARATOR_RE = /^\|[\s:|-]*$/;

function looksLikeTableRowCandidate(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  const pipeCount = (trimmed.match(/\|/g) ?? []).length;
  return trimmed.startsWith("|") || pipeCount >= 2;
}

/**
 * Detects an unfinished trailing Markdown table during live token streaming (e.g., header
 * row arrived before its separator, or partial separator `| ---` mid-chunk) so the UI can
 * buffer only that incomplete tail smoothly instead of flashing raw pipe syntax.
 */
export function detectIncompleteTrailingTable(content: string): {
  hasTrailingPartialTable: boolean;
  completedPrefix: string;
} {
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");

  // Track fence state across the buffer so pipes inside code blocks are untouched
  let inCodeFence = false;
  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      inCodeFence = !inCodeFence;
    }
  }
  if (inCodeFence) {
    return { hasTrailingPartialTable: false, completedPrefix: content };
  }

  // Find last non-empty trailing line(s)
  let end = lines.length - 1;
  while (end >= 0 && lines[end]!.trim() === "") {
    end -= 1;
  }
  if (end < 0) {
    return { hasTrailingPartialTable: false, completedPrefix: content };
  }

  const last = lines[end]!.trim();
  const prev = end >= 1 ? lines[end - 1]!.trim() : "";

  // Case 1: Header row arrived at tail with no separator line yet
  if (looksLikeTableRowCandidate(last) && !VALID_SEPARATOR_RE.test(last)) {
    const isAlreadyInsideValidTable = (() => {
      for (let idx = end - 1; idx >= 0; idx -= 1) {
        const cur = lines[idx]!.trim();
        if (!cur) return false;
        if (VALID_SEPARATOR_RE.test(cur)) return true;
        if (!looksLikeTableRowCandidate(cur)) return false;
      }
      return false;
    })();

    if (!isAlreadyInsideValidTable) {
      return {
        hasTrailingPartialTable: true,
        completedPrefix: lines.slice(0, end).join("\n").trimEnd(),
      };
    }
  }

  // Case 2: Header + separator (complete or partial) at tail with no data row yet
  if (
    looksLikeTableRowCandidate(prev) &&
    (PARTIAL_SEPARATOR_RE.test(last) || VALID_SEPARATOR_RE.test(last))
  ) {
    return {
      hasTrailingPartialTable: true,
      completedPrefix: lines.slice(0, end - 1).join("\n").trimEnd(),
    };
  }

  return { hasTrailingPartialTable: false, completedPrefix: content };
}
