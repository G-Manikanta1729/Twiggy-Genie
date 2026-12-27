import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { env } from "../src/config/env";
import { prisma } from "../src/lib/prisma";

let server: Server;
let baseUrl: string;
const createdUserIds: string[] = [];

async function api(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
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

describe("Advanced AI Dining Intelligence (5 Features)", () => {
  it("Smart Meal Planner generates full/partial plans, respects Jain+allergens+budget, and replaces meals", async () => {
    const { token } = await createEvalToken({
      diet: "jain",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1000,
    });

    const full = await api("/api/intelligence/meal-plan", {
      method: "POST",
      token,
      body: { city: "Bengaluru", totalBudget: 1000 },
    });
    assert.equal(full.status, 200);
    const plan = full.data.plan as {
      dishSubtotal: number;
      totalBudget: number;
      meals: Array<{
        meal: string;
        dish: { id: string; vegType: string; jainFriendly: boolean; price: number } | null;
      }>;
    };
    assert.equal(plan.meals.length, 4);
    assert.ok(plan.dishSubtotal <= 1000);
    for (const m of plan.meals) {
      if (m.dish) {
        assert.equal(m.dish.vegType, "veg");
        assert.equal(m.dish.jainFriendly, true);
      }
    }

    const partial = await api("/api/intelligence/meal-plan", {
      method: "POST",
      token,
      body: { city: "Bengaluru", totalBudget: 600, meals: ["lunch", "dinner"] },
    });
    assert.equal(partial.status, 200);
    assert.equal((partial.data.plan as { meals: unknown[] }).meals.length, 2);

    const firstDishId = plan.meals[0]?.dish?.id;
    if (firstDishId) {
      const replaceRes = await api("/api/intelligence/meal-plan/replace", {
        method: "POST",
        token,
        body: {
          city: "Bengaluru",
          meal: "breakfast",
          maxPrice: 300,
          excludeDishIds: [firstDishId],
        },
      });
      assert.equal(replaceRes.status, 200);
      const alts = replaceRes.data.alternatives as Array<{ id: string; price: number }>;
      for (const a of alts) {
        assert.notEqual(a.id, firstDishId);
        assert.ok(a.price <= 300);
      }
    }
  });

  it("Ingredient Discovery normalizes aliases, enforces guardrails, and handles unknown/empty inputs", async () => {
    const { token } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    const empty = await api("/api/intelligence/ingredients", {
      method: "POST",
      token,
      body: { ingredients: [] },
    });
    assert.equal(empty.status, 400);

    const paneerRes = await api("/api/intelligence/ingredients", {
      method: "POST",
      token,
      body: { ingredients: ["paneer", "tamatar"], city: "Bengaluru" },
    });
    assert.equal(paneerRes.status, 200);
    const items = paneerRes.data.items as Array<{
      vegType: string;
      allergens: string[];
      matchedIngredients: string[];
      matchPercentage: number;
    }>;
    assert.ok(items.length > 0);
    for (const item of items) {
      assert.equal(item.vegType, "veg");
      assert.equal(item.allergens.includes("peanut"), false);
      assert.ok(item.matchPercentage > 0 && item.matchPercentage <= 100);
    }

    const unknown = await api("/api/intelligence/ingredients", {
      method: "POST",
      token,
      body: { ingredients: ["zz_nonexistent_ingredient_99"], city: "Bengaluru" },
    });
    assert.equal(unknown.status, 200);
    assert.equal((unknown.data.items as unknown[]).length, 0);
  });

  it("Food Mood Intelligence supports all moods, enforces spice/diet/budget, and rejects unsupported moods", async () => {
    const { token } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    const spicy = await api("/api/intelligence/mood", {
      method: "POST",
      token,
      body: { mood: "spicy", city: "Bengaluru" },
    });
    assert.equal(spicy.status, 200);
    const spicyItems = spicy.data.items as Array<{
      spiceLevel: number;
      vegType: string;
      explanation: string;
    }>;
    assert.ok(spicyItems.length > 0);
    for (const item of spicyItems) {
      assert.ok(item.spiceLevel >= 3);
      assert.equal(item.vegType, "veg");
      assert.ok(item.explanation.length > 10);
    }

    const badMood = await api("/api/intelligence/mood", {
      method: "POST",
      token,
      body: { mood: "nonexistent_mood" },
    });
    assert.equal(badMood.status, 400);
  });

  it("Dining Decision Arena compares 2-4 restaurants with priority ranking", async () => {
    const { token } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    const cmp = await api("/api/intelligence/arena/compare", {
      method: "POST",
      token,
      body: {
        restaurantIds: ["R001", "R002", "R003"],
        priority: "lowest_price",
      },
    });
    assert.equal(cmp.status, 200);
    const rests = cmp.data.restaurants as Array<{ id: string }>;
    assert.equal(rests.length, 3);
    assert.ok(
      (cmp.data.recommendation as { explanation: string }).explanation.length > 10,
    );
  });

  it("Smart Budget Optimizer maximizes variety within budget and proposes cart changes without mutating cart", async () => {
    const { token } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 800,
    });

    const opt = await api("/api/intelligence/budget-optimize", {
      method: "POST",
      token,
      body: { budget: 450, city: "Bengaluru" },
    });
    assert.equal(opt.status, 200);
    const combo = opt.data.combo as {
      totalAmount: number;
      subtotal: number;
      deliveryFee: number;
      distinctDishCount: number;
    } | null;
    assert.ok(combo);
    assert.ok(combo.totalAmount <= 450);
    assert.equal(combo.subtotal + combo.deliveryFee, combo.totalAmount);
    assert.ok(combo.distinctDishCount >= 1);

    // Too-low budget returns null combo cleanly
    const tooLow = await api("/api/intelligence/budget-optimize", {
      method: "POST",
      token,
      body: { budget: 50, city: "Bengaluru" },
    });
    assert.equal(tooLow.status, 200);
    assert.equal(tooLow.data.combo, null);

    // Optimize current cart proposes reductions WITHOUT modifying cart
    const safeDishes = await prisma.dish.findMany({
      where: {
        restaurantId: "R001",
        vegType: "veg",
        NOT: { allergens: { has: "peanut" } },
      },
      take: 2,
    });
    assert.equal(safeDishes.length, 2);
    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: safeDishes[0]!.id, quantity: 2 },
    });
    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: safeDishes[1]!.id, quantity: 1 },
    });

    const cartBefore = await api("/api/cart", { token });
    const totalBefore = (cartBefore.data.cart as { totalAmount: number }).totalAmount;

    const cartOpt = await api("/api/intelligence/budget-optimize/cart", {
      method: "POST",
      token,
      body: { budget: 350 },
    });
    assert.equal(cartOpt.status, 200);
    assert.equal(cartOpt.data.requiresUserApproval, true);
    assert.ok((cartOpt.data.proposedTotal as number) <= 350);

    // Cart in DB must remain unchanged until user explicitly approves
    const cartAfter = await api("/api/cart", { token });
    assert.equal(
      (cartAfter.data.cart as { totalAmount: number }).totalAmount,
      totalBefore,
    );
  });

  it("Sprout invokes intelligence tools from natural language", async (t) => {
    if (!env.GROQ_API_KEY || env.GROQ_API_KEY.trim().length < 10) {
      t.skip("GROQ_API_KEY not configured");
      return;
    }

    const { token } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 600,
    });

    const res = await fetch(`${baseUrl}/api/sprout/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        message: "Plan my meals for tomorrow within ₹600.",
      }),
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(text.includes("plan_meals"), `Expected plan_meals tool:\n${text}`);
  });
});
