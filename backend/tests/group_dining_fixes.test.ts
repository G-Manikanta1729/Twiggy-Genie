import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { corsOrigins } from "../src/config/env";
import { prisma } from "../src/lib/prisma";
import { calculateDeliveryFee } from "../src/services/cart.service";

let server: Server;
let baseUrl = "";
const createdUserIds: string[] = [];

async function api(
  path: string,
  options: {
    method?: string;
    token?: string;
    participantToken?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.participantToken) {
    headers["X-Participant-Token"] = options.participantToken;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, headers: res.headers, data };
}

async function createEvalUser(
  overrides: Partial<{
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens: string[];
    city: string;
    budget: number;
  }> = {},
): Promise<{ token: string; userId: string }> {
  const res = await api("/api/eval/token", {
    method: "POST",
    body: {
      diet: overrides.diet ?? "veg",
      allergens: overrides.allergens ?? ["peanut"],
      city: overrides.city ?? "Bengaluru",
      budget: overrides.budget ?? 2000,
    },
  });
  assert.equal(res.status, 201);
  const token = res.data.token as string;
  const me = await api("/api/auth/me", { token });
  const userId = (me.data.user as { id: string }).id;
  createdUserIds.push(userId);
  return { token, userId };
}

before(async () => {
  server = app.listen(0, "127.0.0.1");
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

describe("Group Dining Poll Initialization & Shared Group Cart Fixes", () => {
  it("CORS preflight allows X-Participant-Token for cross-origin group poll & shared cart calls", async () => {
    const allowedOrigin = corsOrigins[0] ?? "http://localhost:5173";
    for (const path of [
      "/api/group-orders/TESTCODE/items",
      "/api/group-orders/TESTCODE/poll/guided",
    ]) {
      const preflight = await fetch(`${baseUrl}${path}`, {
        method: "OPTIONS",
        headers: {
          Origin: allowedOrigin,
          "Access-Control-Request-Method": path.endsWith("/items") ? "POST" : "GET",
          "Access-Control-Request-Headers":
            "authorization, content-type, x-participant-token",
        },
      });
      assert.ok(preflight.status === 200 || preflight.status === 204);
      const allowHeaders = (
        preflight.headers.get("access-control-allow-headers") ?? ""
      ).toLowerCase();
      assert.ok(
        allowHeaders.includes("x-participant-token"),
        `CORS Allow-Headers missing x-participant-token on ${path}: got "${allowHeaders}"`,
      );
      assert.equal(
        preflight.headers.get("access-control-allow-origin"),
        allowedOrigin,
      );
    }
  });

  it("Poll suite (tests 1-11): start, idempotent resume, refresh, 5 pref steps, dishes, analysis, finalize, concurrency, authz & incomplete recovery", async () => {
    const organizer = await createEvalUser({ diet: "veg", allergens: ["peanut"], budget: 2000 });
    const participant = await createEvalUser({ diet: "veg", allergens: ["peanut"], budget: 2000 });
    const outsider = await createEvalUser({ diet: "veg", allergens: [], budget: 2000 });

    const created = await api("/api/group-orders", {
      method: "POST",
      token: organizer.token,
      body: { restaurantId: "R001" },
    });
    assert.equal(created.status, 201);
    const shareCode = (created.data.group as { shareCode: string }).shareCode;

    const joined = await api(`/api/group-orders/${shareCode}/join`, {
      method: "POST",
      token: participant.token,
      body: { displayName: "Joined Friend" },
    });
    assert.equal(joined.status, 200);
    const partToken = (joined.data.participant as { participantToken: string }).participantToken;

    // 1. Starting a poll when no poll exists -> 201 created, resumed=false
    const started1 = await api(`/api/group-orders/${shareCode}/poll`, {
      method: "POST",
      token: organizer.token,
      body: { title: "Interactive Group Dining Poll" },
    });
    assert.equal(started1.status, 201);
    assert.equal(started1.data.resumed, false);
    const pollId = (started1.data.poll as { id: string }).id;
    assert.ok(pollId);

    // 2 & 9. Repeated / concurrent Start clicks resume cleanly with same pollId and zero duplicates
    const [r1, r2, r3] = await Promise.all([
      api(`/api/group-orders/${shareCode}/poll`, {
        method: "POST",
        token: organizer.token,
        body: { title: "Retry 1" },
      }),
      api(`/api/group-orders/${shareCode}/poll`, {
        method: "POST",
        token: organizer.token,
        body: { title: "Retry 2" },
      }),
      api(`/api/group-orders/${shareCode}/poll`, {
        method: "POST",
        token: organizer.token,
        body: { title: "Retry 3" },
      }),
    ]);
    for (const r of [r1, r2, r3]) {
      assert.equal(r.status, 200);
      assert.equal(r.data.resumed, true);
      assert.equal((r.data.poll as { id: string }).id, pollId);
    }

    // 4 & 5. Submitting preferences progressively across 5 steps (organizer & participant)
    for (const step of [2, 3, 4, 5]) {
      const stepRes = await api(`/api/group-orders/${shareCode}/poll/preferences`, {
        method: "PUT",
        token: organizer.token,
        body: {
          preferredCuisines: ["South Indian"],
          preferredDiet: "veg",
          preferredBudget: 500,
          preferredSpice: 3,
          ...(step === 5 ? { additionalNotes: "Quick delivery please", complete: true } : {}),
          preferencesStep: step,
        },
      });
      assert.equal(stepRes.status, 200);
    }

    const partPref = await api(`/api/group-orders/${shareCode}/poll/preferences`, {
      method: "PUT",
      token: participant.token,
      participantToken: partToken,
      body: {
        preferredCuisines: ["South Indian"],
        preferredDiet: "veg",
        preferredBudget: 450,
        preferredSpice: 4,
        preferencesStep: 5,
        complete: true,
      },
    });
    assert.equal(partPref.status, 200);

    // 3. Simulating page refresh (fresh GET summary + GET guided state) resumes active poll & step
    const refreshedGroup = await api(`/api/group-orders/${shareCode}`, {
      token: organizer.token,
    });
    assert.equal(refreshedGroup.status, 200);
    assert.equal(
      ((refreshedGroup.data.group as { callerParticipant?: { isOrganizer: boolean } }).callerParticipant)?.isOrganizer,
      true,
    );
    const resumedState = await api(`/api/group-orders/${shareCode}/poll/guided`, {
      token: participant.token,
      participantToken: partToken,
    });
    assert.equal(resumedState.status, 200);
    assert.equal((resumedState.data.poll as { id: string }).id, pollId);
    assert.equal(
      (resumedState.data.myPreferences as { preferencesCompleted: boolean; preferencesStep: number }).preferencesCompleted,
      true,
    );
    assert.equal(
      (resumedState.data.myPreferences as { preferencesStep: number }).preferencesStep,
      5,
    );

    // 10. Unauthorized outsider cannot access poll state or submit preferences; participant cannot finalize/analyze
    const outsiderGet = await api(`/api/group-orders/${shareCode}/poll/guided`, {
      token: outsider.token,
    });
    assert.equal(outsiderGet.status, 401);
    const outsiderPref = await api(`/api/group-orders/${shareCode}/poll/preferences`, {
      method: "PUT",
      token: outsider.token,
      body: { preferredCuisines: ["Chinese"] },
    });
    assert.equal(outsiderPref.status, 401);
    // Stale participant token from another user cannot grant outsider access when signed in as outsider
    const staleTokenHijack = await api(`/api/group-orders/${shareCode}/poll/guided`, {
      token: outsider.token,
      participantToken: partToken,
    });
    assert.equal(staleTokenHijack.status, 401);

    // 11. Incomplete/corrupted poll state recovery preserves participant preferences while healing options
    await prisma.groupPollOption.deleteMany({ where: { pollId } });
    await prisma.groupPoll.update({
      where: { id: pollId },
      data: { selectedRestaurantId: null, selectedCuisine: null },
    });
    const recovered = await api(`/api/group-orders/${shareCode}/poll`, {
      method: "POST",
      token: organizer.token,
      body: { title: "Recover" },
    });
    assert.equal(recovered.status, 200);
    assert.equal(recovered.data.resumed, true);
    assert.ok((recovered.data.poll as { options: unknown[] }).options.length >= 2);
    const stateAfterRecovery = await api(`/api/group-orders/${shareCode}/poll/guided`, {
      token: organizer.token,
    });
    assert.equal(
      (stateAfterRecovery.data.myPreferences as { additionalNotes: string }).additionalNotes,
      "Quick delivery please",
    );

    // 6. Selecting favourite dishes
    const dishesRes = await api(`/api/group-orders/${shareCode}/poll/dishes?restaurantId=R001`, {
      token: participant.token,
      participantToken: partToken,
    });
    assert.equal(dishesRes.status, 200);
    const dishes = dishesRes.data.items as Array<{ id: string }>;
    assert.ok(dishes.length >= 2);

    const orgSel = await api(`/api/group-orders/${shareCode}/poll/selections`, {
      method: "PUT",
      token: organizer.token,
      body: { dishId: dishes[0]!.id, quantity: 1 },
    });
    assert.equal(orgSel.status, 200);
    const partSel = await api(`/api/group-orders/${shareCode}/poll/selections`, {
      method: "PUT",
      token: participant.token,
      participantToken: partToken,
      body: { dishId: dishes[1]!.id, quantity: 1 },
    });
    assert.equal(partSel.status, 200);

    // 7. Generating group analysis
    const partAnalyze = await api(`/api/group-orders/${shareCode}/poll/analyze`, {
      method: "POST",
      token: participant.token,
    });
    assert.equal(partAnalyze.status, 403);
    const orgAnalyze = await api(`/api/group-orders/${shareCode}/poll/analyze`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(orgAnalyze.status, 200);
    assert.ok((orgAnalyze.data.poll as { analysisSummary: unknown }).analysisSummary);

    // 8. Finalizing poll & verifying finalized completion/reopen rules
    const finalized = await api(`/api/group-orders/${shareCode}/poll/finalize`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(finalized.status, 200);
    assert.equal((finalized.data.poll as { status: string }).status, "FINALIZED");

    const startFinalized = await api(`/api/group-orders/${shareCode}/poll`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(startFinalized.status, 409);

    const pushedToCart = await api(`/api/group-orders/${shareCode}/poll/add-to-cart`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(pushedToCart.status, 200);
    assert.equal(pushedToCart.data.addedCount, 2);

    const reopened = await api(`/api/group-orders/${shareCode}/poll/reopen`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(reopened.status, 200);
    assert.equal((reopened.data.poll as { status: string }).status, "OPEN");
  });

  it("Shared Group Cart suite (tests 1-10) + Cross-feature regressions", async () => {
    const organizer = await createEvalUser({ diet: "veg", allergens: ["peanut"], budget: 900 });
    const participant = await createEvalUser({ diet: "veg", allergens: ["peanut"], budget: 900 });
    const outsider = await createEvalUser({ diet: "nonveg", allergens: [], budget: 2000 });

    const menuRes = await api("/api/restaurants/R001/menu", { token: organizer.token });
    assert.equal(menuRes.status, 200);
    const safeDishes = (
      menuRes.data.items as Array<{
        id: string;
        price: number;
        vegType: string;
        allergens: string[];
      }>
    ).filter((d) => d.vegType === "veg" && !d.allergens.includes("peanut"));
    assert.ok(safeDishes.length >= 2);
    const dishA = safeDishes[0]!;
    const dishB = safeDishes[1]!;

    const allR001 = await api("/api/restaurants/R001/menu", { token: outsider.token });
    const blockedNonVegDish = (
      allR001.data.items as Array<{ id: string; vegType: string }>
    ).find((d) => d.vegType === "nonveg");
    const r002Menu = await api("/api/restaurants/R002/menu", { token: organizer.token });
    const r002Dish = (r002Menu.data.items as Array<{ id: string }>)[0]!;

    const created = await api("/api/group-orders", {
      method: "POST",
      token: organizer.token,
      body: { restaurantId: "R001" },
    });
    assert.equal(created.status, 201);
    const shareCode = (created.data.group as { shareCode: string }).shareCode;
    const orgParticipantId = created.data.participantId as string;

    const joined = await api(`/api/group-orders/${shareCode}/join`, {
      method: "POST",
      token: participant.token,
      body: { displayName: "Cart Buddy" },
    });
    assert.equal(joined.status, 200);
    const partParticipant = joined.data.participant as {
      participantId: string;
      participantToken: string;
    };

    // 1. Authorized participant adds valid dish with X-Participant-Token
    const partAdd = await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: participant.token,
      participantToken: partParticipant.participantToken,
      body: { dishId: dishA.id, quantity: 1 },
    });
    assert.equal(partAdd.status, 200);

    // 2. Organizer adds dish without needing localStorage X-Participant-Token (simulates Sprout/second device)
    const orgAdd = await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: organizer.token,
      body: { dishId: dishB.id, quantity: 1 },
    });
    assert.equal(orgAdd.status, 200);

    // 3. Unauthorized non-member rejected (even with stolen/stale participant token from another user!)
    const outsiderAdd = await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: outsider.token,
      body: { dishId: dishA.id, quantity: 1 },
    });
    assert.equal(outsiderAdd.status, 401);

    const hijackAdd = await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: outsider.token,
      participantToken: partParticipant.participantToken,
      body: { dishId: dishA.id, quantity: 1 },
    });
    assert.equal(hijackAdd.status, 401);

    // 4. Verify participant attribution & 7. subtotal/delivery calculations
    const summaryGroup = orgAdd.data.group as {
      callerParticipant?: { id: string; isOrganizer: boolean } | null;
      items: Array<{ id: string; participantId: string; dishId: string; quantity: number; lineTotal: number }>;
      subtotal: number;
      deliveryFee: number;
      totalAmount: number;
    };
    assert.equal(summaryGroup.callerParticipant?.id, orgParticipantId);
    assert.equal(summaryGroup.callerParticipant?.isOrganizer, true);

    const pItem = summaryGroup.items.find(
      (i) => i.participantId === partParticipant.participantId && i.dishId === dishA.id,
    );
    const oItem = summaryGroup.items.find(
      (i) => i.participantId === orgParticipantId && i.dishId === dishB.id,
    );
    assert.ok(pItem);
    assert.ok(oItem);
    const expectedSub1 = dishA.price + dishB.price;
    assert.equal(summaryGroup.subtotal, expectedSub1);
    assert.equal(summaryGroup.deliveryFee, calculateDeliveryFee(expectedSub1));
    assert.equal(summaryGroup.totalAmount, expectedSub1 + summaryGroup.deliveryFee);

    // 5. Update quantity & 8. synchronize across participants
    const qtyUp = await api(`/api/group-orders/${shareCode}/items/${pItem.id}`, {
      method: "PATCH",
      token: participant.token,
      participantToken: partParticipant.participantToken,
      body: { quantity: 2 },
    });
    assert.equal(qtyUp.status, 200);
    const syncOrganizer = await api(`/api/group-orders/${shareCode}`, {
      token: organizer.token,
    });
    assert.equal(syncOrganizer.status, 200);
    const syncedGroup = syncOrganizer.data.group as typeof summaryGroup;
    const expectedSub2 = dishA.price * 2 + dishB.price;
    assert.equal(syncedGroup.subtotal, expectedSub2);
    assert.equal(syncedGroup.totalAmount, expectedSub2 + calculateDeliveryFee(expectedSub2));

    // Public share link still loads cleanly without leaking organizer email
    const publicShare = await api(`/api/group-orders/${shareCode}`);
    assert.equal(publicShare.status, 200);
    assert.equal("organizerEmail" in (publicShare.data.group as Record<string, unknown>), false);

    // 9. Reject incompatible restaurant dish
    const wrongRest = await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: organizer.token,
      body: { dishId: r002Dish.id, quantity: 1 },
    });
    assert.equal(wrongRest.status, 400);

    // 10. Guardrails: block non-veg dish for veg participant & block over-budget checkout
    if (blockedNonVegDish) {
      const blockedGuard = await api(`/api/group-orders/${shareCode}/items`, {
        method: "POST",
        token: participant.token,
        participantToken: partParticipant.participantToken,
        body: { dishId: blockedNonVegDish.id, quantity: 1 },
      });
      assert.equal(blockedGuard.status, 400);
    }

    // Push cart well over ₹900 organizer budget to verify checkout guardrail
    await api(`/api/group-orders/${shareCode}/items/${oItem.id}`, {
      method: "PATCH",
      token: organizer.token,
      body: { quantity: 10 },
    });
    const budgetBlockedCheckout = await api(`/api/group-orders/${shareCode}/checkout`, {
      method: "POST",
      token: organizer.token,
      body: { confirmHighValue: true },
    });
    assert.equal(budgetBlockedCheckout.status, 400);
    assert.equal((budgetBlockedCheckout.data.error as { code: string }).code, "BUDGET_EXCEEDED");

    // 6. Removing dish recalculates totals cleanly
    const removed = await api(`/api/group-orders/${shareCode}/items/${oItem.id}`, {
      method: "PATCH",
      token: organizer.token,
      body: { quantity: 0 },
    });
    assert.equal(removed.status, 200);
    const afterRemove = removed.data.group as typeof summaryGroup;
    assert.equal(afterRemove.subtotal, dishA.price * 2);

    // Cross-feature regression: normal individual cart + preview + confirmHighValue intact
    const indAdd = await api("/api/cart/items", {
      method: "POST",
      token: organizer.token,
      body: { dishId: dishA.id, quantity: 1 },
    });
    assert.equal(indAdd.status, 200);
    const indPreview = await api("/api/orders/preview", {
      method: "POST",
      token: organizer.token,
      body: {},
    });
    assert.equal(indPreview.status, 200);
    assert.ok((indPreview.data.preview as { confirmationId: string }).confirmationId);
  });
});
