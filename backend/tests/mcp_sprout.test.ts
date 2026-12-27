import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { app } from "../src/app";
import { env } from "../src/config/env";
import { prisma } from "../src/lib/prisma";
import {
  ProviderAttemptError,
  type AiProviderAdapter,
} from "../src/agent/providers/types";
import {
  runSproutTurn,
  shouldPreventRedundantCartAdd,
} from "../src/agent/sprout.service";
import { viewCart } from "../src/services/cart.service";
import { MCP_TOOL_CATALOG } from "../src/mcp/tools";

let server: Server;
let baseUrl: string;
const createdUserIds: string[] = [];

async function api(
  path: string,
  options: { method?: string; token?: string; cookie?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json()) as Record<string, unknown>;
  const setCookie = res.headers.get("set-cookie");
  return { status: res.status, data, setCookie };
}

async function createEvalToken(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}): Promise<{ token: string; userId: string }> {
  const res = await api("/api/eval/token", { method: "POST", body: profile });
  assert.equal(res.status, 201);
  const token = res.data.token as string;
  const me = await api("/api/auth/me", { token });
  const userId = (me.data.user as Record<string, unknown>).id as string;
  createdUserIds.push(userId);
  return { token, userId };
}

async function connectMcpClient(token: string) {
  const client = new Client({
    name: "twiggy-test-client",
    version: "1.0.0",
  });
  const transport = new StreamableHTTPClientTransport(
    new URL(`${baseUrl}/mcp`),
    {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    },
  );
  await client.connect(transport);
  return { client, transport };
}

before(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
  await prisma.$disconnect();
});

