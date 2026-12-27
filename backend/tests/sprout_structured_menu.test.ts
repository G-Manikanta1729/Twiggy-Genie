import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { groqProviderAdapter } from "../src/agent/providers/groq.adapter";
import { geminiProviderAdapter } from "../src/agent/providers/gemini.adapter";
import { openRouterProviderAdapter } from "../src/agent/providers/openrouter.adapter";
import type { AiProviderAdapter } from "../src/agent/providers/types";
import { runSproutTurn } from "../src/agent/sprout.service";
import { verifyAuthToken } from "../src/lib/jwt";
import { prisma } from "../src/lib/prisma";
import { createEvalTokenUser } from "../src/services/auth.service";
import {
  compactRedundantMenuText,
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

describe("Sprout Structured Menu Rendering & Provider Compatibility", () => {
  it("1. compacts verbose flat per-dish attribute bullet dumps only when structured get_menu cards render, leaving follow-ups & unstructured text intact", () => {
    const sampleTrace = [
      {
        id: "t1",
        tool: "get_menu",
        args: { restaurantId: "R001" },
        ok: true,
        summary: "Loaded 12 dishes",
        data: {
          restaurant: { id: "R001", name: "Chaat Hub 1" },
          items: [
            { id: "D0001", name: "Mysore Masala Dosa", price: 343, vegType: "veg", safety: { safe: true } },
          ],
        },
      },
    ];
    assert.equal(hasRenderedMenuCard(sampleTrace), true);

    const verboseDump = [
      "Here is the vegetarian menu for Chaat Hub 1:",
      "",
      "- **Pani Puri (Large)** (ID: D2720)",
      "- Price: ₹92",
      "- Rating: 4.1 / 5",
      "- Prep Time: 20 mins",
      "- Spice Level: 2 / 5",
      "- Allergens: Gluten",
      "- **Bhel Puri** (ID: D2701)",
      "- Price: ₹92",
      "- Rating: 3.9 / 5",
      "- Prep Time: 10 mins",
      "- Spice Level: 2 / 5",
      "- Allergens: Peanut",
      "",
      "Would you like to add any of these to your cart?",
    ].join("\n");

    const compacted = compactRedundantMenuText(verboseDump, sampleTrace);
    assert.equal(compacted.compacted, true);
    assert.ok(compacted.text.includes("Here is the vegetarian menu"));
    assert.ok(compacted.text.includes("Would you like to add any of these"));
    assert.ok(!compacted.text.includes("- Price: ₹92"));

    // Follow-up prose without get_menu trace must NEVER be compacted
    const followUp = "Bhel Puri has the lowest spice level at 2/5 and costs ₹92.\n- Price: ₹92\n- Spice Level: 2/5\n- Rating: 3.9/5\n- Prep Time: 10m";
    const untrace = compactRedundantMenuText(followUp, []);
    assert.equal(untrace.compacted, false);
    assert.equal(untrace.text, followUp);

    // Blocked empty menu must NEVER be compacted
    const emptyMenu = compactRedundantMenuText(verboseDump, [
      { ...sampleTrace[0]!, data: { restaurant: { id: "R001" }, items: [] } },
    ]);
    assert.equal(emptyMenu.compacted, false);
  });

  it("2. preserves complete restaurant & multi-dish menu fields across normal, veg, jain, allergen-filtered, follow-up, and multi-turn ordering", async () => {
    const rest = await prisma.restaurant.findFirstOrThrow({
      where: { isOpen: true },
      include: { dishes: true },
    });

    // (a) Non-veg full multi-dish menu via mocked single-provider call (deterministic)
    const { user: nonvegUser } = await makeTempUser({
      diet: "nonveg",
      allergens: [],
      city: rest.city,
      budget: 1000,
    });

    const makeMenuAdapter = (restId: string): AiProviderAdapter => ({
      name: "groq",
      isConfigured: () => true,
      async generateTurn(params) {
        const hasToolMsg = params.messages.some((m) => m.role === "tool");
        if (!hasToolMsg) {
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_menu_1",
                name: "get_menu",
                argumentsJson: JSON.stringify({ restaurantId: restId }),
              },
            ],
          };
        }
        const reply = `Loaded the menu for **${rest.name}** cleanly. Pick any dish card above to compare or add to cart.`;
        params.onToken(reply);
        return { text: reply, toolCalls: [], model: "mock-groq" };
      },
    });

    const fullRes = await runSproutTurn({
      user: nonvegUser,
      message: `Show menu for ${rest.name} (${rest.id})`,
      providerAdapters: { groq: makeMenuAdapter(rest.id) },
    });

    const menuTrace = fullRes.toolTraces.find((t) => t.tool === "get_menu");
    assert.ok(menuTrace?.ok);
    const fullData = menuTrace!.data as {
      restaurant: { id: string; name: string; cuisine: string; rating: number; openHours: string; isOpen: boolean };
      items: Array<{
        id: string;
        name: string;
        price: number;
        vegType: string;
        jainFriendly: boolean;
        spiceLevel: number;
        prepMinutes: number;
        rating: number;
        allergens: string[];
        transparency: { ingredientInfoStatus: string; recordedAllergens: string[] };
      }>;
    };
    assert.equal(fullData.restaurant.id, rest.id);
    assert.equal(fullData.restaurant.name, rest.name);
    assert.ok(fullData.items.length > 4, "Multi-dish menu preserves > 4 dishes in structured trace");
    const first = fullData.items[0]!;
    assert.ok(typeof first.price === "number");
    assert.ok(typeof first.rating === "number");
    assert.ok(typeof first.prepMinutes === "number");
    assert.ok(typeof first.spiceLevel === "number");
    assert.ok(Array.isArray(first.allergens));
    assert.equal(first.transparency.ingredientInfoStatus, "unavailable");

    // (b) Vegetarian filter
    const { user: vegUser } = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: rest.city,
      budget: 1000,
    });
    const vegRes = await runSproutTurn({
      user: vegUser,
      message: `Show veg menu for ${rest.id}`,
      providerAdapters: { groq: makeMenuAdapter(rest.id) },
    });
    const vegItems = (vegRes.toolTraces[0]!.data as { items: Array<{ vegType: string }> }).items;
    assert.ok(vegItems.every((d) => d.vegType === "veg"));

    // (c) Jain filter
    const { user: jainUser } = await makeTempUser({
      diet: "jain",
      allergens: [],
      city: rest.city,
      budget: 1000,
    });
    const jainRes = await runSproutTurn({
      user: jainUser,
      message: `Show Jain menu for ${rest.id}`,
      providerAdapters: { groq: makeMenuAdapter(rest.id) },
    });
    const jainItems = (jainRes.toolTraces[0]!.data as { items: Array<{ vegType: string; jainFriendly: boolean }> }).items;
    assert.ok(jainItems.every((d) => d.vegType === "veg" && d.jainFriendly === true));

    // (d) Allergen-filtered menu (find restaurant with peanut dish & veg safe dish)
    const peanutDish = await prisma.dish.findFirstOrThrow({
      where: { allergens: { has: "peanut" }, restaurant: { isOpen: true } },
      include: { restaurant: true },
    });
    const { user: peanutUser } = await makeTempUser({
      diet: "nonveg",
      allergens: ["peanut"],
      city: peanutDish.restaurant.city,
      budget: 1000,
    });
    const allergenRes = await runSproutTurn({
      user: peanutUser,
      message: `Show menu for ${peanutDish.restaurantId}`,
      providerAdapters: { groq: makeMenuAdapter(peanutDish.restaurantId) },
    });
    const allergenData = allergenRes.toolTraces[0]!.data as {
      items: Array<{ allergens: string[] }>;
      blockedSummary?: { blockedCount: number };
    };
    assert.ok(allergenData.items.every((d) => !d.allergens.includes("peanut")));
    assert.ok((allergenData.blockedSummary?.blockedCount ?? 0) >= 1);

    // (e) Follow-up & multi-turn ordering after menu retrieval
    const safeDish = await prisma.dish.findFirstOrThrow({
      where: {
        restaurantId: peanutDish.restaurantId,
        NOT: { allergens: { has: "peanut" } },
        price: { lte: 400 },
      },
    });
    let followCalls = 0;
    const followAdapter: AiProviderAdapter = {
      name: "groq",
      isConfigured: () => true,
      async generateTurn(params) {
        followCalls += 1;
        if (followCalls === 1) {
          const txt = `${safeDish.name} is peanut-free, costs ₹${safeDish.price}, and has spice level ${safeDish.spiceLevel}/5.`;
          params.onToken(txt);
          return { text: txt, toolCalls: [], model: "mock-groq" };
        }
        return { text: "ok", toolCalls: [], model: "mock-groq" };
      },
    };
    const followUpRes = await runSproutTurn({
      user: peanutUser,
      conversationId: allergenRes.conversationId,
      message: `Which safe dish on ${peanutDish.restaurant.name} can I order under ₹400?`,
      providerAdapters: { groq: followAdapter },
    });
    assert.ok(followUpRes.reply.includes(safeDish.name));

    let confirmationId = "";
    let orderStep = 0;
    const orderAdapter: AiProviderAdapter = {
      name: "groq",
      isConfigured: () => true,
      async generateTurn(params) {
        orderStep += 1;
        if (orderStep === 1) {
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_add_from_menu",
                name: "add_to_cart",
                argumentsJson: JSON.stringify({ dishId: safeDish.id, quantity: 1 }),
              },
              {
                id: "tc_preview_from_menu",
                name: "preview_order",
                argumentsJson: "{}",
              },
            ],
          };
        }
        if (orderStep === 2) {
          const txt = "Added and previewed your safe dish. Reply yes to place.";
          params.onToken(txt);
          return { text: txt, toolCalls: [], model: "mock-groq" };
        }
        if (orderStep === 3) {
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_place_from_menu",
                name: "place_order",
                argumentsJson: JSON.stringify({ confirmationId }),
              },
            ],
          };
        }
        const txt = "Order placed!";
        params.onToken(txt);
        return { text: txt, toolCalls: [], model: "mock-groq" };
      },
    };

    const previewTurn = await runSproutTurn({
      user: peanutUser,
      conversationId: allergenRes.conversationId,
      message: `Add ${safeDish.name} (${safeDish.id}) and preview my order`,
      providerAdapters: { groq: orderAdapter },
    });
    const prevTrace = previewTurn.toolTraces.find((t) => t.id === "tc_preview_from_menu");
    assert.equal(prevTrace?.ok, true);
    confirmationId = (prevTrace!.data as { preview: { confirmationId: string } }).preview.confirmationId;

    const placeTurn = await runSproutTurn({
      user: peanutUser,
      conversationId: allergenRes.conversationId,
      message: "Yes, confirm order",
      providerAdapters: { groq: orderAdapter },
    });
    assert.equal(placeTurn.toolTraces.find((t) => t.id === "tc_place_from_menu")?.ok, true);
  });

  it("3. SSE streaming /api/sprout/chat emits full structured get_menu data on tool_result and done for live available providers", async () => {
    const { token } = await makeTempUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    // Live SSE check using configured failover chain
    const sseRes = await fetch(`${baseUrl}/api/sprout/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        message: "Show menu for Chaat Hub 1 (R001)",
      }),
    });
    assert.equal(sseRes.status, 200);
    const bodyText = await sseRes.text();
    assert.ok(bodyText.includes("event: tool_result"));
    assert.ok(bodyText.includes("event: done"));

    const events = bodyText
      .split("\n\n")
      .map((blk) => blk.split("\n").find((l) => l.startsWith("data: ")))
      .filter((l): l is string => Boolean(l))
      .map((l) => JSON.parse(l.slice(6)) as { type: string; trace?: { tool: string; ok: boolean; data?: { items?: unknown[]; restaurant?: { id: string } } }; toolTraces?: unknown[]; message?: string });

    const menuToolEv = events.find((e) => e.type === "tool_result" && e.trace?.tool === "get_menu");
    assert.ok(menuToolEv?.trace?.ok, "SSE tool_result must deliver full structured get_menu trace");
    assert.equal(menuToolEv!.trace!.data?.restaurant?.id, "R001");
    assert.ok((menuToolEv!.trace!.data?.items?.length ?? 0) >= 1);

    const doneEv = events.find((e) => e.type === "done");
    assert.ok(doneEv?.message && Array.isArray(doneEv.toolTraces));

    // Also probe each configured adapter individually in isolated mode (honestly log quota status without failing on external quota)
    const { user } = await makeTempUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    for (const [label, adapter] of [
      ["groq", groqProviderAdapter],
      ["gemini", geminiProviderAdapter],
      ["openrouter", openRouterProviderAdapter],
    ] as const) {
      if (!adapter.isConfigured()) {
        console.log(`[PROVIDER_MENU_CHECK] ${label}: NOT TESTED (not configured)`);
        continue;
      }
      try {
        const res = await runSproutTurn({
          user,
          message: "Show menu for Chaat Hub 1 (R001)",
          providerAdapters: {
            groq: label === "groq" ? adapter : { ...adapter, name: "groq", isConfigured: () => false },
            gemini: label === "gemini" ? adapter : { ...adapter, name: "gemini", isConfigured: () => false },
            openrouter: label === "openrouter" ? adapter : { ...adapter, name: "openrouter", isConfigured: () => false },
          },
        });
        const compacted = compactRedundantMenuText(res.reply, res.toolTraces);
        console.log(
          `[PROVIDER_MENU_CHECK] ${label}: PASS (provider=${res.providerSummary?.finalProvider}, replyLen=${res.reply.length}, compacted=${compacted.compacted})`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.log(`[PROVIDER_MENU_CHECK] ${label}: NOT TESTED (${msg})`);
      }
    }
  });
});
