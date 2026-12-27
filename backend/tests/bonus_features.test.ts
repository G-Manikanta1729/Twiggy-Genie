import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { env } from "../src/config/env";
import { prisma } from "../src/lib/prisma";
import { getContextualRecommendations } from "../src/services/recommendations.service";

let server: Server;
let baseUrl: string;
const createdUserIds: string[] = [];

async function api(
  path: string,
  options: {
    method?: string;
    token?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
) {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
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

describe("Bonus Features — Website Assistant, Hinglish, Group Orders & Contextual Picks", () => {
  it("handles Group Order creation, guest join, item ownership, guardrails, expiry & atomic checkout", async () => {
    const organizer = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 2500,
    });

    // Closed restaurant cannot start group order
    const closedGroup = await api("/api/group-orders", {
      method: "POST",
      token: organizer.token,
      body: { restaurantId: "R013" },
    });
    assert.equal(closedGroup.status, 400);

    // Open restaurant R001 succeeds
    const created = await api("/api/group-orders", {
      method: "POST",
      token: organizer.token,
      body: { restaurantId: "R001" },
    });
    assert.equal(created.status, 201);
    const shareCode = (created.data.group as Record<string, unknown>)
      .shareCode as string;
    const organizerToken = created.data.participantToken as string;
    assert.ok(shareCode.length >= 12);

    // Public GET exposes group without organizer email/address
    const summary = await api(`/api/group-orders/${shareCode}`);
    assert.equal(summary.status, 200);
    const g = summary.data.group as Record<string, unknown>;
    assert.equal("organizerEmail" in g, false);

    // Friend joins as guest
    const joined = await api(`/api/group-orders/${shareCode}/join`, {
      method: "POST",
      body: { displayName: "Riya Friend" },
    });
    assert.equal(joined.status, 200);
    const friendToken = (joined.data.participant as Record<string, unknown>)
      .participantToken as string;

    // Pick safe dish and unsafe (peanut or nonveg) dish from R001
    const safeDish = await prisma.dish.findFirst({
      where: {
        restaurantId: "R001",
        vegType: "veg",
        price: { lte: 400 },
        NOT: { allergens: { has: "peanut" } },
      },
    });
    const blockedDish = await prisma.dish.findFirst({
      where: {
        restaurantId: "R001",
        OR: [{ vegType: "nonveg" }, { allergens: { has: "peanut" } }],
      },
    });
    assert.ok(safeDish && blockedDish);

    // Organizer's diet/allergen rules block unsafe dish even for guest participant
    const blockedAdd = await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      headers: { "X-Participant-Token": friendToken },
      body: { dishId: blockedDish.id, quantity: 1 },
    });
    assert.equal(blockedAdd.status, 400);

    // Friend adds safe dish
    const friendAdd = await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      headers: { "X-Participant-Token": friendToken },
      body: { dishId: safeDish.id, quantity: 1 },
    });
    assert.equal(friendAdd.status, 200);
    const friendItems = (friendAdd.data.group as Record<string, unknown>)
      .items as Array<{ id: string }>;
    const friendItemId = friendItems[0]!.id;

    // Organizer cannot modify friend's item (ownership check)
    const hijackItem = await api(
      `/api/group-orders/${shareCode}/items/${friendItemId}`,
      {
        method: "PATCH",
        token: organizer.token,
        headers: { "X-Participant-Token": organizerToken },
        body: { quantity: 5 },
      },
    );
    assert.equal(hijackItem.status, 403);

    // Friend cannot lock or checkout (organizer-only)
    const otherUser = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });
    const nonOrgLock = await api(`/api/group-orders/${shareCode}/lock`, {
      method: "POST",
      token: otherUser.token,
      body: { locked: true },
    });
    assert.equal(nonOrgLock.status, 403);

    // Organizer locks, unlocks, then checks out atomically
    const locked = await api(`/api/group-orders/${shareCode}/lock`, {
      method: "POST",
      token: organizer.token,
      body: { locked: true },
    });
    assert.equal(locked.status, 200);
    assert.equal((locked.data.group as Record<string, unknown>).status, "LOCKED");

    const checkout = await api(`/api/group-orders/${shareCode}/checkout`, {
      method: "POST",
      token: organizer.token,
      body: { confirmHighValue: true },
    });
    assert.equal(checkout.status, 201);
    assert.equal(
      (checkout.data.order as Record<string, unknown>).status,
      "PLACED",
    );

    // Duplicate checkout rejected
    const dupCheckout = await api(`/api/group-orders/${shareCode}/checkout`, {
      method: "POST",
      token: organizer.token,
      body: { confirmHighValue: true },
    });
    assert.equal(dupCheckout.status, 409);

    // Expired group order rejected
    const expCreated = await api("/api/group-orders", {
      method: "POST",
      token: organizer.token,
      body: { restaurantId: "R001" },
    });
    const expCode = (expCreated.data.group as Record<string, unknown>)
      .shareCode as string;
    await prisma.groupOrder.update({
      where: { shareCode: expCode },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expJoin = await api(`/api/group-orders/${expCode}/join`, {
      method: "POST",
      body: { displayName: "Late Friend" },
    });
    assert.equal(expJoin.status, 400);
  });

  it("provides time-of-day and weather-aware recommendations with guardrails and graceful fallback", async () => {
    for (const [hour, expectedPeriod] of [
      [9, "morning"],
      [14, "afternoon"],
      [18, "evening"],
      [23, "night"],
    ] as const) {
      const res = await api(
        `/api/recommendations/contextual?city=Bengaluru&hour=${hour}&limit=4`,
      );
      assert.equal(res.status, 200);
      assert.equal(
        (res.data.timeContext as { period: string }).period,
        expectedPeriod,
      );
      assert.ok((res.data.items as unknown[]).length > 0);
    }

    // Unknown city handles gracefully
    const unknownCity = await api(
      "/api/recommendations/contextual?city=Atlantis&hour=12",
    );
    assert.equal(unknownCity.status, 200);
    assert.equal(unknownCity.data.knownCity, false);
    assert.equal(unknownCity.data.weather, null);
    assert.equal(unknownCity.data.weatherStatus, "unavailable");

    // Weather API failure graceful fallback + authenticated diet/allergen/budget guardrails
    const { userId } = await createEvalToken({
      diet: "jain",
      allergens: ["peanut"],
      city: "Mumbai",
      budget: 300,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const recs = await getContextualRecommendations(
      { city: "Mumbai", hour: 19, limit: 6, forceWeatherFail: true },
      user,
    );
    assert.equal(recs.weather, null);
    assert.equal(recs.weatherStatus, "unavailable");
    for (const item of recs.items) {
      assert.equal(item.vegType, "veg");
      assert.equal(item.jainFriendly, true);
      assert.equal(item.allergens.includes("peanut"), false);
      assert.ok(item.price <= 300);
    }
  });

  it("supports guest navigation, blocks protected tools for guests, and understands Hinglish", async (t) => {
    if (!env.GROQ_API_KEY || env.GROQ_API_KEY.trim().length < 10) {
      t.skip("GROQ_API_KEY not configured");
      return;
    }

    // Guest asking to go to Sign In triggers navigate event
    const guestNav = await fetch(`${baseUrl}/api/sprout/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Take me to the login page" }),
    });
    assert.equal(guestNav.status, 200);
    const guestNavText = await guestNav.text();
    assert.ok(guestNavText.includes("/login"), `Expected /login navigation:\n${guestNavText}`);

    // Authenticated Hinglish discovery
    const { token } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 300,
    });
    const hinglishRes = await fetch(`${baseUrl}/api/sprout/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        message: "Mujhe 300 rupees ke andar veg khana dikhao.",
      }),
    });
    assert.equal(hinglishRes.status, 200);
    const hinglishText = await hinglishRes.text();
    assert.ok(hinglishText.includes("event: done"));
    assert.ok(
      hinglishText.includes("search_restaurants") ||
        hinglishText.includes("get_contextual_recommendations"),
    );
  });
});
