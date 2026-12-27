import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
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

async function createEvalToken(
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

describe("Guided Interactive Group Dining Poll (Stages 1-9)", () => {
  it("supports end-to-end guided poll, independent progress, guardrails, analysis, approval, and idempotent concurrent cart sync", async () => {
    const organizer = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      budget: 2000,
    });
    const participant = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      budget: 2000,
    });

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
      body: { displayName: "Sri Vishnu" },
    });
    assert.equal(joined.status, 200);
    const partParticipantId = (
      joined.data.participant as { participantId: string }
    ).participantId;

    // Non-organizer cannot start poll
    const unauthStart = await api(`/api/group-orders/${shareCode}/poll`, {
      method: "POST",
      token: participant.token,
      body: { title: "Unauthorized" },
    });
    assert.equal(unauthStart.status, 403);

    // Organizer starts poll
    const started = await api(`/api/group-orders/${shareCode}/poll`, {
      method: "POST",
      token: organizer.token,
      body: { title: "Guided Group Dinner" },
    });
    assert.equal(started.status, 201);

    // Incomplete preference cannot be marked completed
    const incompletePref = await api(
      `/api/group-orders/${shareCode}/poll/preferences`,
      {
        method: "PUT",
        token: organizer.token,
        body: { preferredCuisines: ["South Indian"], complete: true },
      },
    );
    assert.equal(incompletePref.status, 400);

    // Organizer & Participant complete 5-step preferences
    const orgPref = await api(
      `/api/group-orders/${shareCode}/poll/preferences`,
      {
        method: "PUT",
        token: organizer.token,
        body: {
          preferredCuisines: ["South Indian"],
          preferredDiet: "veg",
          preferredBudget: 500,
          preferredSpice: 3,
          preferencesStep: 5,
          complete: true,
        },
      },
    );
    assert.equal(orgPref.status, 200);

    const partPref = await api(
      `/api/group-orders/${shareCode}/poll/preferences`,
      {
        method: "PUT",
        token: participant.token,
        body: {
          preferredCuisines: ["South Indian"],
          preferredDiet: "veg",
          preferredBudget: 450,
          preferredSpice: 4,
          preferencesStep: 5,
          complete: true,
        },
      },
    );
    assert.equal(partPref.status, 200);

    // Dish discovery returns safe R001 dishes
    const discRes = await api(
      `/api/group-orders/${shareCode}/poll/dishes?restaurantId=R001`,
      { token: organizer.token },
    );
    assert.equal(discRes.status, 200);
    const r001Dishes = discRes.data.items as Array<{ id: string; vegType: string }>;
    assert.ok(r001Dishes.length >= 2);
    assert.ok(r001Dishes.every((d) => d.vegType === "veg"));

    // Guardrail check: non-veg dish D0002 blocked for veg user
    const blockedSel = await api(
      `/api/group-orders/${shareCode}/poll/selections`,
      {
        method: "PUT",
        token: organizer.token,
        body: { dishId: "D0002", quantity: 1 },
      },
    );
    assert.equal(blockedSel.status, 400);

    // Organizer selects r001Dishes[0] qty 2, Participant selects r001Dishes[1] qty 1
    await api(`/api/group-orders/${shareCode}/poll/selections`, {
      method: "PUT",
      token: organizer.token,
      body: { dishId: r001Dishes[0].id, quantity: 2 },
    });
    await api(`/api/group-orders/${shareCode}/poll/selections`, {
      method: "PUT",
      token: participant.token,
      body: { dishId: r001Dishes[1].id, quantity: 1 },
    });

    await api(`/api/group-orders/${shareCode}/poll/selections/complete`, {
      method: "POST",
      token: organizer.token,
    });
    const partComplete = await api(
      `/api/group-orders/${shareCode}/poll/selections/complete`,
      { method: "POST", token: participant.token },
    );
    const members = partComplete.data.members as Array<{
      participantId: string;
      overallStatus: string;
    }>;
    assert.ok(members.every((m) => m.overallStatus === "Completed"));

    // Organizer runs Sprout analysis
    const analyzed = await api(`/api/group-orders/${shareCode}/poll/analyze`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(analyzed.status, 200);
    assert.ok(
      (analyzed.data.poll as { analysisSummary: unknown }).analysisSummary,
    );

    // Participant cannot approve recommendations
    const partApprove = await api(
      `/api/group-orders/${shareCode}/poll/recommendations/approve`,
      {
        method: "POST",
        token: participant.token,
        body: { dishId: r001Dishes[0].id, approved: true },
      },
    );
    assert.equal(partApprove.status, 403);

    // Organizer finalizes, reopens, and re-finalizes
    const fin1 = await api(`/api/group-orders/${shareCode}/poll/finalize`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(fin1.status, 200);

    const reopened = await api(`/api/group-orders/${shareCode}/poll/reopen`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(reopened.status, 200);
    assert.equal(
      (reopened.data.poll as { status: string }).status,
      "OPEN",
    );

    const fin2 = await api(`/api/group-orders/${shareCode}/poll/finalize`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(fin2.status, 200);

    // Concurrent idempotent Add Poll Selections to Group Cart
    const [sync1, sync2] = await Promise.all([
      api(`/api/group-orders/${shareCode}/poll/add-to-cart`, {
        method: "POST",
        token: organizer.token,
      }),
      api(`/api/group-orders/${shareCode}/poll/add-to-cart`, {
        method: "POST",
        token: organizer.token,
      }),
    ]);
    assert.equal(sync1.status, 200);
    assert.equal(sync2.status, 200);
    const totalAdded =
      (sync1.data.addedCount as number) + (sync2.data.addedCount as number);
    assert.equal(totalAdded, 2);

    // Verify exact participant ownership in shared group cart
    const groupAfter = await api(`/api/group-orders/${shareCode}`);
    const items = (
      groupAfter.data.group as {
        items: Array<{ participantId: string; dishId: string; quantity: number }>;
      }
    ).items;
    assert.equal(items.length, 2, `Expected 2 items, got: ${JSON.stringify({ items, orgParticipantId, partParticipantId })}`);
    const orgItem = items.find((i) => i.participantId === orgParticipantId);
    const partItem = items.find((i) => i.participantId === partParticipantId);
    assert.ok(orgItem, `orgItem missing: ${JSON.stringify({ orgParticipantId, items })}`);
    assert.equal(orgItem?.dishId, r001Dishes[0].id);
    assert.equal(orgItem?.quantity, 2);
    assert.equal(partItem?.dishId, r001Dishes[1].id);
    assert.equal(partItem?.quantity, 1);

    // Existing group checkout succeeds
    const checkout = await api(`/api/group-orders/${shareCode}/checkout`, {
      method: "POST",
      token: organizer.token,
      body: { confirmHighValue: true },
    });
    assert.equal(checkout.status, 201);
  });
});
