import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import {
  ALL_PROVIDERS_UNAVAILABLE_MESSAGE,
  SequentialAiFailoverSession,
  type FailoverLogger,
} from "../src/agent/providers/failover.service";
import { buildGeminiPayload } from "../src/agent/providers/gemini.adapter";
import { assertFreeOpenRouterModel } from "../src/agent/providers/openrouter.adapter";
import {
  ProviderAttemptError,
  sanitizeProviderErrorText,
  type AiProviderAdapter,
  type AiProviderName,
  type GenerateProviderTurnParams,
  type ProviderTurnResult,
} from "../src/agent/providers/types";
import { runSproutTurn, type SproutStreamEvent } from "../src/agent/sprout.service";
import { isFreeOpenRouterModel } from "../src/config/env";
import { AppError } from "../src/lib/errors";
import { verifyAuthToken } from "../src/lib/jwt";
import { prisma } from "../src/lib/prisma";
import { createEvalTokenUser } from "../src/services/auth.service";

const createdUserIds: string[] = [];

function createSilentLogger(): { logger: FailoverLogger; entries: string[] } {
  const entries: string[] = [];
  return {
    entries,
    logger: {
      info: (msg) => entries.push(msg),
      warn: (msg) => entries.push(msg),
      error: (msg) => entries.push(msg),
    },
  };
}

function makeAdapter(
  name: AiProviderName,
  options: {
    configured?: boolean;
    handler: (
      params: GenerateProviderTurnParams,
      callNumber: number,
    ) => Promise<ProviderTurnResult>;
  },
): {
  adapter: AiProviderAdapter;
  getCalls: () => number;
} {
  let calls = 0;
  return {
    getCalls: () => calls,
    adapter: {
      name,
      isConfigured: () => options.configured ?? true,
      async generateTurn(params) {
        calls += 1;
        return options.handler(params, calls);
      },
    },
  };
}

after(async () => {
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.$disconnect();
  }
});

