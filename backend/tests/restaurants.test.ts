import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { evaluateDishGuardrails } from "../src/services/guardrails.service";

let server: Server;
let baseUrl: string;
const evalUserIds: string[] = [];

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
}): Promise<string> {
  const res = await api("/api/eval/token", { method: "POST", body: profile });
  assert.equal(res.status, 201);
  const token = res.data.token as string;
  const me = await api("/api/auth/me", { token });
  evalUserIds.push((me.data.user as Record<string, unknown>).id as string);
  return token;
}

before(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (evalUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: evalUserIds } } });
  }
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
  await prisma.$disconnect();
});

describe("Feature 2 — Restaurant Discovery, Menu & Guardrails", () => {
  it("preserves exact dataset counts and original IDs in Neon", async () => {
    const [restCount, dishCount, r001, d0001] = await Promise.all([
      prisma.restaurant.count(),
      prisma.dish.count(),
      prisma.restaurant.findUnique({ where: { id: "R001" } }),
      prisma.dish.findUnique({ where: { id: "D0001" } }),
    ]);
    assert.equal(restCount, 120);
    assert.equal(dishCount, 3000);
    assert.ok(r001);
    assert.equal(r001.city, "Bengaluru");
    assert.ok(d0001);
    assert.equal(d0001.restaurantId, "R001");
  });

  it("lists, searches, filters, and paginates restaurants", async () => {
    const all = await api("/api/restaurants?limit=12");
    assert.equal(all.status, 200);
    const pagination = all.data.pagination as Record<string, number>;
    assert.equal(pagination.total, 120);
    assert.equal(pagination.totalPages, 10);

    const openOnly = await api("/api/restaurants?onlyOpen=true&limit=50");
    assert.equal(openOnly.status, 200);
    assert.equal((openOnly.data.pagination as Record<string, number>).total, 111);

    const blr = await api("/api/restaurants?city=Bengaluru&limit=50");
    assert.equal(blr.status, 200);
    assert.equal((blr.data.pagination as Record<string, number>).total, 20);
  });

  it("retrieves menu for R001 and reports closed restaurant status on R013", async () => {
    const menu = await api("/api/restaurants/R001/menu");
    assert.equal(menu.status, 200);
    assert.equal((menu.data.items as unknown[]).length, 25);

    const closed = await api("/api/restaurants/R013/menu");
    assert.equal(closed.status, 200);
    assert.equal((closed.data.restaurant as Record<string, unknown>).isOpen, false);

    const missing = await api("/api/restaurants/R999/menu");
    assert.equal(missing.status, 404);
  });

  it("enforces diet, allergen, and budget guardrails in menu responses", async () => {
    const jainToken = await createEvalToken({
      diet: "jain",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 300,
    });

    const safeMenu = await api(
      "/api/restaurants/R001/menu?onlySafe=true&respectProfile=true",
      { token: jainToken },
    );
    assert.equal(safeMenu.status, 200);
    const items = safeMenu.data.items as Array<Record<string, unknown>>;
    for (const item of items) {
      assert.equal(item.vegType, "veg");
      assert.equal(item.jainFriendly, true);
      assert.equal((item.allergens as string[]).includes("peanut"), false);
      assert.ok((item.price as number) <= 300);
    }
  });

  it("treats missing or ambiguous allergen metadata as unsafe", () => {
    const missingAllergens = evaluateDishGuardrails(
      {
        id: "TEST1",
        name: "Mystery Dish",
        vegType: "veg",
        jainFriendly: true,
        allergens: null,
        price: 150,
      },
      { diet: "veg", allergens: ["peanut"], maxBudget: 500 },
    );
    assert.equal(missingAllergens.safe, false);
    assert.equal(missingAllergens.allergenSafe, false);

    const eggConflict = evaluateDishGuardrails(
      {
        id: "TEST2",
        name: "Egg Roll",
        vegType: "egg",
        jainFriendly: false,
        allergens: [],
        price: 150,
      },
      { diet: "eggetarian", allergens: ["egg"], maxBudget: 500 },
    );
    assert.equal(eggConflict.safe, false);
    assert.deepEqual(eggConflict.matchedAllergens, ["egg"]);
  });

  it("uses Haversine GPS ETA when address has coordinates and explicit fallback otherwise", async () => {
    const token = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const noGps = await api("/api/restaurants/R001", { token });
    assert.equal(noGps.status, 200);
    const eta1 = (noGps.data.restaurant as Record<string, unknown>).eta as Record<
      string,
      unknown
    >;
    assert.equal(eta1.etaSource, "city_fallback_no_gps");
    assert.equal(eta1.distanceKm, null);

    await api("/api/profile/addresses", {
      method: "POST",
      token,
      body: {
        label: "Home",
        line1: "100 Indiranagar",
        city: "Bengaluru",
        lat: 12.9784,
        lng: 77.6408,
        isDefault: true,
      },
    });

    const withGps = await api("/api/restaurants/R001", { token });
    assert.equal(withGps.status, 200);
    const eta2 = (withGps.data.restaurant as Record<string, unknown>)
      .eta as Record<string, unknown>;
    assert.equal(eta2.etaSource, "haversine_gps");
    assert.equal(typeof eta2.distanceKm, "number");
  });
});
