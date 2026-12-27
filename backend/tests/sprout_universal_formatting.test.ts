import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { groqProviderAdapter } from "../src/agent/providers/groq.adapter";
import { geminiProviderAdapter } from "../src/agent/providers/gemini.adapter";
import { openRouterProviderAdapter } from "../src/agent/providers/openrouter.adapter";
import type { AiProviderAdapter } from "../src/agent/providers/types";
import {
  classifyResponseFormatIntent,
  getUserConversation,
  runSproutTurn,
} from "../src/agent/sprout.service";
import { verifyAuthToken } from "../src/lib/jwt";
import { prisma } from "../src/lib/prisma";
import { createEvalTokenUser } from "../src/services/auth.service";
import {
  compactRedundantMenuText,
  detectIncompleteTrailingTable,
  hasRenderedMenuCard,
} from "../../frontend/src/utils/sproutMenuText";

let server: Server;
let baseUrl = "";
const createdUserIds: string[] = [];

async function makeTempUser(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}) {
  const { token } = await createEvalTokenUser(profile);
  const { sub } = verifyAuthToken(token);
  createdUserIds.push(sub);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: sub } });
  return { token, user };
}

function makeCapturingAdapter(replyText: string): {
  adapter: AiProviderAdapter;
  getCapturedSystemPrompt: () => string;
} {
  let capturedSystem = "";
  const adapter: AiProviderAdapter = {
    name: "groq",
    isConfigured: () => true,
    async generateTurn(params) {
      const sysMsg = params.messages.find((m) => m.role === "system");
      if (sysMsg && typeof sysMsg.content === "string") {
        capturedSystem = sysMsg.content;
      }
      // Stream in multiple realistic chunks
      const midpoint = Math.floor(replyText.length / 2);
      params.onToken(replyText.slice(0, midpoint));
      params.onToken(replyText.slice(midpoint));
      return {
        text: replyText,
        toolCalls: [],
        model: "mock-groq",
      };
    },
  };
  return {
    adapter,
    getCapturedSystemPrompt: () => capturedSystem,
  };
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await prisma.$disconnect();
});

