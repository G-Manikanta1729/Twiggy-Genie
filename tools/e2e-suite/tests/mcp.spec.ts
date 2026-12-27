import { expect, test } from "@playwright/test";
import { BACKEND_URL, RUN_PROD_WRITE, apiJson } from "../helpers/env";

const EXPECTED_MCP_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;

async function mcpRpc(
  token: string,
  id: number,
  method: string,
  params: Record<string, unknown> = {},
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const res = await fetch(`${BACKEND_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text.trim().startsWith("event:") || text.includes("\ndata:")) {
    const dataLine = text
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.startsWith("data:"));
    if (dataLine) {
      parsed = JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>;
    }
  } else if (text.trim()) {
    parsed = JSON.parse(text) as Record<string, unknown>;
  }

  return { status: res.status, payload: parsed };
}

function parseToolContent(payload: Record<string, unknown>): {
  isError: boolean;
  data: Record<string, unknown>;
} {
  const result = (payload.result ?? {}) as {
    isError?: boolean;
    content?: Array<{ type: string; text?: string }>;
  };
  const txt = result.content?.[0]?.text ?? "{}";
  return {
    isError: Boolean(result.isError),
    data: JSON.parse(txt) as Record<string, unknown>,
  };
}

test.describe("MCP Streamable HTTP Verification (Isolated Eval Token)", () => {
  test.skip(
    !RUN_PROD_WRITE,
    "Set RUN_PROD_WRITE=true to execute MCP tests using an isolated eval user.",
  );

  test("verifies exactly 8 public tools, schemas, full ordering workflow, and cancellation rules", async ({}, testInfo) => {
    const evalRes = await apiJson<{ token: string }>("/api/eval/token", {
      method: "POST",
      body: {
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 2000,
      },
    });
    expect(evalRes.status).toBe(201);
    const token = evalRes.data.token;

    try {
      // 1. Initialize MCP session
      const init = await mcpRpc(token, 1, "initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "twiggy-e2e-suite", version: "1.0.0" },
      });
      expect(init.status).toBe(200);

      // 2. Verify EXACTLY 8 tools & valid schemas
      const list = await mcpRpc(token, 2, "tools/list");
      expect(list.status).toBe(200);
      const tools = (
        (list.payload.result as {
          tools?: Array<{
            name: string;
            inputSchema?: { type?: string; properties?: Record<string, unknown> };
          }>;
        })?.tools ?? []
      );
      await testInfo.attach("mcp-tools.json", {
        body: JSON.stringify(
          tools.map((t) => ({ name: t.name, inputSchema: t.inputSchema })),
          null,
          2,
        ),
        contentType: "application/json",
      });

      expect(tools.length).toBe(8);
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([...EXPECTED_MCP_TOOLS].sort());
      for (const tool of tools) {
        expect(tool.inputSchema?.type).toBe("object");
      }

      // 3. search_restaurants
      const search = parseToolContent(
        (
          await mcpRpc(token, 3, "tools/call", {
            name: "search_restaurants",
            arguments: { city: "Bengaluru", limit: 3 },
          })
        ).payload,
      );
      expect(search.isError).toBe(false);

      // 4. get_menu (R001 safe dishes)
      const menu = parseToolContent(
        (
          await mcpRpc(token, 4, "tools/call", {
            name: "get_menu",
            arguments: { restaurantId: "R001", onlySafe: true },
          })
        ).payload,
      );
      expect(menu.isError).toBe(false);
      const dishes = menu.data.items as Array<{ id: string; price: number }>;
      expect(dishes.length).toBeGreaterThan(0);

      // 5. add_to_cart & 6. view_cart
      const added = parseToolContent(
        (
          await mcpRpc(token, 5, "tools/call", {
            name: "add_to_cart",
            arguments: { dishId: dishes[0]!.id, quantity: 1 },
          })
        ).payload,
      );
      expect(added.isError).toBe(false);

      const cart = parseToolContent(
        (
          await mcpRpc(token, 6, "tools/call", {
            name: "view_cart",
            arguments: {},
          })
        ).payload,
      );
      expect(cart.isError).toBe(false);

      // 7. place_order MUST reject invalid confirmationId
      const badPlace = parseToolContent(
        (
          await mcpRpc(token, 7, "tools/call", {
            name: "place_order",
            arguments: { confirmationId: "INVALID_CONFIRMATION_ID" },
          })
        ).payload,
      );
      expect(badPlace.isError).toBe(true);

      // 8. preview_order -> valid place_order
      const preview = parseToolContent(
        (
          await mcpRpc(token, 8, "tools/call", {
            name: "preview_order",
            arguments: {},
          })
        ).payload,
      );
      expect(preview.isError).toBe(false);
      const confirmationId = (
        preview.data.preview as { confirmationId: string }
      ).confirmationId;
      expect(confirmationId).toBeTruthy();

      const placed = parseToolContent(
        (
          await mcpRpc(token, 9, "tools/call", {
            name: "place_order",
            arguments: { confirmationId },
          })
        ).payload,
      );
      expect(placed.isError).toBe(false);
      const orderId = (placed.data.order as { id: string }).id;
      expect(orderId).toBeTruthy();

      // 9. track_order
      const tracked = parseToolContent(
        (
          await mcpRpc(token, 10, "tools/call", {
            name: "track_order",
            arguments: { orderId },
          })
        ).payload,
      );
      expect(tracked.isError).toBe(false);
      expect((tracked.data.order as { status: string }).status).toBe("PLACED");

      // 10. cancel_order succeeds in PLACED and rejects repeat cancellation
      const cancelled = parseToolContent(
        (
          await mcpRpc(token, 11, "tools/call", {
            name: "cancel_order",
            arguments: { orderId, reason: "Automated MCP E2E verification" },
          })
        ).payload,
      );
      expect(cancelled.isError).toBe(false);
      expect((cancelled.data.order as { status: string }).status).toBe("CANCELLED");

      const repeatCancel = parseToolContent(
        (
          await mcpRpc(token, 12, "tools/call", {
            name: "cancel_order",
            arguments: { orderId },
          })
        ).payload,
      );
      expect(repeatCancel.isError).toBe(true);
      expect(repeatCancel.data.error).toBe("INVALID_ORDER_STATE");
    } finally {
      // Immediately revoke the isolated eval token session
      await apiJson("/api/auth/logout", { method: "POST", token }).catch(() => {});
    }
  });
});
