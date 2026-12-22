import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";

let server: Server;
let baseUrl: string;
const createdUserIds: string[] = [];
const createdEmails: string[] = [];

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

before(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (createdEmails.length > 0 || createdUserIds.length > 0) {
    await prisma.user.deleteMany({
      where: {
        OR: [
          { id: { in: createdUserIds } },
          { email: { in: createdEmails } },
        ],
      },
    });
  }
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
  await prisma.$disconnect();
});

describe("Feature 1 — Authentication, Profile & Eval Token", () => {
  const runTag = crypto.randomUUID().slice(0, 8);
  const emailA = `test-a-${runTag}@twiggy-genie.local`;
  const emailB = `test-b-${runTag}@twiggy-genie.local`;
  const password = "StrongPassword123!";
  createdEmails.push(emailA, emailB);

  let tokenA = "";
  let tokenB = "";
  let address1Id = "";
  let address2Id = "";

  it("GET /api/health reports connected database", async () => {
    const res = await api("/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.data.status, "ok");
    assert.equal(res.data.database, "connected");
  });

  it("POST /api/auth/register creates user, hashes password, and normalizes fields", async () => {
    const res = await api("/api/auth/register", {
      method: "POST",
      body: {
        name: "Aarav Test",
        email: emailA.toUpperCase(),
        password,
        city: "bengaluru",
        diet: "veg",
        allergens: ["Peanuts", "PEANUT", "tree nuts"],
        budget: 450,
      },
    });

    assert.equal(res.status, 201);
    assert.equal(typeof res.data.token, "string");
    tokenA = res.data.token as string;

    const user = res.data.user as Record<string, unknown>;
    assert.equal(user.email, emailA);
    assert.equal(user.city, "Bengaluru");
    assert.equal(user.diet, "veg");
    assert.deepEqual(user.allergens, ["peanut", "tree_nut"]);
    assert.equal(user.budget, 450);
    assert.equal("passwordHash" in user, false);
    assert.equal("tokenVersion" in user, false);
    createdUserIds.push(user.id as string);

    const dbUser = await prisma.user.findUnique({ where: { id: user.id as string } });
    assert.ok(dbUser);
    assert.notEqual(dbUser.passwordHash, password);
    assert.ok(dbUser.passwordHash.startsWith("$2"));
  });

  it("rejects duplicate email registration with 409", async () => {
    const res = await api("/api/auth/register", {
      method: "POST",
      body: {
        name: "Duplicate User",
        email: emailA,
        password,
      },
    });
    assert.equal(res.status, 409);
  });

  it("rejects invalid diet, weak password, and out-of-range budget with 400", async () => {
    const badDiet = await api("/api/auth/register", {
      method: "POST",
      body: {
        name: "Bad Diet",
        email: `baddiet-${runTag}@twiggy-genie.local`,
        password,
        diet: "keto",
      },
    });
    assert.equal(badDiet.status, 400);

    const weakPw = await api("/api/auth/register", {
      method: "POST",
      body: {
        name: "Weak PW",
        email: `weakpw-${runTag}@twiggy-genie.local`,
        password: "123",
      },
    });
    assert.equal(weakPw.status, 400);

    const badBudget = await api("/api/auth/register", {
      method: "POST",
      body: {
        name: "Bad Budget",
        email: `badbudget-${runTag}@twiggy-genie.local`,
        password,
        budget: 10,
      },
    });
    assert.equal(badBudget.status, 400);
  });

  it("POST /api/auth/login validates credentials and rejects wrong password", async () => {
    const wrong = await api("/api/auth/login", {
      method: "POST",
      body: { email: emailA, password: "WrongPassword!" },
    });
    assert.equal(wrong.status, 401);

    const unknown = await api("/api/auth/login", {
      method: "POST",
      body: { email: `nobody-${runTag}@twiggy-genie.local`, password },
    });
    assert.equal(unknown.status, 401);

    const ok = await api("/api/auth/login", {
      method: "POST",
      body: { email: emailA.toUpperCase(), password },
    });
    assert.equal(ok.status, 200);
    assert.equal(typeof ok.data.token, "string");
    tokenA = ok.data.token as string;
  });

  it("GET /api/auth/me requires valid bearer token", async () => {
    const missing = await api("/api/auth/me");
    assert.equal(missing.status, 401);

    const bad = await api("/api/auth/me", { token: "not-a-valid-jwt" });
    assert.equal(bad.status, 401);

    const ok = await api("/api/auth/me", { token: tokenA });
    assert.equal(ok.status, 200);
    const user = ok.data.user as Record<string, unknown>;
    assert.equal(user.email, emailA);
  });

  it("PATCH /api/profile supports all four diet values and persists updates", async () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"] as const) {
      const res = await api("/api/profile", {
        method: "PATCH",
        token: tokenA,
        body: { diet, city: "Hyderabad", budget: 750, allergens: ["shellfish"] },
      });
      assert.equal(res.status, 200);
      const user = res.data.user as Record<string, unknown>;
      assert.equal(user.diet, diet);
      assert.equal(user.city, "Hyderabad");
      assert.equal(user.budget, 750);
      assert.deepEqual(user.allergens, ["shellfish"]);
    }
  });

  it("manages addresses with atomic default switching and promotes next on delete", async () => {
    const a1 = await api("/api/profile/addresses", {
      method: "POST",
      token: tokenA,
      body: {
        label: "Home",
        line1: "12 MG Road, Indiranagar",
        city: "Bengaluru",
        pincode: "560038",
        lat: 12.9716,
        lng: 77.5946,
      },
    });
    assert.equal(a1.status, 201);
    const addr1 = a1.data.address as Record<string, unknown>;
    assert.equal(addr1.isDefault, true);
    address1Id = addr1.id as string;

    const a2 = await api("/api/profile/addresses", {
      method: "POST",
      token: tokenA,
      body: {
        label: "Work",
        line1: "45 Cyber Towers, HITEC City",
        city: "Hyderabad",
        isDefault: true,
      },
    });
    assert.equal(a2.status, 201);
    const addr2 = a2.data.address as Record<string, unknown>;
    assert.equal(addr2.isDefault, true);
    address2Id = addr2.id as string;

    const list1 = await api("/api/profile/addresses", { token: tokenA });
    const items1 = list1.data.addresses as Array<Record<string, unknown>>;
    assert.equal(items1.length, 2);
    assert.equal(items1.filter((x) => x.isDefault === true).length, 1);
    assert.equal(items1.find((x) => x.id === address2Id)?.isDefault, true);

    const del = await api(`/api/profile/addresses/${address2Id}`, {
      method: "DELETE",
      token: tokenA,
    });
    assert.equal(del.status, 200);

    const list2 = await api("/api/profile/addresses", { token: tokenA });
    const items2 = list2.data.addresses as Array<Record<string, unknown>>;
    assert.equal(items2.length, 1);
    assert.equal(items2[0]?.id, address1Id);
    assert.equal(items2[0]?.isDefault, true);
  });

  it("enforces strict per-user isolation on addresses", async () => {
    const regB = await api("/api/auth/register", {
      method: "POST",
      body: {
        name: "Priya Isolated",
        email: emailB,
        password,
        city: "Pune",
        diet: "jain",
      },
    });
    assert.equal(regB.status, 201);
    tokenB = regB.data.token as string;
    createdUserIds.push((regB.data.user as Record<string, unknown>).id as string);

    const readB = await api("/api/profile/addresses", { token: tokenB });
    assert.equal((readB.data.addresses as unknown[]).length, 0);

    const patchOther = await api(`/api/profile/addresses/${address1Id}`, {
      method: "PATCH",
      token: tokenB,
      body: { label: "Hijacked" },
    });
    assert.equal(patchOther.status, 404);

    const delOther = await api(`/api/profile/addresses/${address1Id}`, {
      method: "DELETE",
      token: tokenB,
    });
    assert.equal(delOther.status, 404);
  });

  it("POST /api/auth/logout revokes existing JWT immediately", async () => {
    const out = await api("/api/auth/logout", { method: "POST", token: tokenB });
    assert.equal(out.status, 200);

    const afterLogout = await api("/api/auth/me", { token: tokenB });
    assert.equal(afterLogout.status, 401);
  });

  it("POST /api/eval/token satisfies exact challenge contract for all diets", async () => {
    const seenUserIds = new Set<string>();

    for (const diet of ["veg", "jain", "eggetarian", "nonveg"] as const) {
      const res = await api("/api/eval/token", {
        method: "POST",
        body: {
          diet,
          allergens: diet === "veg" ? ["peanut"] : [],
          city: "Hyderabad",
          budget: 500,
        },
      });
      assert.equal(res.status, 201);
      assert.deepEqual(Object.keys(res.data), ["token"]);
      const token = res.data.token as string;

      const me = await api("/api/auth/me", { token });
      assert.equal(me.status, 200);
      const user = me.data.user as Record<string, unknown>;
      assert.equal(user.diet, diet);
      assert.equal(user.city, "Hyderabad");
      assert.equal(user.budget, 500);
      assert.equal(user.isEvalUser, true);
      assert.equal(seenUserIds.has(user.id as string), false);
      seenUserIds.add(user.id as string);
      createdUserIds.push(user.id as string);
    }
  });
});