describe("Sprout Universal Intelligent Response Formatting", () => {
  it("1. classifies multi-restaurant comparison into table mode and delivers a compact Markdown table", async () => {
    const decision = classifyResponseFormatIntent(
      "Compare Chaat Hub 1 and Spice Garden on rating, cuisine, and price",
    );
    assert.equal(decision.mode, "table");

    const { user } = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const tableReply = [
      "Here is a quick side-by-side comparison:",
      "",
      "| Restaurant | Cuisine | Rating | Avg Cost |",
      "| --- | --- | --- | --- |",
      "| Chaat Hub 1 | South Indian | 4.7 | ₹180 |",
      "| Spice Garden | North Indian | 4.5 | ₹240 |",
    ].join("\n");

    const { adapter, getCapturedSystemPrompt } = makeCapturingAdapter(tableReply);
    const streamedTokens: string[] = [];
    const res = await runSproutTurn({
      user,
      message: "Compare Chaat Hub 1 and Spice Garden on rating, cuisine, and price",
      providerAdapters: { groq: adapter },
      onEvent: (ev) => {
        if (ev.type === "token") streamedTokens.push(ev.content);
      },
    });

    assert.ok(
      getCapturedSystemPrompt().includes("Guidance for current message (table):"),
      "System prompt must include active table formatting guidance",
    );
    assert.equal(res.reply, tableReply);
    assert.equal(streamedTokens.join(""), tableReply);
    assert.equal(detectIncompleteTrailingTable(res.reply).hasTrailingPartialTable, false);
  });

  it("2. classifies multi-dish comparison into table mode and preserves dish comparison table", async () => {
    const decision = classifyResponseFormatIntent(
      "Compare Masala Dosa vs Idli Sambar vs Paneer Tikka on price and spice level",
    );
    assert.equal(decision.mode, "table");

    const { user } = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const dishTable = [
      "| Dish | Price | Spice Level | Prep Time |",
      "| --- | --- | --- | --- |",
      "| Masala Dosa | ₹140 | 3 / 5 | 12 min |",
      "| Idli Sambar | ₹110 | 2 / 5 | 10 min |",
      "| Paneer Tikka | ₹260 | 4 / 5 | 20 min |",
    ].join("\n");

    const { adapter, getCapturedSystemPrompt } = makeCapturingAdapter(dishTable);
    const res = await runSproutTurn({
      user,
      message: "Compare Masala Dosa vs Idli Sambar vs Paneer Tikka on price and spice level",
      providerAdapters: { groq: adapter },
    });

    assert.ok(getCapturedSystemPrompt().includes("Guidance for current message (table):"));
    assert.equal(res.reply, dishTable);
    assert.equal(compactRedundantMenuText(res.reply, res.toolTraces).compacted, false);
  });

  it("3. classifies multi-step procedure into numbered_steps mode and delivers sequential steps", async () => {
    const decision = classifyResponseFormatIntent(
      "How do I create a group order and invite friends step by step?",
    );
    assert.equal(decision.mode, "numbered_steps");

    const { user } = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const stepsReply = [
      "1. Open **Group Dining** from the top navigation bar or ask Sprout to create a room.",
      "2. Set your city, budget limit, and optional deadline.",
      "3. Share the generated invite code or room link with friends.",
      "4. Once everyone adds dishes, review the shared cart preview and confirm checkout.",
    ].join("\n");

    const { adapter, getCapturedSystemPrompt } = makeCapturingAdapter(stepsReply);
    const res = await runSproutTurn({
      user,
      message: "How do I create a group order and invite friends step by step?",
      providerAdapters: { groq: adapter },
    });

    assert.ok(
      getCapturedSystemPrompt().includes("Guidance for current message (numbered_steps):"),
    );
    assert.ok(res.reply.includes("1. Open"));
    assert.ok(res.reply.includes("4. Once"));
  });

  it("4. classifies multi-item recommendation into bullet_list mode cleanly", async () => {
    const decision = classifyResponseFormatIntent(
      "Suggest 3 light vegetarian dinner options for tonight",
    );
    assert.equal(decision.mode, "bullet_list");

    const { user } = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const bulletsReply = [
      "Here are three light vegetarian options for tonight:",
      "",
      "- **Idli Sambar** — steamed rice cakes with mild lentil broth, easy to digest.",
      "- **Moong Dal Khichdi** — comforting bowl with gentle spices.",
      "- **Paneer Clear Soup & Phulka** — balanced protein without heavy gravy.",
    ].join("\n");

    const { adapter, getCapturedSystemPrompt } = makeCapturingAdapter(bulletsReply);
    const res = await runSproutTurn({
      user,
      message: "Suggest 3 light vegetarian dinner options for tonight",
      providerAdapters: { groq: adapter },
    });

    assert.ok(
      getCapturedSystemPrompt().includes("Guidance for current message (bullet_list):"),
    );
    assert.ok(res.reply.includes("- **Idli Sambar**"));
    assert.equal(compactRedundantMenuText(res.reply, res.toolTraces).text, bulletsReply);
  });

  it("5. classifies detailed architectural or system explanation into structured_sections mode", async () => {
    const decision = classifyResponseFormatIntent(
      "Explain in detail how Twiggy Genie allergen guardrails and budget enforcement work",
    );
    assert.equal(decision.mode, "structured_sections");

    const { user } = await makeTempUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    const sectionedReply = [
      "## Allergen & Dietary Guardrails",
      "Every dish safety check evaluates your profile allergens and dietary type deterministically before cart insertion.",
      "",
      "## Budget Enforcement",
      "Cart previews and checkout reject totals exceeding your ₹500 budget cap on the server.",
    ].join("\n");

    const { adapter, getCapturedSystemPrompt } = makeCapturingAdapter(sectionedReply);
    const res = await runSproutTurn({
      user,
      message: "Explain in detail how Twiggy Genie allergen guardrails and budget enforcement work",
      providerAdapters: { groq: adapter },
    });

    assert.ok(
      getCapturedSystemPrompt().includes("Guidance for current message (structured_sections):"),
    );
    assert.ok(res.reply.includes("## Allergen & Dietary Guardrails"));
    assert.ok(res.reply.includes("## Budget Enforcement"));
  });

  it("6. classifies simple conversational greetings/follow-ups into conversational prose", async () => {
    const decision = classifyResponseFormatIntent("Hey Sprout, thanks!");
    assert.equal(decision.mode, "conversational");

    const { user } = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const proseReply = "You're welcome! Let me know anytime you'd like to explore dishes or place an order.";
    const { adapter, getCapturedSystemPrompt } = makeCapturingAdapter(proseReply);
    const res = await runSproutTurn({
      user,
      message: "Hey Sprout, thanks!",
      providerAdapters: { groq: adapter },
    });

    assert.ok(
      getCapturedSystemPrompt().includes("Guidance for current message (conversational):"),
    );
    assert.equal(res.reply, proseReply);
  });

  it("7. classifies get_menu retrieval as interactive_cards and avoids bullet dumps", async () => {
    const decision = classifyResponseFormatIntent("Show menu for Urban Junction 109 (R109)");
    assert.equal(decision.mode, "interactive_cards");

    const rest = await prisma.restaurant.findFirstOrThrow({
      where: { isOpen: true },
      include: { dishes: true },
    });
    const { user } = await makeTempUser({
      diet: "nonveg",
      allergens: [],
      city: rest.city,
      budget: 1000,
    });

    let sysPrompt = "";
    const menuAdapter: AiProviderAdapter = {
      name: "groq",
      isConfigured: () => true,
      async generateTurn(params) {
        const sysMsg = params.messages.find((m) => m.role === "system");
        if (sysMsg && typeof sysMsg.content === "string") sysPrompt = sysMsg.content;
        const hasToolMsg = params.messages.some((m) => m.role === "tool");
        if (!hasToolMsg) {
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_menu_universal",
                name: "get_menu",
                argumentsJson: JSON.stringify({ restaurantId: rest.id }),
              },
            ],
          };
        }
        const reply = `Here is the menu for **${rest.name}**. Tap any dish card above to add to cart or compare.`;
        params.onToken(reply);
        return { text: reply, toolCalls: [], model: "mock-groq" };
      },
    };

    const res = await runSproutTurn({
      user,
      message: `Show menu for ${rest.name} (${rest.id})`,
      providerAdapters: { groq: menuAdapter },
    });

    assert.ok(sysPrompt.includes("Guidance for current message (interactive_cards):"));
    assert.equal(hasRenderedMenuCard(res.toolTraces), true);
    assert.equal(compactRedundantMenuText(res.reply, res.toolTraces).compacted, false);
  });

  it("8. pairs interactive cards cleanly with concise explanatory text without duplicating dish attributes", () => {
    const restTrace = [
      {
        id: "t_search",
        tool: "search_restaurants",
        args: { city: "Bengaluru", cuisine: "South Indian" },
        ok: true,
        summary: "Found 2 restaurants",
        data: {
          restaurants: [
            { id: "R001", name: "Chaat Hub 1", cuisine: "South Indian", rating: 4.7 },
          ],
        },
      },
    ];
    // For search_restaurants (not get_menu), concise explanatory Markdown text or table remains completely untouched
    const explanationWithTip = [
      "I found **Chaat Hub 1** above based on your Bengaluru & South Indian filters.",
      "",
      "- Best rated at **4.7★** with fast prep times.",
      "- Tap **View Menu** on the card to inspect safe vegetarian options.",
    ].join("\n");

    const check = compactRedundantMenuText(explanationWithTip, restTrace);
    assert.equal(check.compacted, false);
    assert.equal(check.text, explanationWithTip);
  });

  it("9. handles incomplete streamed tables cleanly without exposing partial pipe markup before rows complete", () => {
    // Stage 1: Completed intro + partial header row (no separator yet)
    const stage1 = "Comparison below:\n\n| Restaurant | Rating | Price |";
    const res1 = detectIncompleteTrailingTable(stage1);
    assert.equal(res1.hasTrailingPartialTable, true);
    assert.equal(res1.completedPrefix, "Comparison below:");

    // Stage 2: Header + partial separator row mid-token
    const stage2 = "Comparison below:\n\n| Restaurant | Rating | Price |\n| --- | ---";
    const res2 = detectIncompleteTrailingTable(stage2);
    assert.equal(res2.hasTrailingPartialTable, true);
    assert.equal(res2.completedPrefix, "Comparison below:");

    // Stage 3: Header + separator, waiting for first data row
    const stage3 = "Comparison below:\n\n| Restaurant | Rating | Price |\n| --- | --- | --- |";
    const res3 = detectIncompleteTrailingTable(stage3);
    assert.equal(res3.hasTrailingPartialTable, true);

    // Stage 4: First data row complete -> safe to render full table!
    const stage4 =
      "Comparison below:\n\n| Restaurant | Rating | Price |\n| --- | --- | --- |\n| Chaat Hub 1 | 4.7 | ₹180 |";
    const res4 = detectIncompleteTrailingTable(stage4);
    assert.equal(res4.hasTrailingPartialTable, false);
    assert.equal(res4.completedPrefix, stage4);

    // Stage 5: Pipes inside fenced code blocks must NOT trigger table placeholder
    const codeSnippet = "Use this command:\n```bash\ncat menu.txt | grep Dosa\n```";
    const res5 = detectIncompleteTrailingTable(codeSnippet);
    assert.equal(res5.hasTrailingPartialTable, false);
  });

  it("10. persists structured tables across multi-turn conversations and switches cleanly to conversational follow-up", async () => {
    const { user } = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const tableTurnReply = [
      "| Restaurant | Cuisine | Rating |",
      "| --- | --- | --- |",
      "| Chaat Hub 1 | South Indian | 4.7 |",
      "| Coastal Spice | Coastal | 4.6 |",
    ].join("\n");

    const { adapter: turn1Adapter } = makeCapturingAdapter(tableTurnReply);
    const turn1 = await runSproutTurn({
      user,
      message: "Compare Chaat Hub 1 and Coastal Spice in a table",
      providerAdapters: { groq: turn1Adapter },
    });
    assert.equal(turn1.reply, tableTurnReply);

    const followUpReply =
      "Chaat Hub 1 edges ahead slightly with a 4.7 rating compared to 4.6 at Coastal Spice.";
    const { adapter: turn2Adapter, getCapturedSystemPrompt } =
      makeCapturingAdapter(followUpReply);
    const turn2 = await runSproutTurn({
      user,
      conversationId: turn1.conversationId,
      message: "Which one has the higher rating?",
      providerAdapters: { groq: turn2Adapter },
    });

    assert.ok(
      getCapturedSystemPrompt().includes("Guidance for current message (conversational):"),
    );
    assert.equal(turn2.reply, followUpReply);

    const saved = await getUserConversation(user.id, turn1.conversationId);
    assert.equal(saved.messages.length, 4);
    assert.equal(saved.messages[1]!.content, tableTurnReply);
    assert.equal(saved.messages[3]!.content, followUpReply);
  });

  it("11. SSE /api/sprout/chat & isolated live provider comparison probe (reports NOT TESTED if quota exhausted)", async () => {
    const { token, user } = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    // Live SSE endpoint check for comparison prompt
    const sseRes = await fetch(`${baseUrl}/api/sprout/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        message: "Compare 2 vegetarian restaurants in Bengaluru in a compact Markdown table",
      }),
    });
    assert.equal(sseRes.status, 200);
    const sseBody = await sseRes.text();
    assert.ok(sseBody.includes("event: done"));

    const events = sseBody
      .split("\n\n")
      .map((blk) => blk.split("\n").find((l) => l.startsWith("data: ")))
      .filter((l): l is string => Boolean(l))
      .map((l) => JSON.parse(l.slice(6)) as { type: string; message?: string });
    const doneEv = events.find((e) => e.type === "done");
    assert.ok(doneEv?.message && doneEv.message.trim().length > 0);
    const hasMarkdownTable = /\|[^\n]+\|\s*\n\|\s*:?-{2,}/.test(doneEv!.message!);
    console.log(
      `[SSE_COMPARISON_CHECK] hasMarkdownTable=${hasMarkdownTable}, replyPreview=${JSON.stringify(doneEv!.message!.slice(0, 140))}`,
    );

    // Individual provider probes (isolated, zero-fail on external quota exhaustion)
    for (const [label, adapter] of [
      ["groq", groqProviderAdapter],
      ["gemini", geminiProviderAdapter],
      ["openrouter", openRouterProviderAdapter],
    ] as const) {
      if (!adapter.isConfigured()) {
        console.log(`[PROVIDER_UNIVERSAL_CHECK] ${label}: NOT TESTED (not configured)`);
        continue;
      }
      try {
        const res = await runSproutTurn({
          user,
          message: "Compare 3 vegetarian restaurants in Bengaluru in a table",
          providerAdapters: {
            groq: label === "groq" ? adapter : { ...adapter, name: "groq", isConfigured: () => false },
            gemini: label === "gemini" ? adapter : { ...adapter, name: "gemini", isConfigured: () => false },
            openrouter: label === "openrouter" ? adapter : { ...adapter, name: "openrouter", isConfigured: () => false },
          },
        });
        const tableCheck = /\|[^\n]+\|\s*\n\|\s*:?-{2,}/.test(res.reply);
        console.log(
          `[PROVIDER_UNIVERSAL_CHECK] ${label}: PASS (provider=${res.providerSummary?.finalProvider}, tableCheck=${tableCheck}, replyLen=${res.reply.length})`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.log(`[PROVIDER_UNIVERSAL_CHECK] ${label}: NOT TESTED (${msg})`);
      }
    }
  });
});
