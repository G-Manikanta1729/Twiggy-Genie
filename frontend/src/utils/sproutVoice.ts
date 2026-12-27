export const MAX_SPROUT_TEXTAREA_HEIGHT = 120;
export const MIN_SPROUT_TEXTAREA_HEIGHT = 28;

export interface SpeechResultEntryLike {
  isFinal?: boolean;
  0: { transcript: string };
}

export function isAndroidDevice(userAgent?: string): boolean {
  const ua =
    userAgent ??
    (typeof navigator !== "undefined" ? navigator.userAgent : "");
  return /\bAndroid\b/i.test(ua);
}

export function normalizeTranscriptWord(word: string): string {
  return word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * Appends new speech transcript to existing typed or spoken text without losing
 * earlier words or duplicating overlapping boundary words.
 */
export function appendUniqueTranscript(base: string, addition: string): string {
  const cleanAdd = addition.trim();
  if (!cleanAdd) return base;
  const cleanBase = base.trimEnd();
  if (!cleanBase) return cleanAdd;

  const baseWords = cleanBase.split(/\s+/);
  const addWords = cleanAdd.split(/\s+/);
  const maxCheck = Math.min(6, baseWords.length, addWords.length);

  let overlap = 0;
  for (let k = maxCheck; k >= 1; k -= 1) {
    let matches = true;
    for (let i = 0; i < k; i += 1) {
      if (
        normalizeTranscriptWord(baseWords[baseWords.length - k + i]) !==
        normalizeTranscriptWord(addWords[i])
      ) {
        matches = false;
        break;
      }
    }
    if (matches) {
      overlap = k;
      break;
    }
  }

  const remaining = addWords.slice(overlap).join(" ").trim();
  if (!remaining) return base;
  return `${cleanBase} ${remaining}`;
}

/**
 * Extracts newly finalized and live interim speech from a Web Speech API result list.
 * Handles Android Chrome quirks where event.results can re-emit earlier final entries
 * starting from index 0 across events.
 */
export function extractSpeechTranscriptChunk(
  results: ArrayLike<SpeechResultEntryLike>,
  resultIndex: number | undefined,
  seenFinalIndices: Set<number>,
): { newFinalText: string; interimText: string } {
  const startIdx = Math.max(0, resultIndex ?? 0);
  let newFinalText = "";
  let interimText = "";

  for (let i = 0; i < results.length; i += 1) {
    const res = results[i];
    const piece = res?.[0]?.transcript?.trim() ?? "";
    if (!piece) continue;

    if (res.isFinal) {
      // Deduplicate finalized result slots already committed in this recognition session
      if (!seenFinalIndices.has(i)) {
        seenFinalIndices.add(i);
        newFinalText = appendUniqueTranscript(newFinalText, piece);
      }
    } else if (i >= startIdx || !seenFinalIndices.has(i)) {
      interimText = appendUniqueTranscript(interimText, piece);
    }
  }

  return {
    newFinalText: newFinalText.trim(),
    interimText: interimText.trim(),
  };
}

export function computeAutoGrowTextareaHeight(
  scrollHeight: number,
  maxHeight = MAX_SPROUT_TEXTAREA_HEIGHT,
  minHeight = MIN_SPROUT_TEXTAREA_HEIGHT,
): { heightPx: number; overflowY: "hidden" | "auto" } {
  const safeScroll = Number.isFinite(scrollHeight) ? scrollHeight : minHeight;
  const clamped = Math.max(minHeight, Math.min(safeScroll, maxHeight));
  return {
    heightPx: clamped,
    overflowY: safeScroll > maxHeight ? "auto" : "hidden",
  };
}

/**
 * Determines whether the textarea should scroll down to keep newly appended
 * text visible, while preserving manual scroll/cursor when editing earlier text.
 */
export function shouldAutoScrollTextarea(
  metrics: {
    scrollTop: number;
    clientHeight: number;
    scrollHeight: number;
    selectionStart: number | null;
    valueLength: number;
  },
  isVoiceAppend: boolean,
): boolean {
  if (isVoiceAppend) return true;
  const distanceFromBottom =
    metrics.scrollHeight - (metrics.scrollTop + metrics.clientHeight);
  const cursorAtEnd =
    metrics.selectionStart === null ||
    metrics.selectionStart >= metrics.valueLength - 1;
  return distanceFromBottom <= 24 || cursorAtEnd;
}
