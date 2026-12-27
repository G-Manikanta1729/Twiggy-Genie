import assert from "node:assert/strict";
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { verifyAuthToken } from "../src/lib/jwt";
import { prisma } from "../src/lib/prisma";
import { MCP_TOOL_CATALOG } from "../src/mcp/tools";
import { createEvalTokenUser } from "../src/services/auth.service";
import { addToCart } from "../src/services/cart.service";
import {
  generateDishComparisonReport,
  INSUFFICIENT_WINNER_LABEL,
  prepareDishComparison,
} from "../src/services/dishCompare.service";
import { buildDishTransparency } from "../src/services/guardrails.service";
import {
  applyCompareAddDish,
  applyCompareToggleDish,
  buildCompareLimitWarning,
  MAX_COMPARE_DISHES,
  type CompareDishEntry,
} from "../../frontend/src/context/dishCompareReducer";

let server: Server;
let baseUrl = "";
const createdUserIds: string[] = [];

async function apiPost(
  routePath: string,
  body: unknown,
  token?: string,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${routePath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

async function createTempUser(profile: {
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

describe("Sprout Smart Dish Compare — End-to-End Verification", () => {
  it("1. CompareDishButton is wired across every dish-card surface without altering Decision Arena", () => {
    const frontendRoot = path.resolve(__dirname, "../../frontend/src");
    const requiredFiles = [
      "pages/RestaurantDetailPage.tsx",
      "pages/IntelligenceHubPage.tsx",
      "pages/FavoritesPage.tsx",
      "components/ContextualRecommendations.tsx",
      "components/FloatingSprout.tsx",
      "pages/GroupOrderPage.tsx",
    ];
    for (const rel of requiredFiles) {
      const content = fs.readFileSync(path.join(frontendRoot, rel), "utf8");
      assert.ok(
        content.includes("CompareDishButton"),
        `Expected CompareDishButton in ${rel}`,
      );
    }

    const appContent = fs.readFileSync(path.join(frontendRoot, "App.tsx"), "utf8");
    assert.ok(appContent.includes("DishCompareProvider"));
    assert.ok(appContent.includes("DishCompareBasket"));
    assert.ok(appContent.includes('path="/compare"'));
  });

  it("2. Compares multiple dishes across different restaurants, uses real prices, and drops unavailable IDs safely", async () => {
    const vegDishes = await prisma.dish.findMany({
      where: {
        vegType: "veg",
        allergens: { equals: [] },
        restaurant: { isOpen: true },
      },
      include: { restaurant: true },
      distinct: ["restaurantId"],
      take: 3,
    });
    assert.ok(vegDishes.length >= 2, "Expected >= 2 open restaurants with veg dishes");

    const { token } = await createTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const prep = await apiPost(
      "/api/intelligence/dish-compare/prepare",
      {
        dishIds: [vegDishes[0]!.id, vegDishes[1]!.id, "NON_EXISTENT_DISH_999"],
      },
      token,
    );

    assert.equal(prep.status, 200);
    const dishes = prep.data.dishes as Array<{
      id: string;
      price: number;
      restaurant: { id: string; name: string };
    }>;
    assert.equal(dishes.length, 2);
    assert.notEqual(dishes[0]!.restaurant.id, dishes[1]!.restaurant.id);
    assert.equal(dishes[0]!.price, vegDishes[0]!.price);
    assert.equal(dishes[1]!.price, vegDishes[1]!.price);
    assert.deepEqual(prep.data.unavailableDishIds, ["NON_EXISTENT_DISH_999"]);

    const missing = prep.data.missingCategories as {
      ingredientsMissing: boolean;
      tastesMissing: boolean;
    };
    assert.equal(missing.ingredientsMissing, true);
    assert.equal(missing.tastesMissing, true);
  });

  it("3. Analyzes previous delivered orders per user without saving inferred preferences as confirmed or leaking across users", async () => {
    const { token: tokenA, user: userA } = await createTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });
    const { token: tokenB } = await createTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const paneerDish = await prisma.dish.findFirst({
      where: {
        name: { contains: "Paneer", mode: "insensitive" },
        vegType: "veg",
        spiceLevel: { gte: 3 },
        restaurant: { isOpen: true },
      },
      include: { restaurant: true },
    });
    assert.ok(paneerDish, "Expected a Paneer dish in seeded DB");

    // Seed two delivered orders for User A containing paneer + spicy dish
    await prisma.order.create({
      data: {
        userId: userA.id,
        restaurantId: paneerDish.restaurantId,
        restaurantName: paneerDish.restaurant.name,
        confirmationId: `cmp_test_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        status: "DELIVERED",
        deliveredAt: new Date(),
        subtotal: paneerDish.price * 2,
        deliveryFee: 0,
        totalAmount: paneerDish.price * 2,
        etaMinutes: 25,
        items: {
          create: [
            {
              dishId: paneerDish.id,
              dishName: paneerDish.name,
              unitPrice: paneerDish.price,
              quantity: 2,
              lineTotal: paneerDish.price * 2,
            },
          ],
        },
      },
    });

    const sampleDish2 = await prisma.dish.findFirst({
      where: {
        id: { not: paneerDish.id },
        vegType: "veg",
        restaurant: { isOpen: true },
      },
    });
    assert.ok(sampleDish2);

    const prepA = await prepareDishComparison(userA, [paneerDish.id, sampleDish2.id]);
    assert.equal(prepA.orderInferredSuggestions.hasSufficientHistory, true);
    assert.ok(
      prepA.orderInferredSuggestions.suggestedIngredients.some(
        (s) => s.id === "paneer",
      ),
    );
    assert.ok(
      prepA.orderInferredSuggestions.suggestedTastes.some(
        (t) => t.id === "spicy",
      ),
    );

    // User A's DB profile remained untouched (no inferred fields written to profile)
    const freshUserA = await prisma.user.findUniqueOrThrow({ where: { id: userA.id } });
    assert.equal(freshUserA.diet, "veg");
    assert.deepEqual(freshUserA.allergens, []);

    // User B is strictly isolated and has insufficient history
    const prepB = await apiPost(
      "/api/intelligence/dish-compare/prepare",
      { dishIds: [paneerDish.id, sampleDish2.id] },
      tokenB,
    );
    assert.equal(prepB.status, 200);
    const inferredB = prepB.data.orderInferredSuggestions as {
      hasSufficientHistory: boolean;
      suggestedIngredients: unknown[];
    };
    assert.equal(inferredB.hasSufficientHistory, false);
    assert.equal(inferredB.suggestedIngredients.length, 0);

    // Also verify HTTP route returns User A's own suggestions cleanly
    const httpPrepA = await apiPost(
      "/api/intelligence/dish-compare/prepare",
      { dishIds: [paneerDish.id, sampleDish2.id] },
      tokenA,
    );
    assert.equal(httpPrepA.status, 200);
  });

  it("4. Supports all four Skip & Continue preference combinations cleanly without fabrication", async () => {
    const { user } = await createTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const dishes = await prisma.dish.findMany({
      where: {
        vegType: "veg",
        allergens: { equals: [] },
        restaurant: { isOpen: true },
      },
      take: 2,
    });
    assert.equal(dishes.length, 2);
    const dishIds = [dishes[0]!.id, dishes[1]!.id];

    const combos = [
      {
        selectedIngredients: ["paneer"],
        selectedTastes: ["spicy"],
        skippedIngredients: false,
        skippedTastes: false,
      },
      {
        selectedIngredients: ["paneer"],
        selectedTastes: [],
        skippedIngredients: false,
        skippedTastes: true,
      },
      {
        selectedIngredients: [],
        selectedTastes: ["spicy"],
        skippedIngredients: true,
        skippedTastes: false,
      },
      {
        selectedIngredients: [],
        selectedTastes: [],
        skippedIngredients: true,
        skippedTastes: true,
      },
    ];

    for (const combo of combos) {
      const report = await generateDishComparisonReport(user, {
        dishIds,
        acceptedInferredIngredients: [],
        acceptedInferredTastes: [],
        useAiNarrative: false,
        ...combo,
      });

      assert.equal(report.dishes.length, 2);
      assert.ok(report.recommendation.dishId);
      assert.ok(
        report.recommendation.unavailableData.some((u) =>
          u.toLowerCase().includes("full structured ingredient breakdowns are unavailable"),
        ),
      );
      if (combo.skippedIngredients) {
        const ingWinner = report.categoryWinners.find(
          (c) => c.category === "Best Ingredient Match",
        );
        assert.equal(ingWinner?.sufficientData, false);
        assert.equal(ingWinner?.headline, INSUFFICIENT_WINNER_LABEL);
      }
      if (combo.skippedTastes) {
        const tasteWinner = report.categoryWinners.find(
          (c) => c.category === "Best Taste Match",
        );
        assert.equal(tasteWinner?.sufficientData, false);
        assert.equal(tasteWinner?.headline, INSUFFICIENT_WINNER_LABEL);
      }
    }
  });

  it("5. Mandatory diet, allergen, and unknown-allergen guardrails cannot be overridden by price or Skip & Continue", async () => {
    const { user } = await createTempUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    const unsafePeanutDish = await prisma.dish.findFirst({
      where: {
        vegType: "veg",
        allergens: { has: "peanut" },
        restaurant: { isOpen: true },
      },
    });
    const nonVegDish = await prisma.dish.findFirst({
      where: {
        vegType: "nonveg",
        restaurant: { isOpen: true },
      },
    });
    const safeVegDish = await prisma.dish.findFirst({
      where: {
        vegType: "veg",
        NOT: { allergens: { has: "peanut" } },
        price: { lte: 500 },
        restaurant: { isOpen: true },
      },
    });

    assert.ok(unsafePeanutDish && nonVegDish && safeVegDish);

    const report = await generateDishComparisonReport(user, {
      dishIds: [unsafePeanutDish.id, nonVegDish.id, safeVegDish.id],
      selectedIngredients: [],
      selectedTastes: [],
      acceptedInferredIngredients: [],
      acceptedInferredTastes: [],
      skippedIngredients: true,
      skippedTastes: true,
      useAiNarrative: false,
    });

    const evaluatedUnsafe = report.dishes.find((d) => d.id === unsafePeanutDish.id)!;
    const evaluatedNonVeg = report.dishes.find((d) => d.id === nonVegDish.id)!;
    assert.equal(evaluatedUnsafe.safeForProfile, false);
    assert.equal(evaluatedNonVeg.safeForProfile, false);
    // Overall winner must strictly be the safe veg dish regardless of price
    assert.equal(report.recommendation.dishId, safeVegDish.id);

    // When ALL dishes fail safety, report announces no winner instead of fabricating one
    const allUnsafeReport = await generateDishComparisonReport(user, {
      dishIds: [unsafePeanutDish.id, nonVegDish.id],
      selectedIngredients: [],
      selectedTastes: [],
      acceptedInferredIngredients: [],
      acceptedInferredTastes: [],
      skippedIngredients: true,
      skippedTastes: true,
      useAiNarrative: false,
    });
    assert.equal(allUnsafeReport.recommendation.dishId, null);
    for (const cw of allUnsafeReport.categoryWinners) {
      assert.equal(cw.sufficientData, false);
      assert.equal(cw.headline, INSUFFICIENT_WINNER_LABEL);
    }

    // Real addToCart still blocks unsafe dish deterministically
    await assert.rejects(
      () => addToCart(user, { dishId: unsafePeanutDish.id, quantity: 1 }),
    );

    // Unknown/ambiguous allergen metadata fails safely with unavailable status
    const unknownTransparency = buildDishTransparency(
      {
        id: "UNKNOWN_TEST",
        name: "Mystery Dish",
        vegType: "veg",
        jainFriendly: true,
        allergens: null,
        price: 150,
      },
      { diet: "veg", allergens: ["peanut"], maxBudget: 500 },
    );
    assert.equal(unknownTransparency.allergenSafe, false);
    assert.equal(unknownTransparency.allergenInfoStatus, "unavailable");

    // Verify explainability fields on generated recommendation
    assert.ok(report.recommendation.mandatoryGuardrailsApplied.length >= 3);
    assert.ok(report.recommendation.unavailableData.length >= 1);

    // Single-restaurant cart conflict enforcement when adding compared dishes from 2 kitchens
    const otherKitchenSafeDish = await prisma.dish.findFirst({
      where: {
        restaurantId: { not: safeVegDish.restaurantId },
        vegType: "veg",
        NOT: { allergens: { has: "peanut" } },
        price: { lte: 500 },
        restaurant: { isOpen: true },
      },
    });
    assert.ok(otherKitchenSafeDish);
    await addToCart(user, { dishId: safeVegDish.id, quantity: 1 });
    await assert.rejects(
      () => addToCart(user, { dishId: otherKitchenSafeDish.id, quantity: 1 }),
      (err: unknown) =>
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        (err as { code?: string }).code === "CONFLICT",
    );
  });

  it("6. Existing Decision Arena API and all 8 required MCP tools remain intact", async () => {
    const arenaRes = await apiPost("/api/intelligence/arena/compare", {
      city: "Bengaluru",
      priority: "highest_rating",
    });
    assert.equal(arenaRes.status, 200);
    assert.ok(Array.isArray(arenaRes.data.restaurants));
    assert.equal(MCP_TOOL_CATALOG.length, 8);
  });

  it("7. Smart Dish Compare six-dish cap sets limitWarning synchronously and preserves duplicates & removals", () => {
    const sampleDishes: CompareDishEntry[] = Array.from({ length: 7 }, (_, idx) => ({
      id: `D_CAP_${idx + 1}`,
      name: `Sample Dish ${idx + 1}`,
      restaurantId: "R001",
      restaurantName: "Sample Kitchen",
      price: 150 + idx * 10,
      vegType: "veg",
      spiceLevel: 2,
    }));

    let basket: CompareDishEntry[] = [];
    for (let i = 0; i < MAX_COMPARE_DISHES; i++) {
      const outcome = applyCompareAddDish(basket, sampleDishes[i]!);
      assert.equal(outcome.added, true);
      assert.equal(outcome.limitReached, false);
      assert.equal(outcome.limitWarning, null);
      basket = outcome.nextItems;
    }
    assert.equal(basket.length, 6);

    // Duplicate selection while full removes item via toggle or no-ops via addDish without false warning
    const dupAdd = applyCompareAddDish(basket, sampleDishes[0]!);
    assert.equal(dupAdd.added, false);
    assert.equal(dupAdd.limitReached, false);
    assert.equal(dupAdd.limitWarning, null);
    assert.equal(dupAdd.nextItems.length, 6);

    // Attempting a 7th distinct dish must immediately trigger limitWarning & keep cap at 6
    const seventhAdd = applyCompareAddDish(basket, sampleDishes[6]!);
    assert.equal(seventhAdd.added, false);
    assert.equal(seventhAdd.limitReached, true);
    assert.equal(seventhAdd.limitWarning, buildCompareLimitWarning());
    assert.equal(seventhAdd.nextItems.length, 6);

    const seventhToggle = applyCompareToggleDish(basket, sampleDishes[6]!);
    assert.equal(seventhToggle.added, false);
    assert.equal(seventhToggle.limitReached, true);
    assert.equal(seventhToggle.limitWarning, buildCompareLimitWarning());
    assert.equal(seventhToggle.nextItems.length, 6);

    // Verify DishCompareContext.tsx uses the synchronous ref-backed path
    const contextSource = fs.readFileSync(
      path.resolve(__dirname, "../../frontend/src/context/DishCompareContext.tsx"),
      "utf8",
    );
    assert.ok(contextSource.includes("applyCompareAddDish(itemsRef.current"));
    assert.ok(contextSource.includes("applyCompareToggleDish(itemsRef.current"));
  });
});
