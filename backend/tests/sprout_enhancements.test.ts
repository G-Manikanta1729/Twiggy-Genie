import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import {
  buildContextualFollowUps,
  containsSensitiveCredentials,
} from "../src/agent/sprout.service";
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

async function createEvalToken(): Promise<{ token: string; userId: string }> {
  const res = await api("/api/eval/token", {
    method: "POST",
    body: {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    },
  });
  assert.equal(res.status, 201);
  const token = res.data.token as string;
  const me = await api("/api/auth/me", { token });
  const userId = (me.data.user as Record<string, unknown>).id as string;
  createdUserIds.push(userId);
  return { token, userId };
}

async function readSseEvents(
  path: string,
  options: { token?: string; body: unknown },
): Promise<Array<Record<string, unknown>>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(options.body),
  });
  assert.equal(res.status, 200);
  const raw = await res.text();
  const events: Array<Record<string, unknown>> = [];
  for (const block of raw.split("\n\n")) {
    const line = block.split("\n").find((l) => l.startsWith("data: "));
    if (!line) continue;
    events.push(JSON.parse(line.slice(6)) as Record<string, unknown>);
  }
  return events;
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

describe("Sprout Enhancements (New Conversation, Auth Guard, Transcribe, Follow-ups & UI Sync)", () => {
  it("POST /api/sprout/conversations creates genuinely distinct conversations and preserves history", async () => {
    const { token } = await createEvalToken();

    const first = await api("/api/sprout/conversations", {
      method: "POST",
      token,
    });
    assert.equal(first.status, 201);
    const conv1 = first.data.conversation as { id: string };
    assert.ok(conv1.id);

    const second = await api("/api/sprout/conversations", {
      method: "POST",
      token,
    });
    assert.equal(second.status, 201);
    const conv2 = second.data.conversation as { id: string };
    assert.ok(conv2.id);
    assert.notEqual(conv1.id, conv2.id);

    const list = await api("/api/sprout/conversations", { token });
    assert.equal(list.status, 200);
    const ids = (list.data.conversations as Array<{ id: string }>).map(
      (c) => c.id,
    );
    assert.ok(ids.includes(conv1.id));
    assert.ok(ids.includes(conv2.id));

    const detail = await api(`/api/sprout/conversations/${conv1.id}`, {
      token,
    });
    assert.equal(detail.status, 200);
    assert.equal(
      (detail.data.conversation as { messages: unknown[] }).messages.length,
      0,
    );
  });

  it("blocks credentials/passwords in chat before calling LLM or persisting secrets", async () => {
    assert.equal(
      containsSensitiveCredentials("email: test@example.com password: MySecret123!"),
      true,
    );
    assert.equal(
      containsSensitiveCredentials("Order spicy paneer under 300"),
      false,
    );

    const events = await readSseEvents("/api/sprout/chat", {
      body: {
        message: "Log me in with email user@example.com and password: SuperSecretPassword99",
      },
    });

    const done = events.find((e) => e.type === "done") as
      | { message: string; followUps?: string[] }
      | undefined;
    assert.ok(done);
    assert.equal(done.message.includes("SuperSecretPassword99"), false);
    assert.ok(done.message.toLowerCase().includes("sign in"));
  });

  it("validates POST /api/sprout/transcribe payload", async () => {
    const empty = await api("/api/sprout/transcribe", {
      method: "POST",
      body: { audioBase64: "", mimeType: "audio/webm" },
    });
    assert.equal(empty.status, 400);

    const { token } = await createEvalToken();
    const invalid = await api("/api/sprout/transcribe", {
      method: "POST",
      token,
      body: { mimeType: "audio/webm" },
    });
    assert.equal(invalid.status, 400);
  });

  it("generates contextual follow-up suggestions from tool traces", () => {
    const ingFollowUps = buildContextualFollowUps([
      {
        id: "t1",
        tool: "discover_by_ingredients",
        summary: "Matched 3 dishes",
        ok: true,
      },
    ]);
    assert.ok(ingFollowUps.length > 0);
    assert.ok(ingFollowUps.includes("Show only dishes under ₹300"));

    const emptyFollowUps = buildContextualFollowUps([]);
    assert.equal(emptyFollowUps.length, 0);
  });

  it("emits ui_action and follow_ups SSE events when Sprout invokes intelligence tools", async (t) => {
    if (!env.GROQ_API_KEY) {
      t.skip("GROQ_API_KEY not configured");
      return;
    }

    const { token } = await createEvalToken();
    const events = await readSseEvents("/api/sprout/chat", {
      token,
      body: {
        message: "I have paneer and tomato, find matching dishes",
        context: { currentPath: "/explore", activeHubTab: "ingredients" },
      },
    });

    const errEv = events.find((e) => e.type === "error") as
      | { message: string }
      | undefined;
    if (errEv && errEv.message.includes("429")) {
      t.skip("Groq free-tier rate limit reached");
      return;
    }

    const done = events.find((e) => e.type === "done") as
      | { message: string; followUps?: string[] }
      | undefined;
    assert.ok(done);
    assert.ok(done.message.length > 0);

    const uiAction = events.find((e) => e.type === "ui_action") as
      | { action: { type: string } }
      | undefined;
    const followUpsEvent = events.find((e) => e.type === "follow_ups") as
      | { suggestions: string[] }
      | undefined;
    assert.ok(uiAction, "Expected ui_action SSE event");
    assert.equal(uiAction.action.type, "SET_INGREDIENTS_RESULTS");
    assert.ok(followUpsEvent && followUpsEvent.suggestions.length > 0);
  });

  it("answers order-count questions using get_order_history without track_order schema errors", async (t) => {
    if (!env.GROQ_API_KEY) {
      t.skip("GROQ_API_KEY not configured");
      return;
    }

    const { token } = await createEvalToken();
    const events = await readSseEvents("/api/sprout/chat", {
      token,
      body: {
        message: "Up to now how many orders I placed?",
      },
    });

    const errEv = events.find((e) => e.type === "error") as
      | { message: string }
      | undefined;
    if (errEv && errEv.message.includes("429")) {
      t.skip("Groq free-tier rate limit reached");
      return;
    }
    assert.equal(errEv, undefined, `Unexpected SSE error: ${errEv?.message}`);

    const done = events.find((e) => e.type === "done") as
      | { message: string }
      | undefined;
    assert.ok(done && done.message.length > 0);
    assert.equal(done.message.includes("minLength"), false);
  });
});