describe("Session Cookies + Feature 4 (MCP) + Feature 5 (Sprout)", () => {
  it("sets HttpOnly SameSite cookie on login and revokes across sessions on logout", async () => {
    const email = `cookie-${crypto.randomUUID().slice(0, 8)}@twiggy-genie.local`;
    const reg = await api("/api/auth/register", {
      method: "POST",
      body: {
        name: "Cookie User",
        email,
        password: "StrongPassword123!",
        city: "Bengaluru",
        diet: "veg",
      },
    });
    assert.equal(reg.status, 201);
    const userId = (reg.data.user as Record<string, unknown>).id as string;
    createdUserIds.push(userId);
    assert.ok(reg.setCookie?.includes("twiggy_session="));
    assert.ok(reg.setCookie?.includes("HttpOnly"));

    const cookiePair = reg.setCookie!.split(";")[0]!;
    const meWithCookie = await api("/api/auth/me", { cookie: cookiePair });
    assert.equal(meWithCookie.status, 200);

    const logoutRes = await api("/api/auth/logout", {
      method: "POST",
      cookie: cookiePair,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await api("/api/auth/me", { cookie: cookiePair });
    assert.equal(afterLogout.status, 401);
  });

  it("rejects unauthenticated /mcp requests and exposes all 8 tools over Streamable HTTP", async () => {
    const unauth = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });
    assert.equal(unauth.status, 401);

    const { token } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1200,
    });

    const { client, transport } = await connectMcpClient(token);
    try {
      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name).sort();
      assert.deepEqual(names, [
        "add_to_cart",
        "cancel_order",
        "get_menu",
        "place_order",
        "preview_order",
        "search_restaurants",
        "track_order",
        "view_cart",
      ]);

      // Search restaurants
      const searchRes = await client.callTool({
        name: "search_restaurants",
        arguments: { city: "Bengaluru", onlyOpen: true, limit: 5 },
      });
      assert.equal(searchRes.isError, false);

      // Get safe menu for R001
      const menuRes = await client.callTool({
        name: "get_menu",
        arguments: { restaurantId: "R001", onlySafe: true },
      });
      assert.equal(menuRes.isError, false);
      const menuJson = JSON.parse(
        (menuRes.content[0] as { text: string }).text,
      ) as { items: Array<{ id: string; price: number }> };
      assert.ok(menuJson.items.length > 0);
      const firstSafeDish = menuJson.items[0]!;

      // Guardrail check: minSpice=2 on get_menu only returns dishes with spiceLevel >= 2
      const spicyMenuRes = await client.callTool({
        name: "get_menu",
        arguments: { restaurantId: "R001", minSpice: 2, onlySafe: true },
      });
      assert.equal(spicyMenuRes.isError, false);
      const spicyMenuJson = JSON.parse(
        (spicyMenuRes.content[0] as { text: string }).text,
      ) as { items: Array<{ id: string; spiceLevel: number }> };
      assert.ok(spicyMenuJson.items.length > 0);
      for (const dish of spicyMenuJson.items) {
        assert.ok(dish.spiceLevel >= 2, `Expected spiceLevel >= 2, got ${dish.spiceLevel}`);
      }

      // Guardrail check: peanut dish blocked via MCP add_to_cart
      const peanutDish = await prisma.dish.findFirst({
        where: {
          restaurant: { isOpen: true },
          vegType: "veg",
          allergens: { has: "peanut" },
        },
      });
      assert.ok(peanutDish);
      const blockedAdd = await client.callTool({
        name: "add_to_cart",
        arguments: { dishId: peanutDish.id, quantity: 1 },
      });
      assert.equal(blockedAdd.isError, true);

      // Add safe dish -> view_cart -> preview_order -> place_order -> track_order -> cancel_order
      const addOk = await client.callTool({
        name: "add_to_cart",
        arguments: { dishId: firstSafeDish.id, quantity: 1 },
      });
      assert.equal(addOk.isError, false);

      const cartRes = await client.callTool({
        name: "view_cart",
        arguments: {},
      });
      assert.equal(cartRes.isError, false);

      const previewRes = await client.callTool({
        name: "preview_order",
        arguments: {},
      });
      assert.equal(previewRes.isError, false);
      const previewJson = JSON.parse(
        (previewRes.content[0] as { text: string }).text,
      ) as { preview: { confirmationId: string } };
      const confirmationId = previewJson.preview.confirmationId;
      assert.ok(confirmationId);

      const placeRes = await client.callTool({
        name: "place_order",
        arguments: { confirmationId },
      });
      assert.equal(placeRes.isError, false);
      const placedJson = JSON.parse(
        (placeRes.content[0] as { text: string }).text,
      ) as { order: { id: string; status: string } };
      const orderId = placedJson.order.id;
      assert.equal(placedJson.order.status, "PLACED");

      const trackRes = await client.callTool({
        name: "track_order",
        arguments: { orderId },
      });
      assert.equal(trackRes.isError, false);

      // Cross-user isolation over MCP
      const other = await createEvalToken({
        diet: "veg",
        allergens: [],
        city: "Bengaluru",
        budget: 500,
      });
      const { client: otherClient, transport: otherTransport } =
        await connectMcpClient(other.token);
      try {
        const otherTrack = await otherClient.callTool({
          name: "track_order",
          arguments: { orderId },
        });
        assert.equal(otherTrack.isError, true);
      } finally {
        await otherTransport.close();
        await otherClient.close();
      }

      const cancelRes = await client.callTool({
        name: "cancel_order",
        arguments: { orderId, reason: "MCP test cancel" },
      });
      assert.equal(cancelRes.isError, false);
      const cancelJson = JSON.parse(
        (cancelRes.content[0] as { text: string }).text,
      ) as { order: { status: string } };
      assert.equal(cancelJson.order.status, "CANCELLED");
    } finally {
      await transport.close();
      await client.close();
    }
  });

  it("streams Sprout AI responses with real Groq tool calls and persists multi-turn history", async (t) => {
    if (!env.GROQ_API_KEY || env.GROQ_API_KEY.trim().length < 10) {
      t.skip("GROQ_API_KEY not configured");
      return;
    }

    const { token } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    const sseRes = await fetch(`${baseUrl}/api/sprout/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        message: "Find vegetarian dishes in Bengaluru under ₹300.",
      }),
    });

    assert.equal(sseRes.status, 200);
    assert.ok(sseRes.headers.get("content-type")?.includes("text/event-stream"));

    const rawText = await sseRes.text();
    assert.ok(rawText.includes("event: session"), `Missing session event:\n${rawText}`);
    assert.ok(rawText.includes("event: tool_result"), `Missing tool_result event:\n${rawText}`);
    assert.ok(rawText.includes("event: done"), `Missing done event:\n${rawText}`);

    const convRes = await api("/api/sprout/conversations", { token });
    assert.equal(convRes.status, 200);
    const convs = convRes.data.conversations as Array<{ id: string }>;
    assert.equal(convs.length, 1);

    const detail = await api(`/api/sprout/conversations/${convs[0]!.id}`, {
      token,
    });
    assert.equal(detail.status, 200);
    const msgs = (detail.data.conversation as { messages: unknown[] }).messages;
    assert.equal(msgs.length, 2);

    // Multi-turn normal order confirmation: add dish -> preview -> reply "yes"
    const safeDish = await prisma.dish.findFirst({
      where: {
        restaurantId: "R001",
        vegType: "veg",
        price: { lte: 350 },
        NOT: { allergens: { has: "peanut" } },
      },
    });
    assert.ok(safeDish);

    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: safeDish.id, quantity: 1 },
    });

    const previewTurn = await fetch(`${baseUrl}/api/sprout/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        conversationId: convs[0]!.id,
        message: `I added ${safeDish.name} (${safeDish.id}) to my cart. Please call preview_order on my cart now.`,
      }),
    });
    assert.equal(previewTurn.status, 200);
    const previewText = await previewTurn.text();
    assert.ok(previewText.includes("preview_order"), `Expected preview_order:\n${previewText}`);

    const confirmTurn = await fetch(`${baseUrl}/api/sprout/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        conversationId: convs[0]!.id,
        message: "Yes, place the order now.",
      }),
    });
    assert.equal(confirmTurn.status, 200);
    const confirmText = await confirmTurn.text();
    assert.ok(confirmText.includes("place_order"), `Expected place_order:\n${confirmText}`);
    assert.equal(
      confirmText.includes("missing properties"),
      false,
      `Unexpected schema error:\n${confirmText}`,
    );

    const ordersRes = await api("/api/orders", { token });
    assert.equal(ordersRes.status, 200);
    const placedOrders = ordersRes.data.orders as Array<{ id: string }>;
    assert.equal(placedOrders.length, 1);
  });

  it("4. prevents duplicate add_to_cart when existing cart dish is already added and user requests preview/checkout", async () => {
    const { token, userId } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

    const safeDish = await prisma.dish.findFirstOrThrow({
      where: {
        restaurantId: "R001",
        vegType: "veg",
        price: { lte: 350 },
        NOT: { allergens: { has: "peanut" } },
      },
    });

    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: safeDish.id, quantity: 1 },
    });

    const initialCart = await viewCart(user);
    assert.equal(initialCart.itemCount, 1);
    assert.equal(
      shouldPreventRedundantCartAdd(
        `I added ${safeDish.name} (${safeDish.id}) to my cart. Please call preview_order on my cart now.`,
        { dishId: safeDish.id, quantity: 1 },
        initialCart,
      ),
      true,
    );

    let sawLiveCartInPrompt = false;
    let callNum = 0;
    const mockAdapter: AiProviderAdapter = {
      name: "groq",
      isConfigured: () => true,
      async generateTurn(params) {
        callNum += 1;
        const sysPrompt = params.messages[0]?.content ?? "";
        sawLiveCartInPrompt =
          sysPrompt.includes("CURRENT LIVE CART") &&
          sysPrompt.includes(safeDish.id) &&
          sysPrompt.includes(`1x ${safeDish.name}`);

        if (callNum === 1) {
          // Simulate provider mistakenly emitting duplicate add_to_cart
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_dup_add",
                name: "add_to_cart",
                argumentsJson: JSON.stringify({ dishId: safeDish.id, quantity: 1 }),
              },
            ],
          };
        }
        if (callNum === 2) {
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_preview_ok",
                name: "preview_order",
                argumentsJson: "{}",
              },
            ],
          };
        }
        const reply = "Your order preview is ready within budget. Please confirm to place.";
        params.onToken(reply);
        return { text: reply, toolCalls: [], model: "mock-groq" };
      },
    };

    const res = await runSproutTurn({
      user,
      message: `I added ${safeDish.name} (${safeDish.id}) to my cart. Please call preview_order on my cart now.`,
      providerAdapters: { groq: mockAdapter },
    });

    assert.equal(sawLiveCartInPrompt, true);
    const dupTrace = res.toolTraces.find((t) => t.id === "tc_dup_add");
    assert.equal(dupTrace?.ok, true);
    assert.ok(dupTrace?.summary.includes("skipped duplicate add"));

    const previewTrace = res.toolTraces.find((t) => t.id === "tc_preview_ok");
    assert.equal(previewTrace?.ok, true);

    const afterCart = await viewCart(user);
    assert.equal(afterCart.itemCount, 1);
    assert.equal(afterCart.subtotal, safeDish.price);
    const orders = await prisma.order.findMany({ where: { userId } });
    assert.equal(orders.length, 0);
  });

  it("5. preserves existing cart cleanly across Groq quota exhaustion -> Gemini failover", async () => {
    const { token, userId } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

    const safeDish = await prisma.dish.findFirstOrThrow({
      where: {
        restaurantId: "R001",
        vegType: "veg",
        price: { lte: 350 },
        NOT: { allergens: { has: "peanut" } },
      },
    });

    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: safeDish.id, quantity: 1 },
    });

    const groqFail: AiProviderAdapter = {
      name: "groq",
      isConfigured: () => true,
      async generateTurn() {
        throw new ProviderAttemptError({
          provider: "groq",
          category: "quota_exhausted",
          retryable: true,
          statusCode: 429,
          message: "Groq quota exhausted",
        });
      },
    };

    let geminiCalls = 0;
    let geminiSawLiveCart = false;
    const geminiMock: AiProviderAdapter = {
      name: "gemini",
      isConfigured: () => true,
      async generateTurn(params) {
        geminiCalls += 1;
        const sysPrompt = params.messages[0]?.content ?? "";
        geminiSawLiveCart =
          sysPrompt.includes("CURRENT LIVE CART") &&
          sysPrompt.includes(safeDish.id);

        if (geminiCalls === 1) {
          return {
            text: "",
            model: "gemini-2.5-flash",
            toolCalls: [
              {
                id: "tc_gem_dup_add",
                name: "add_to_cart",
                argumentsJson: JSON.stringify({ dishId: safeDish.id, quantity: 1 }),
              },
              {
                id: "tc_gem_preview",
                name: "preview_order",
                argumentsJson: "{}",
              },
            ],
          };
        }
        const reply = "Preview ready from Gemini failover. Confirm to place your order.";
        params.onToken(reply);
        return { text: reply, toolCalls: [], model: "gemini-2.5-flash" };
      },
    };

    const res = await runSproutTurn({
      user,
      message: `I added ${safeDish.name} (${safeDish.id}) to my cart. Please call preview_order on my cart now.`,
      providerAdapters: {
        groq: groqFail,
        gemini: geminiMock,
      },
    });

    assert.equal(res.providerSummary?.finalProvider, "gemini");
    assert.equal(res.providerSummary?.fallbackOccurred, true);
    assert.equal(geminiSawLiveCart, true);
    assert.equal(
      res.toolTraces.find((t) => t.id === "tc_gem_dup_add")?.summary,
      "Kept existing cart item (skipped duplicate add)",
    );
    assert.equal(
      res.toolTraces.find((t) => t.id === "tc_gem_preview")?.ok,
      true,
    );
    const afterCart = await viewCart(user);
    assert.equal(afterCart.itemCount, 1);
    const orders = await prisma.order.findMany({ where: { userId } });
    assert.equal(orders.length, 0);
  });

  it("6. allows explicit quantity increase and strictly enforces ₹500 budget-overflow rejection", async () => {
    const { token, userId } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

    const safeDish = await prisma.dish.findFirstOrThrow({
      where: {
        restaurantId: "R001",
        vegType: "veg",
        price: { gte: 260, lte: 350 },
        NOT: { allergens: { has: "peanut" } },
      },
    });

    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: safeDish.id, quantity: 1 },
    });

    const initialCart = await viewCart(user);
    assert.equal(
      shouldPreventRedundantCartAdd(
        `Add one more ${safeDish.name} (${safeDish.id}) and preview my order`,
        { dishId: safeDish.id, quantity: 1 },
        initialCart,
      ),
      false,
    );

    let callNum = 0;
    const mockAdapter: AiProviderAdapter = {
      name: "groq",
      isConfigured: () => true,
      async generateTurn(params) {
        callNum += 1;
        if (callNum === 1) {
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_inc_qty",
                name: "add_to_cart",
                argumentsJson: JSON.stringify({ dishId: safeDish.id, quantity: 1 }),
              },
            ],
          };
        }
        if (callNum === 2) {
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_over_budget_preview",
                name: "preview_order",
                argumentsJson: "{}",
              },
            ],
          };
        }
        const reply = "Your updated total exceeds your ₹500 budget, so I cannot proceed.";
        params.onToken(reply);
        return { text: reply, toolCalls: [], model: "mock-groq" };
      },
    };

    const res = await runSproutTurn({
      user,
      message: `Add one more ${safeDish.name} (${safeDish.id}) and preview my order`,
      providerAdapters: { groq: mockAdapter },
    });

    assert.equal(res.toolTraces.find((t) => t.id === "tc_inc_qty")?.ok, true);
    const afterCart = await viewCart(user);
    assert.equal(afterCart.itemCount, 2);
    assert.ok(afterCart.totalAmount > 500);

    const previewTrace = res.toolTraces.find((t) => t.id === "tc_over_budget_preview");
    assert.equal(previewTrace?.ok, false);
    assert.match(previewTrace?.error ?? "", /exceeds.*budget/i);

    const orders = await prisma.order.findMany({ where: { userId } });
    assert.equal(orders.length, 0);
  });

  it("7. blocks place_order before valid preview confirmation and places order only after explicit confirmation", async () => {
    const { token, userId } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

    const safeDish = await prisma.dish.findFirstOrThrow({
      where: {
        restaurantId: "R001",
        vegType: "veg",
        price: { lte: 350 },
        NOT: { allergens: { has: "peanut" } },
      },
    });

    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: safeDish.id, quantity: 1 },
    });

    let confirmationId = "";
    let turn1Calls = 0;
    const turn1Adapter: AiProviderAdapter = {
      name: "groq",
      isConfigured: () => true,
      async generateTurn(params) {
        turn1Calls += 1;
        if (turn1Calls === 1) {
          // Attempting place_order before valid preview_order must fail server-side
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_premature_place",
                name: "place_order",
                argumentsJson: JSON.stringify({ confirmationId: "unpreviewed-invalid" }),
              },
            ],
          };
        }
        if (turn1Calls === 2) {
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_valid_preview",
                name: "preview_order",
                argumentsJson: "{}",
              },
            ],
          };
        }
        const reply = `Preview ready (${confirmationId}). Reply yes to confirm.`;
        params.onToken(reply);
        return { text: reply, toolCalls: [], model: "mock-groq" };
      },
    };

    const previewRes = await runSproutTurn({
      user,
      message: "Preview my cart before placing the order",
      providerAdapters: { groq: turn1Adapter },
    });

    assert.equal(
      previewRes.toolTraces.find((t) => t.id === "tc_premature_place")?.ok,
      false,
    );
    const previewTrace = previewRes.toolTraces.find((t) => t.id === "tc_valid_preview");
    assert.equal(previewTrace?.ok, true);
    confirmationId = (
      (previewTrace?.data as { preview?: { confirmationId?: string } })?.preview
        ?.confirmationId ?? ""
    );
    assert.ok(confirmationId.length > 0);
    assert.equal((await prisma.order.findMany({ where: { userId } })).length, 0);

    let turn2Calls = 0;
    const turn2Adapter: AiProviderAdapter = {
      name: "groq",
      isConfigured: () => true,
      async generateTurn(params) {
        turn2Calls += 1;
        if (turn2Calls === 1) {
          return {
            text: "",
            model: "mock-groq",
            toolCalls: [
              {
                id: "tc_confirmed_place",
                name: "place_order",
                argumentsJson: JSON.stringify({ confirmationId }),
              },
            ],
          };
        }
        const reply = "Your order has been placed.";
        params.onToken(reply);
        return { text: reply, toolCalls: [], model: "mock-groq" };
      },
    };

    const placeRes = await runSproutTurn({
      user,
      conversationId: previewRes.conversationId,
      message: "Yes, place the order now.",
      providerAdapters: { groq: turn2Adapter },
    });

    assert.equal(
      placeRes.toolTraces.find((t) => t.id === "tc_confirmed_place")?.ok,
      true,
    );
    const orders = await prisma.order.findMany({ where: { userId } });
    assert.equal(orders.length, 1);

    // Ensure exact 8 MCP tool names remain intact
    assert.deepEqual(
      MCP_TOOL_CATALOG.map((t) => t.name),
      [
        "search_restaurants",
        "get_menu",
        "add_to_cart",
        "view_cart",
        "preview_order",
        "place_order",
        "track_order",
        "cancel_order",
      ],
    );
  });
});
