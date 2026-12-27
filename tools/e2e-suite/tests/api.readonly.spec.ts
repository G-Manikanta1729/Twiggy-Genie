import { expect, test } from "@playwright/test";
import { BACKEND_URL, apiJson } from "../helpers/env";

test.describe("Backend API Read-Only & Auth Enforcement", () => {
  test("GET /api/health reports connected database", async ({}, testInfo) => {
    const res = await apiJson<{ status: string; database: string }>("/api/health");
    await testInfo.attach("health.json", {
      body: JSON.stringify({ status: res.status, data: res.data }, null, 2),
      contentType: "application/json",
    });
    expect(res.status).toBe(200);
    expect(res.data.status).toBe("ok");
    expect(res.data.database).toBe("connected");
  });

  test("restaurant metadata, search, filtering, and menu return real dataset data", async () => {
    const meta = await apiJson<{ cities: string[]; cuisines: string[] }>(
      "/api/restaurants/metadata",
    );
    expect(meta.status).toBe(200);
    expect(meta.data.cities.length).toBeGreaterThanOrEqual(6);
    expect(meta.data.cuisines.length).toBeGreaterThan(0);

    const list = await apiJson<{ items: Array<{ id: string; city: string }> }>(
      "/api/restaurants?city=Bengaluru&limit=5&sortBy=rating_desc",
    );
    expect(list.status).toBe(200);
    expect(list.data.items.length).toBeGreaterThan(0);
    expect(list.data.items.every((r) => r.city === "Bengaluru")).toBe(true);

    const detail = await apiJson<{ restaurant: { id: string; name: string } }>(
      "/api/restaurants/R001",
    );
    expect(detail.status).toBe(200);
    expect(detail.data.restaurant.id).toBe("R001");

    const menu = await apiJson<{ items: Array<{ id: string; price: number }> }>(
      "/api/restaurants/R001/menu",
    );
    expect(menu.status).toBe(200);
    expect(menu.data.items.length).toBeGreaterThan(0);
  });

  test("protected commerce, profile, order, and MCP endpoints reject unauthenticated requests with 401", async () => {
    const protectedChecks: Array<[string, string]> = [
      ["GET", "/api/auth/me"],
      ["GET", "/api/profile"],
      ["GET", "/api/cart"],
      ["GET", "/api/orders"],
      ["POST", "/api/orders/preview"],
      ["POST", "/api/orders/NONEXISTENT/advance"],
      ["POST", "/api/orders/NONEXISTENT/cancel"],
    ];

    for (const [method, path] of protectedChecks) {
      const res = await apiJson(path, { method });
      expect(res.status, `${method} ${path} must return 401`).toBe(401);
    }

    const mcpUnauth = await fetch(`${BACKEND_URL}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mcpUnauth.status).toBe(401);
  });

  test("invalid inputs and nonexistent resources return proper 4xx responses", async () => {
    const badRest = await apiJson("/api/restaurants/NONEXISTENT_ID_999");
    expect(badRest.status).toBe(404);

    const badLogin = await apiJson("/api/auth/login", {
      method: "POST",
      body: { email: "not-an-email", password: "" },
    });
    expect(badLogin.status).toBeGreaterThanOrEqual(400);
    expect(badLogin.status).toBeLessThan(500);
  });
});
