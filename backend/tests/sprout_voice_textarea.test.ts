import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_SPROUT_TEXTAREA_HEIGHT,
  MIN_SPROUT_TEXTAREA_HEIGHT,
  appendUniqueTranscript,
  computeAutoGrowTextareaHeight,
  extractSpeechTranscriptChunk,
  isAndroidDevice,
  shouldAutoScrollTextarea,
  type SpeechResultEntryLike,
} from "../../frontend/src/utils/sproutVoice";

function entry(transcript: string, isFinal: boolean): SpeechResultEntryLike {
  return {
    isFinal,
    0: { transcript },
  };
}

describe("sproutVoice helpers", () => {
  it("detects Android user agents accurately without matching desktop or iOS", () => {
    assert.equal(
      isAndroidDevice(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
      ),
      true,
    );
    assert.equal(
      isAndroidDevice(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      ),
      false,
    );
    assert.equal(
      isAndroidDevice(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      ),
      false,
    );
  });

  it("preserves existing typed text and deduplicates overlapping transcript boundaries", () => {
    assert.equal(appendUniqueTranscript("", "order paneer tikka"), "order paneer tikka");
    assert.equal(appendUniqueTranscript("   ", "   "), "   ");
    assert.equal(
      appendUniqueTranscript("Please add", "masala dosa"),
      "Please add masala dosa",
    );
    assert.equal(
      appendUniqueTranscript("order spicy paneer", "spicy paneer under 300"),
      "order spicy paneer under 300",
    );
    assert.equal(
      appendUniqueTranscript("order spicy paneer", "Order, Spicy Paneer!"),
      "order spicy paneer",
    );
    assert.equal(
      appendUniqueTranscript("Find veg biryani", "near Indiranagar"),
      "Find veg biryani near Indiranagar",
    );
  });

  it("handles standard incremental Web Speech API results cleanly", () => {
    const seen = new Set<number>();

    const r1 = extractSpeechTranscriptChunk(
      [entry("order masala", false)],
      0,
      seen,
    );
    assert.equal(r1.newFinalText, "");
    assert.equal(r1.interimText, "order masala");

    const r2 = extractSpeechTranscriptChunk(
      [entry("order masala dosa", true)],
      0,
      seen,
    );
    assert.equal(r2.newFinalText, "order masala dosa");
    assert.equal(r2.interimText, "");

    const r3 = extractSpeechTranscriptChunk(
      [entry("order masala dosa", true), entry("with filter coffee", true)],
      1,
      seen,
    );
    assert.equal(r3.newFinalText, "with filter coffee");
    assert.equal(r3.interimText, "");
  });

  it("deduplicates cumulative Android Chrome result lists and supports restarted segments", () => {
    const seen = new Set<number>();

    const ev1 = extractSpeechTranscriptChunk(
      [entry("show me vegetarian", true)],
      0,
      seen,
    );
    assert.equal(ev1.newFinalText, "show me vegetarian");
    assert.equal(ev1.interimText, "");

    // Android Chrome often resets resultIndex to 0 and re-sends slot 0 alongside new slot 1
    const ev2 = extractSpeechTranscriptChunk(
      [entry("show me vegetarian", true), entry("biryani", false)],
      0,
      seen,
    );
    assert.equal(ev2.newFinalText, "");
    assert.equal(ev2.interimText, "biryani");

    const ev3 = extractSpeechTranscriptChunk(
      [entry("show me vegetarian", true), entry("biryani under 300", true)],
      0,
      seen,
    );
    assert.equal(ev3.newFinalText, "biryani under 300");
    assert.equal(ev3.interimText, "");

    // Simulated recognition restart: caller clears seenFinalIndices when segment restarts at index 0
    seen.clear();
    const ev4 = extractSpeechTranscriptChunk(
      [entry("no peanuts please", true)],
      0,
      seen,
    );
    assert.equal(ev4.newFinalText, "no peanuts please");
    assert.equal(ev4.interimText, "");
  });

  it("clamps auto-grow textarea height between min and max and toggles overflowY", () => {
    assert.deepEqual(computeAutoGrowTextareaHeight(12), {
      heightPx: MIN_SPROUT_TEXTAREA_HEIGHT,
      overflowY: "hidden",
    });
    assert.deepEqual(computeAutoGrowTextareaHeight(68), {
      heightPx: 68,
      overflowY: "hidden",
    });
    assert.deepEqual(computeAutoGrowTextareaHeight(MAX_SPROUT_TEXTAREA_HEIGHT), {
      heightPx: MAX_SPROUT_TEXTAREA_HEIGHT,
      overflowY: "hidden",
    });
    assert.deepEqual(computeAutoGrowTextareaHeight(240), {
      heightPx: MAX_SPROUT_TEXTAREA_HEIGHT,
      overflowY: "auto",
    });
    assert.deepEqual(computeAutoGrowTextareaHeight(Number.NaN), {
      heightPx: MIN_SPROUT_TEXTAREA_HEIGHT,
      overflowY: "hidden",
    });
  });

  it("auto-scrolls on voice append or bottom editing, but respects manual scroll-up", () => {
    assert.equal(
      shouldAutoScrollTextarea(
        {
          scrollTop: 0,
          clientHeight: 120,
          scrollHeight: 300,
          selectionStart: 5,
          valueLength: 200,
        },
        true,
      ),
      true,
    );

    assert.equal(
      shouldAutoScrollTextarea(
        {
          scrollTop: 170,
          clientHeight: 120,
          scrollHeight: 300,
          selectionStart: 100,
          valueLength: 200,
        },
        false,
      ),
      true,
    );

    assert.equal(
      shouldAutoScrollTextarea(
        {
          scrollTop: 20,
          clientHeight: 120,
          scrollHeight: 300,
          selectionStart: 199,
          valueLength: 200,
        },
        false,
      ),
      true,
    );

    assert.equal(
      shouldAutoScrollTextarea(
        {
          scrollTop: 20,
          clientHeight: 120,
          scrollHeight: 300,
          selectionStart: 15,
          valueLength: 200,
        },
        false,
      ),
      false,
    );
  });
});