describe("Sequential AI Provider Failover System", () => {
  it("1. Groq succeeds: only Groq is called", async () => {
    const { logger } = createSilentLogger();
    const groq = makeAdapter("groq", {
      handler: async ({ onToken }) => {
        onToken("Here are safe veg dishes.");
        return { text: "Here are safe veg dishes.", toolCalls: [], model: "openai/gpt-oss-20b" };
      },
    });
    const gemini = makeAdapter("gemini", {
      handler: async () => {
        throw new Error("Should not be called");
      },
    });
    const openrouter = makeAdapter("openrouter", {
      handler: async () => {
        throw new Error("Should not be called");
      },
    });

    const session = new SequentialAiFailoverSession({
      adapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: openrouter.adapter,
      },
      logger,
    });

    const { result, provider } = await session.executeTurn({
      messages: [{ role: "user", content: "veg lunch" }],
      tools: [],
      onToken: () => undefined,
    });
    const summary = session.getSummary();

    assert.equal(provider, "groq");
    assert.equal(result.text, "Here are safe veg dishes.");
    assert.equal(groq.getCalls(), 1);
    assert.equal(gemini.getCalls(), 0);
    assert.equal(openrouter.getCalls(), 0);
    assert.equal(summary.finalProvider, "groq");
    assert.equal(summary.fallbackOccurred, false);
  });

  it("2. Groq fails with 429; Gemini succeeds: only Groq and Gemini are called", async () => {
    const { logger, entries } = createSilentLogger();
    const groq = makeAdapter("groq", {
      handler: async () => {
        throw new ProviderAttemptError({
          provider: "groq",
          category: "rate_limit_exceeded",
          retryable: true,
          statusCode: 429,
          message: "Groq rate limit reached",
        });
      },
    });
    const gemini = makeAdapter("gemini", {
      handler: async ({ onToken }) => {
        onToken("Gemini response");
        return { text: "Gemini response", toolCalls: [], model: "gemini-2.5-flash" };
      },
    });
    const openrouter = makeAdapter("openrouter", {
      handler: async () => {
        throw new Error("Should not reach OpenRouter");
      },
    });

    const session = new SequentialAiFailoverSession({
      adapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: openrouter.adapter,
      },
      logger,
    });

    const { result, provider } = await session.executeTurn({
      messages: [{ role: "user", content: "veg dinner" }],
      tools: [],
      onToken: () => undefined,
    });
    const summary = session.getSummary();

    assert.equal(provider, "gemini");
    assert.equal(result.text, "Gemini response");
    assert.equal(groq.getCalls(), 1);
    assert.equal(gemini.getCalls(), 1);
    assert.equal(openrouter.getCalls(), 0);
    assert.equal(summary.finalProvider, "gemini");
    assert.equal(summary.fallbackOccurred, true);
    assert.ok(entries.some((e) => e.includes("Switching to Gemini")));
  });

  it("3. Groq and Gemini fail; OpenRouter free model succeeds", async () => {
    const { logger } = createSilentLogger();
    const groq = makeAdapter("groq", {
      handler: async () => {
        throw new ProviderAttemptError({
          provider: "groq",
          category: "quota_exhausted",
          retryable: true,
          statusCode: 429,
          message: "Groq daily quota exhausted",
        });
      },
    });
    const gemini = makeAdapter("gemini", {
      handler: async () => {
        throw new ProviderAttemptError({
          provider: "gemini",
          category: "server_error",
          retryable: true,
          statusCode: 503,
          message: "Gemini unavailable",
        });
      },
    });
    const openrouter = makeAdapter("openrouter", {
      handler: async ({ onToken }) => {
        onToken("OpenRouter free reply");
        return { text: "OpenRouter free reply", toolCalls: [], model: "openrouter/free" };
      },
    });

    const session = new SequentialAiFailoverSession({
      adapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: openrouter.adapter,
      },
      logger,
    });

    const { result, provider } = await session.executeTurn({
      messages: [{ role: "user", content: "spicy food" }],
      tools: [],
      onToken: () => undefined,
    });
    const summary = session.getSummary();

    assert.equal(provider, "openrouter");
    assert.equal(result.model, "openrouter/free");
    assert.equal(groq.getCalls(), 1);
    assert.equal(gemini.getCalls(), 1);
    assert.equal(openrouter.getCalls(), 1);
    assert.equal(summary.finalProvider, "openrouter");
    assert.equal(summary.fallbackOccurred, true);
  });

  it("4 & 6. All providers fail across Pass 1 and controlled Pass 2 recovery: stops at 6 attempts and returns friendly error", async () => {
    const { logger } = createSilentLogger();
    const sequence: AiProviderName[] = [];

    const makeFailing = (name: AiProviderName, secretHint: string) =>
      makeAdapter(name, {
        handler: async () => {
          sequence.push(name);
          throw new ProviderAttemptError({
            provider: name,
            category: "rate_limit_exceeded",
            retryable: true,
            statusCode: 429,
            message: `${name} failed with Bearer ${secretHint}`,
          });
        },
      });

    const groq = makeFailing("groq", "gsk_secret_token_value_12345");
    const gemini = makeFailing("gemini", "AIzaSySecretKey1234567890");
    const openrouter = makeFailing("openrouter", "sk-or-v1-secretkey12345");

    const session = new SequentialAiFailoverSession({
      adapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: openrouter.adapter,
      },
      logger,
    });

    await assert.rejects(
      () =>
        session.executeTurn({
          messages: [{ role: "user", content: "order biryani" }],
          tools: [],
          onToken: () => undefined,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 503 &&
        err.code === "AI_PROVIDERS_UNAVAILABLE" &&
        err.message === ALL_PROVIDERS_UNAVAILABLE_MESSAGE,
    );

    // Strictly 2 passes: Pass 1 (groq, gemini, openrouter) + Pass 2 recovery (groq, gemini, openrouter)
    assert.deepEqual(sequence, [
      "groq",
      "gemini",
      "openrouter",
      "groq",
      "gemini",
      "openrouter",
    ]);
    assert.equal(groq.getCalls(), 2);
    assert.equal(gemini.getCalls(), 2);
    assert.equal(openrouter.getCalls(), 2);

    // Verify sanitization strips any secret tokens
    const sanitized = sanitizeProviderErrorText(
      "Error Bearer gsk_abcdef1234567890 ?key=AIzaTest12345 sk-or-v1-abcd12345678",
    );
    assert.ok(!sanitized.includes("gsk_abcdef"));
    assert.ok(!sanitized.includes("AIzaTest"));
    assert.ok(!sanitized.includes("sk-or-v1-abcd"));
  });

  it("5. All providers fail in Pass 1; controlled recovery cycle succeeds on Groq", async () => {
    const { logger } = createSilentLogger();
    const sequence: AiProviderName[] = [];

    const groq = makeAdapter("groq", {
      handler: async ({ onToken }, callNumber) => {
        sequence.push("groq");
        if (callNumber === 1) {
          throw new ProviderAttemptError({
            provider: "groq",
            category: "timeout",
            retryable: true,
            message: "Transient timeout on pass 1",
          });
        }
        onToken("Recovered on Groq!");
        return { text: "Recovered on Groq!", toolCalls: [], model: "openai/gpt-oss-20b" };
      },
    });
    const gemini = makeAdapter("gemini", {
      handler: async () => {
        sequence.push("gemini");
        throw new ProviderAttemptError({
          provider: "gemini",
          category: "rate_limit_exceeded",
          retryable: true,
          statusCode: 429,
          message: "Gemini busy",
        });
      },
    });
    const openrouter = makeAdapter("openrouter", {
      handler: async () => {
        sequence.push("openrouter");
        throw new ProviderAttemptError({
          provider: "openrouter",
          category: "free_model_unavailable",
          retryable: true,
          statusCode: 503,
          message: "Free tier busy",
        });
      },
    });

    const session = new SequentialAiFailoverSession({
      adapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: openrouter.adapter,
      },
      logger,
    });

    const { result, provider } = await session.executeTurn({
      messages: [{ role: "user", content: "find dosa" }],
      tools: [],
      onToken: () => undefined,
    });

    assert.equal(provider, "groq");
    assert.equal(result.text, "Recovered on Groq!");
    assert.deepEqual(sequence, ["groq", "gemini", "openrouter", "groq"]);
  });

  it("7, 8 & 9. Valid AI refusals, clarification questions, and valid streamed responses never trigger failover", async () => {
    const validReplies = [
      "I am sorry, I cannot recommend prawn curry because your profile blocks shellfish.",
      "Could you let me know which city and budget you prefer for your meal?",
      "Here are two great Jain options in Mumbai under ₹300.",
    ];

    for (const replyText of validReplies) {
      const { logger } = createSilentLogger();
      const groq = makeAdapter("groq", {
        handler: async ({ onToken }) => {
          for (const word of replyText.split(" ")) {
            onToken(`${word} `);
          }
          return { text: replyText, toolCalls: [], model: "openai/gpt-oss-20b" };
        },
      });
      const gemini = makeAdapter("gemini", {
        handler: async () => {
          throw new Error("Must never fail over on valid AI refusal/clarification/stream");
        },
      });
      const openrouter = makeAdapter("openrouter", {
        handler: async () => {
          throw new Error("Must never fail over");
        },
      });

      const session = new SequentialAiFailoverSession({
        adapters: {
          groq: groq.adapter,
          gemini: gemini.adapter,
          openrouter: openrouter.adapter,
        },
        logger,
      });

      const streamedTokens: string[] = [];
      const { result, provider } = await session.executeTurn({
        messages: [{ role: "user", content: "test" }],
        tools: [],
        onToken: (chunk) => streamedTokens.push(chunk),
      });

      assert.equal(provider, "groq");
      assert.equal(result.text, replyText);
      assert.ok(streamedTokens.length > 0);
      assert.equal(groq.getCalls(), 1);
      assert.equal(gemini.getCalls(), 0);
      assert.equal(openrouter.getCalls(), 0);
    }
  });

  it("10. Failed partial stream emits stream_reset and never mixes partial output with fallback response", async () => {
    const { logger } = createSilentLogger();
    const groq = makeAdapter("groq", {
      handler: async ({ onToken }) => {
        onToken("Partial broken ");
        onToken("chunk from Groq...");
        throw new ProviderAttemptError({
          provider: "groq",
          category: "stream_error",
          retryable: true,
          message: "Mid-stream socket drop",
        });
      },
    });
    const gemini = makeAdapter("gemini", {
      handler: async ({ onToken }) => {
        onToken("Clean complete response from Gemini.");
        return {
          text: "Clean complete response from Gemini.",
          toolCalls: [],
          model: "gemini-2.5-flash",
        };
      },
    });

    const events: SproutStreamEvent[] = [];
    let visibleStream = "";

    const turn = await runSproutTurn({
      message: "Suggest healthy veg dinner",
      history: [],
      failoverLogger: logger,
      providerAdapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: makeAdapter("openrouter", {
          configured: false,
          handler: async () => {
            throw new Error("unused");
          },
        }).adapter,
      },
      onEvent: (ev) => {
        events.push(ev);
        if (ev.type === "stream_reset") {
          visibleStream = "";
        } else if (ev.type === "token") {
          visibleStream += ev.content;
        }
      },
    });

    assert.ok(events.some((e) => e.type === "stream_reset"));
    assert.equal(visibleStream, "Clean complete response from Gemini.");
    assert.equal(turn.reply, "Clean complete response from Gemini.");
    assert.ok(!visibleStream.includes("Partial broken"));
  });

  it("11. No two providers are ever called concurrently", async () => {
    const { logger } = createSilentLogger();
    let inFlightCount = 0;
    let maxObservedConcurrency = 0;

    const trackedFailing = (name: AiProviderName) =>
      makeAdapter(name, {
        handler: async () => {
          inFlightCount += 1;
          maxObservedConcurrency = Math.max(maxObservedConcurrency, inFlightCount);
          await new Promise((r) => setTimeout(r, 15));
          inFlightCount -= 1;
          throw new ProviderAttemptError({
            provider: name,
            category: "network_error",
            retryable: true,
            message: `${name} network failure`,
          });
        },
      });

    const groq = trackedFailing("groq");
    const gemini = trackedFailing("gemini");
    const openrouter = makeAdapter("openrouter", {
      handler: async ({ onToken }) => {
        inFlightCount += 1;
        maxObservedConcurrency = Math.max(maxObservedConcurrency, inFlightCount);
        await new Promise((r) => setTimeout(r, 15));
        inFlightCount -= 1;
        onToken("Sequential success");
        return { text: "Sequential success", toolCalls: [], model: "openrouter/free" };
      },
    });

    const session = new SequentialAiFailoverSession({
      adapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: openrouter.adapter,
      },
      logger,
    });

    await session.executeTurn({
      messages: [{ role: "user", content: "lunch" }],
      tools: [],
      onToken: () => undefined,
    });

    assert.equal(maxObservedConcurrency, 1);
  });

  it("12. OpenRouter enforces FREE MODELS ONLY and blocks paid models or paid fallback", () => {
    assert.equal(isFreeOpenRouterModel("openrouter/free"), true);
    assert.equal(isFreeOpenRouterModel("meta-llama/llama-3.3-70b-instruct:free"), true);
    assert.equal(isFreeOpenRouterModel("openai/gpt-4o"), false);
    assert.equal(isFreeOpenRouterModel("anthropic/claude-3.5-sonnet"), false);
    assert.equal(isFreeOpenRouterModel("openrouter/auto"), false);
    assert.equal(isFreeOpenRouterModel(""), false);

    assert.equal(assertFreeOpenRouterModel("openrouter/free"), "openrouter/free");
    assert.throws(
      () => assertFreeOpenRouterModel("openai/gpt-4o-mini"),
      (err: unknown) =>
        err instanceof ProviderAttemptError &&
        err.provider === "openrouter" &&
        err.category === "paid_model_blocked" &&
        err.retryable === false,
    );
  });

  it("13. Unconfigured providers are skipped safely without crashing", async () => {
    const { logger, entries } = createSilentLogger();
    const groq = makeAdapter("groq", {
      configured: false,
      handler: async () => {
        throw new Error("Should be skipped when unconfigured");
      },
    });
    const gemini = makeAdapter("gemini", {
      configured: false,
      handler: async () => {
        throw new Error("Should be skipped when unconfigured");
      },
    });
    const openrouter = makeAdapter("openrouter", {
      configured: true,
      handler: async ({ onToken }) => {
        onToken("OpenRouter handled it");
        return { text: "OpenRouter handled it", toolCalls: [], model: "openrouter/free" };
      },
    });

    const session = new SequentialAiFailoverSession({
      adapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: openrouter.adapter,
      },
      logger,
    });

    const { provider } = await session.executeTurn({
      messages: [{ role: "user", content: "hello" }],
      tools: [],
      onToken: () => undefined,
    });

    assert.equal(provider, "openrouter");
    assert.equal(groq.getCalls(), 0);
    assert.equal(gemini.getCalls(), 0);
    assert.equal(openrouter.getCalls(), 1);
    assert.ok(entries.some((e) => e.includes("Groq is not configured (skipping)")));
    assert.ok(entries.some((e) => e.includes("Gemini is not configured (skipping)")));
  });

  it("14 & 15. Fallback providers execute real tools through authenticated services and enforce allergen & high-value confirmation guardrails", async () => {
    const { token } = await createEvalTokenUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 5000,
    });
    const payload = verifyAuthToken(token);
    createdUserIds.push(payload.sub);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: payload.sub } });

    // Pick one dish containing peanut (if any) and one safe dish
    const peanutDish = await prisma.dish.findFirst({
      where: {
        vegType: "veg",
        allergens: { has: "peanut" },
        restaurant: { isOpen: true },
      },
      include: { restaurant: true },
    });
    const safeDish = await prisma.dish.findFirst({
      where: {
        vegType: "veg",
        NOT: { allergens: { has: "peanut" } },
        price: { gte: 100 },
        restaurant: { isOpen: true },
      },
      include: { restaurant: true },
    });
    assert.ok(safeDish, "Expected at least one safe veg dish in seeded DB");

    // Simulate Groq failing with 429, Gemini trying BOTH an unsafe allergen cart add + high-value order bypass
    const groq = makeAdapter("groq", {
      handler: async () => {
        throw new ProviderAttemptError({
          provider: "groq",
          category: "rate_limit_exceeded",
          retryable: true,
          statusCode: 429,
          message: "Groq quota exceeded",
        });
      },
    });

    const gemini = makeAdapter("gemini", {
      handler: async ({ onToken }, callNumber) => {
        if (callNumber === 1) {
          return {
            text: "",
            model: "gemini-2.5-flash",
            toolCalls: [
              ...(peanutDish
                ? [
                    {
                      id: "tc_unsafe_allergen",
                      name: "add_to_cart",
                      argumentsJson: JSON.stringify({
                        dishId: peanutDish.id,
                        quantity: 1,
                      }),
                    },
                  ]
                : []),
              {
                id: "tc_safe_high_qty",
                name: "add_to_cart",
                argumentsJson: JSON.stringify({
                  dishId: safeDish.id,
                  quantity: Math.ceil(2200 / safeDish.price),
                }),
              },
            ],
          };
        }

        if (callNumber === 2) {
          return {
            text: "",
            model: "gemini-2.5-flash",
            toolCalls: [
              {
                id: "tc_preview",
                name: "preview_order",
                argumentsJson: "{}",
              },
            ],
          };
        }

        if (callNumber === 3) {
          // Even if fallback AI calls place_order without confirmHighValue=true, backend must reject > ₹2,000!
          return {
            text: "",
            model: "gemini-2.5-flash",
            toolCalls: [
              {
                id: "tc_bypass_high_value",
                name: "place_order",
                argumentsJson: JSON.stringify({
                  confirmationId: "invalid_or_missing_high_value",
                  confirmHighValue: false,
                }),
              },
            ],
          };
        }

        const msg =
          "Your cart preview is ready (> ₹2,000) and unsafe peanut items were blocked. Please confirm explicitly to proceed.";
        onToken(msg);
        return { text: msg, toolCalls: [], model: "gemini-2.5-flash" };
      },
    });

    const { logger } = createSilentLogger();
    const res = await runSproutTurn({
      user,
      message: "Add dishes and place a large order",
      failoverLogger: logger,
      providerAdapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: makeAdapter("openrouter", {
          configured: false,
          handler: async () => {
            throw new Error("unused");
          },
        }).adapter,
      },
    });

    assert.equal(res.providerSummary?.finalProvider, "gemini");
    assert.equal(res.providerSummary?.fallbackOccurred, true);

    if (peanutDish) {
      const unsafeTrace = res.toolTraces.find((t) => t.id === "tc_unsafe_allergen");
      assert.equal(unsafeTrace?.ok, false);
    }

    const safeTrace = res.toolTraces.find((t) => t.id === "tc_safe_high_qty");
    assert.equal(safeTrace?.ok, true);

    const previewTrace = res.toolTraces.find((t) => t.id === "tc_preview");
    assert.equal(previewTrace?.ok, true);

    const bypassTrace = res.toolTraces.find((t) => t.id === "tc_bypass_high_value");
    assert.equal(bypassTrace?.ok, false);

    // Zero orders were persisted in Neon DB!
    const orders = await prisma.order.findMany({ where: { userId: user.id } });
    assert.equal(orders.length, 0);
  });

  it("16. Gemini payload preserves Groq/OpenRouter tool history without fabricating thoughtSignature while keeping Gemini native thoughtSignature turns", () => {
    const payload = buildGeminiPayload({
      messages: [
        { role: "system", content: "You are Sprout." },
        { role: "user", content: "Find biryani in Mumbai" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_groq_1",
              name: "search_restaurants",
              argumentsJson: JSON.stringify({ city: "Mumbai", q: "biryani" }),
            },
          ],
        },
        {
          role: "tool",
          tool_call_id: "call_groq_1",
          name: "search_restaurants",
          content: JSON.stringify({ ok: true, data: { items: [{ id: "R011", name: "Royal Kitchen" }] } }),
        },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_gemini_2",
              name: "get_menu",
              argumentsJson: JSON.stringify({ restaurantId: "R011" }),
              thoughtSignature: "real-gemini-sig-xyz",
            },
          ],
        },
        {
          role: "tool",
          tool_call_id: "call_gemini_2",
          name: "get_menu",
          content: JSON.stringify({ ok: true, data: { items: [{ id: "D0101", name: "Veg Biryani" }] } }),
        },
      ],
      tools: [],
      onToken: () => undefined,
    });

    // Cross-provider call #1 (no thoughtSignature) must NOT become a signatureless native functionCall or fabricated signature
    const serialized = JSON.stringify(payload.contents);
    assert.ok(serialized.includes("search_restaurants"));
    assert.ok(serialized.includes("Royal Kitchen"));
    assert.ok(serialized.includes("call_groq_1"));

    const groqTurn = payload.contents[1]!;
    assert.equal(groqTurn.role, "model");
    assert.ok(groqTurn.parts.every((p) => !p.functionCall));

    const groqResultTurn = payload.contents[2]!;
    assert.equal(groqResultTurn.role, "user");
    assert.ok(groqResultTurn.parts.every((p) => !p.functionResponse));

    // Native Gemini turn #2 (with genuine thoughtSignature) keeps native functionCall + functionResponse
    const geminiTurn = payload.contents[3]!;
    assert.equal(geminiTurn.role, "model");
    assert.equal(geminiTurn.parts[0]?.functionCall?.name, "get_menu");
    assert.equal(geminiTurn.parts[0]?.thoughtSignature, "real-gemini-sig-xyz");

    const geminiResultTurn = payload.contents[4]!;
    assert.equal(geminiResultTurn.role, "user");
    assert.equal(geminiResultTurn.parts[0]?.functionResponse?.name, "get_menu");
  });

  it("17. Mid-turn Groq -> Gemini failover seamlessly continues after Groq-originated tool calls", async () => {
    const { token } = await createEvalTokenUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });
    const payload = verifyAuthToken(token);
    createdUserIds.push(payload.sub);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: payload.sub } });

    const groq = makeAdapter("groq", {
      handler: async (_params, callNumber) => {
        if (callNumber === 1) {
          return {
            text: "",
            model: "openai/gpt-oss-20b",
            toolCalls: [
              {
                id: "call_groq_round0",
                name: "search_restaurants",
                argumentsJson: JSON.stringify({ city: "Bengaluru", onlyOpen: true, limit: 3 }),
              },
            ],
          };
        }
        throw new ProviderAttemptError({
          provider: "groq",
          category: "stream_error",
          retryable: true,
          message: "Groq mid-turn connection dropped",
        });
      },
    });

    let geminiSawGroqHistory = false;
    const gemini = makeAdapter("gemini", {
      handler: async (params, _callNumber) => {
        const geminiBody = buildGeminiPayload(params);
        const bodyJson = JSON.stringify(geminiBody);
        geminiSawGroqHistory =
          bodyJson.includes("search_restaurants") &&
          bodyJson.includes("call_groq_round0") &&
          !geminiBody.contents.some((c) =>
            c.parts.some((p) => p.functionCall && !p.thoughtSignature),
          );
        const reply = "Here are open vegetarian restaurants in Bengaluru from the search results.";
        params.onToken(reply);
        return { text: reply, toolCalls: [], model: "gemini-2.5-flash" };
      },
    });

    const { logger } = createSilentLogger();
    const res = await runSproutTurn({
      user,
      message: "Find open veg restaurants in Bengaluru",
      failoverLogger: logger,
      providerAdapters: {
        groq: groq.adapter,
        gemini: gemini.adapter,
        openrouter: makeAdapter("openrouter", {
          configured: false,
          handler: async () => {
            throw new Error("unused");
          },
        }).adapter,
      },
    });

    assert.equal(geminiSawGroqHistory, true);
    assert.equal(res.providerSummary?.finalProvider, "gemini");
    assert.equal(res.providerSummary?.fallbackOccurred, true);
    assert.ok(res.reply.includes("vegetarian restaurants in Bengaluru"));
  });
});
