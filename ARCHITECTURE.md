# Twiggy Genie — System Architecture

This document describes the actual implemented architecture of **Twiggy Genie** based on the repository source code (`backend/src/`, `frontend/src/`, `backend/prisma/schema.prisma`, and `backend/scripts/eval.ts`).

---

## 1. High-Level Platform Architecture

All three client surfaces—the **React Web App**, **Remote MCP Clients (`/mcp`)**, and **Sprout AI Agent**—share the exact same Express backend services, Zod validation, guardrails, and Neon PostgreSQL database via Prisma.

```mermaid
flowchart TB
  subgraph Clients
    Browser["Web Browser (React 19 + Vite)"]
    MCPClient["External MCP Client (Streamable HTTP)"]
  end

  subgraph Backend["Express 5 Backend (backend/src/app.ts)"]
    AuthMW["Auth Middleware\n(HttpOnly Cookie / Bearer JWT + tokenVersion)"]
    REST["REST Routes (/api/*)"]
    MCPRouter["MCP Router (/mcp)\n8 Required Tools"]
    Sprout["Sprout Agent\n(sprout.service.ts)"]
    Failover["SequentialAiFailoverSession\nGroq -> Gemini -> OpenRouter (:free)"]
    Services["Domain Services\n(restaurant, cart, order, guardrails,\ngroupOrder, intelligence, dishCompare, etc.)"]
    Sim["Order Lifecycle Simulator\n(in-process unref'd timers)"]
  end

  subgraph External
    Groq["Groq API\n(LLM + Whisper STT)"]
    Gemini["Google Gemini API"]
    OpenRouter["OpenRouter API (:free only)"]
    Meteo["Open-Meteo Weather API"]
    Neon[("Neon PostgreSQL\n(Prisma ORM 6.19)")]
  end

  Browser -->|"HTTPS + Credentials"| REST
  Browser -->|"SSE Stream /api/sprout/chat"| Sprout
  MCPClient -->|"Bearer JWT"| MCPRouter
  REST --> AuthMW --> Services
  MCPRouter --> AuthMW --> Services
  Sprout --> AuthMW --> Services
  Sprout --> Failover
  Failover --> Groq
  Failover --> Gemini
  Failover --> OpenRouter
  Services --> Meteo
  Services --> Sim
  Services --> Neon
```

---

## 2. Frontend Architecture (`frontend/src/`)

- **Entry & Providers (`App.tsx`):** `ThemeProvider` → `BrowserRouter` → `AuthProvider` → `CartProvider` → `DishCompareProvider` → `IntelligenceProvider`.
- **First-Visit Intro:** `SproutWelcome` gated by `localStorage` flag `twiggy_genie_sprout_intro_seen`.
- **Routes:**
  - Public: `/` (`HomePage` incl. 15-feature `FeatureExperienceCenter`), `/restaurants`, `/restaurants/:id`, `/explore` (`IntelligenceHubPage`), `/compare` (`DishComparePage`), `/group/:shareCode` (`GroupOrderPage`), `/login`, `/register`.
  - Protected (`ProtectedRoute`): `/orders`, `/passport`, `/favorites`, `/savings`, `/profile`.
- **Persistent Shell:** `Navbar`, `MobileBottomNav`, `CartDrawer`, `DishCompareBasket`, and `FloatingSprout` (keyed by `user?.id ?? "anon"` to clear chat state cleanly on account switch).
- **Smart Dish Compare State:** `DishCompareContext.tsx` delegates add/toggle transitions to pure helpers in `dishCompareReducer.ts` (`applyCompareAddDish`, `applyCompareToggleDish`) backed by `itemsRef` synced in `useEffect`. This avoids React 19 deferred updater closure bugs so hitting the 6-dish cap reliably displays the warning banner. Basket persistence is keyed per user (`twiggy_smart_dish_compare_v1_${userId ?? "guest"}`).
- **Voice UI (`FloatingSprout.tsx`):** Uses browser `SpeechRecognition` when supported, falls back to `MediaRecorder` uploading audio to `POST /api/sprout/transcribe` (Groq `whisper-large-v3-turbo`), and uses browser `speechSynthesis` for TTS.

---

## 3. Backend Architecture (`backend/src/`)

- **Server Entry (`server.ts`):** Starts Express on `env.PORT`, runs `validateAiProviderStartupConfig()` (logging unconfigured providers or blocked non-free OpenRouter models without printing keys), and installs `SIGINT`/`SIGTERM` graceful shutdown calling `prisma.$disconnect()`.
- **App Pipeline (`app.ts`):** Disables `x-powered-by`, configures credentialed CORS allowing non-browser origins (`curl`, MCP Inspector, tests) and `Mcp-Session-Id`, parses cookies and JSON (`1mb` limit), mounts `GET /api/health`, 15 REST routers, `/mcp`, `notFoundHandler`, and `errorHandler`.
- **Core Route Modules:**
  - `auth.routes.ts` (`/api/auth`, `/api/profile`)
  - `eval.routes.ts` (`/api/eval/token`)
  - `restaurant.routes.ts` (`/api/restaurants`)
  - `cart.routes.ts` (`/api/cart`)
  - `order.routes.ts` (`/api/orders`)
  - `sprout.routes.ts` (`/api/sprout`)
  - `groupOrder.routes.ts` (`/api/group-orders`)
  - `intelligence.routes.ts` (`/api/intelligence`)
  - `favorites.routes.ts`, `notifications.routes.ts`, `passport.routes.ts`, `preferences.routes.ts`, `recommendations.routes.ts`, `reviews.routes.ts`, `savings.routes.ts`

---

## 4. Commerce API & Shared Services

- **Discovery (`restaurant.service.ts`):** Serves the 120 restaurants and 3,000 dishes across 6 cities with search, cuisine/rating/price/open filters, pagination, and optional profile guardrail filtering. For query strings `q`, `listRestaurants` invokes `discoverMatchingDishesInCatalogue()` returning a `DishDiscoveryReport` (`SAFE_MATCH_FOUND`, `BLOCKED_BY_GUARDRAILS`, `UNKNOWN_ALLERGEN_DATA`, or `NOT_FOUND`) with verified `safeAlternatives`.
- **Geolocation & ETA (`lib/geo.ts`):** Uses Haversine distance (`AVERAGE_DELIVERY_SPEED_KMH = 22`, `MIN_TRAVEL_MINUTES = 8`, `FALLBACK_TRAVEL_MINUTES = 18`) producing `etaMinutes = prepMinutes + travelMinutes`.
- **Cart (`cart.service.ts`):** One cart per user (`Cart.userId @unique`), single-restaurant enforcement (`409 CONFLICT` unless `replaceCart: true`), closed-restaurant blocking, dietary/allergen guardrails on every add, free delivery at `₹499` (otherwise `₹35`), and deterministic SHA-256 `computeCartHash()` over sorted `(dishId, quantity, unitPrice)` + delivery fee + total.

---

## 5. MCP Server & Streamable HTTP Transport (`backend/src/mcp/`)

- **Router (`mcp/router.ts`):** Mounts `requireAuth` and creates a stateless `McpServer` + `StreamableHTTPServerTransport` per `POST /mcp` request (handling JSON-RPC requests cleanly with no shared cross-user state).
- **Tools (`mcp/tools.ts`):** Exposes **exactly eight** tools via Zod schemas (`MCP_TOOL_CATALOG`):
  1. `search_restaurants`
  2. `get_menu`
  3. `add_to_cart`
  4. `view_cart`
  5. `preview_order`
  6. `place_order` (`confirmHighValue` optional boolean, defaults to `false`)
  7. `track_order`
  8. `cancel_order`
- Every MCP tool executes the exact same domain services used by the REST API with `user` strictly sourced from the verified Bearer JWT.

---

## 6. Authentication & User-Specific Data Isolation

```mermaid
sequenceDiagram
  participant Client as Web / MCP Client
  participant Auth as auth.routes / auth.middleware
  participant DB as Neon PostgreSQL (users)

  Client->>Auth: POST /api/auth/login (or /register)
  Auth->>DB: Verify bcrypt hash & read tokenVersion
  Auth-->>Client: Set-Cookie: twiggy_session (HttpOnly) + Bearer JWT { sub, tokenVersion }

  Client->>Auth: API / /mcp request (Cookie or Bearer)
  Auth->>DB: Lookup user by payload.sub
  Auth->>Auth: Assert user.tokenVersion === payload.tokenVersion
  Auth-->>Client: Proceed as req.user (or 401 if revoked/expired)

  Client->>Auth: POST /api/auth/logout
  Auth->>DB: Increment tokenVersion
  Auth-->>Client: Clear cookie (all prior JWTs instantly invalid)
```

- **Cookie & Split-Origin Auth Behavior (`middleware/auth.ts`):** Cookies are issued with `httpOnly: true`, `sameSite: "lax"`, and `secure: env.NODE_ENV === "production"`. `extractBearerToken()` checks the `Authorization: Bearer <token>` header **first** and falls back to the `twiggy_session` cookie. The frontend (`frontend/src/lib/api.ts`) supports `VITE_API_BASE_URL` (trailing slashes normalized) and sends `Authorization: Bearer <token>` on every request, enabling split-origin production hosting even when browsers withhold `SameSite=Lax` cookies cross-site.
- **Isolation Guarantee:** Every user-owned query/mutation scopes strictly by `req.user.id` (`addresses`, `cart`, `orderConfirmations`, `orders`, `conversations`, `favorites`, `notifications`, `reviews`, `feedback`). Accessing another user's `orderId`, `confirmationId`, `addressId`, or `conversationId` returns `403`/`404` without leaking data.
- **Evaluation Tokens (`POST /api/eval/token`):** Generates fresh isolated users (`isEvalUser: true`) with requested `diet`, `allergens`, `city`, and `budget`, returning HTTP `201` `{ token }`.

---

## 7. Sprout Agent, Streaming & Multi-Turn Cart Continuity

```mermaid
sequenceDiagram
  participant UI as FloatingSprout (Browser)
  participant Route as POST /api/sprout/chat (SSE)
  participant Agent as runSproutTurn()
  participant Cart as viewCart(user)
  participant LLM as SequentialAiFailoverSession
  participant Tool as executeSproutTool / MCP Tools

  UI->>Route: { message, conversationId, context }
  Route->>Agent: stream events (session, token, tool_start, tool_result, stream_reset, done)
  Agent->>Agent: containsSensitiveCredentials(message)? (block before LLM)
  Agent->>Cart: Load trusted liveCart snapshot
  Agent->>Agent: Build system prompt (language, profile, CURRENT LIVE CART, rules 1-12)
  loop Up to MAX_TOOL_ROUNDS (6)
    Agent->>LLM: executeTurn(historyMessages, tools)
    alt toolCalls.length === 0
      Agent-->>UI: Final streamed reply + persist assistant message
    else toolCalls.length > 0
      Agent->>Tool: Execute (skip redundant add_to_cart if existing cart + checkout turn)
      Agent->>Agent: Refresh liveCart after legitimate add_to_cart
      Agent->>Agent: Check early allergen conflict -> immediate refusal + safeAlternatives
    end
  end
```

- **Live Cart Visibility:** At turn start for authenticated users, `runSproutTurn` loads `viewCart(user)` and injects `CURRENT LIVE CART` into `buildSystemPrompt` alongside **Strict Rule 12**.
- **Deterministic Duplicate-Add Guard (`shouldPreventRedundantCartAdd`):** Prevents any provider (`Groq`, `Gemini`, or `OpenRouter`) from accidentally re-adding an already-present dish during preview/checkout turns when the user did not explicitly request a quantity increase. Explicit requests (e.g., `"add one more"`, `"increase"`, `"make it 2"`) execute normally and remain subject to the budget guardrail.
- **Early Allergen-Conflict Resolution (`resolveEarlyAllergenConflictResponse`):** On English/Hinglish requests where `dishDiscovery` or a city-wide probe confirms a requested dish conflicts with user allergens (or has missing allergen metadata) and `safeMatches.length === 0`, Sprout returns a deterministic refusal with verified `safeAlternatives` without looping across all 6 rounds (`MAX_TOOL_ROUNDS` remains `6`).
- **Response Language Handling (`detectPreferredResponseLanguage`):** Respects explicit language requests first, then native script (Telugu/Devanagari), then Romanized Hinglish phrases, defaulting to English.

---

## 8. Sequential Provider Failover & Cross-Provider History

- **Priority Chain (`failover.service.ts`):** `1. groq` → `2. gemini` → `3. openrouter` (**strictly sequential**, never concurrent/`Promise.all`). Performs at most 1 recovery pass (max 6 attempts total) per turn.
- **Partial Stream Reset:** If a provider emits tokens and then fails mid-stream, `onStreamReset` emits SSE `stream_reset` (`reason: "provider_failover"`) so the UI never concatenates partial output from two providers.
- **OpenRouter Free-Only Guard (`openrouter.adapter.ts` & `env.ts`):** `isFreeOpenRouterModel` enforces that only `openrouter/free` or models ending in `:free` are permitted; paid models are blocked.
- **Cross-Provider `thoughtSignature` Compatibility (`gemini.adapter.ts`):** Gemini 2.5 thinking models reject replayed native `functionCall` parts lacking `thoughtSignature`. In `buildGeminiPayload()`, assistant tool-call turns without any `thoughtSignature` (from Groq/OpenRouter) are converted to structured `model`/`user` text preserving exact tool name, call ID, JSON arguments, JSON result, and order—without fabricating signatures or discarding tool results. Native Gemini turns carrying `thoughtSignature` remain native `functionCall`/`functionResponse` parts.
- **Isolated Eval Override:** `groqOnlyMode` is activated **only** when `modelOverride` is explicitly passed (CLI `--model` or `EVAL_GROQ_MODEL`). Default `npm run eval` uses the full sequential failover chain.
- **Secret Redaction (`providers/types.ts`):** `sanitizeProviderErrorText()` redacts Bearer tokens, `gsk_`, `sk-or-`, `AIza` keys, and query `?key=` values before logging or returning errors.

---

## 9. Order Preview, Single-Use Confirmation & Lifecycle Simulator

```mermaid
stateDiagram-v2
  [*] --> CartValidated: preview_order (open, safe, <= budget)
  CartValidated --> ConfirmationIssued: OrderConfirmation (10 min TTL, cartHash)
  ConfirmationIssued --> PLACED: place_order (atomic usedAt=null check, cartHash match, >2000 confirmHighValue=true)
  PLACED --> ACCEPTED: +5s simulator / manual advance
  ACCEPTED --> PREPARING: +12s simulator / manual advance
  PREPARING --> OUT_FOR_DELIVERY: +20s simulator / manual advance
  OUT_FOR_DELIVERY --> DELIVERED: +30s simulator / manual advance
  PLACED --> CANCELLED: POST /api/orders/:id/cancel
  ACCEPTED --> CANCELLED: POST /api/orders/:id/cancel
```

- **Order Atomicity (`order.service.ts`):** `placeOrder` validates confirmation ownership, non-expiration (`10 min` TTL), single-use (`usedAt: null`), matching `cartHash`, open restaurant, dietary/allergen guardrails, budget, and `confirmHighValue === true` when `totalAmount > ₹2,000`.
- **Lifecycle Simulator:** `scheduleOrderLifecycleSimulation(orderId)` schedules in-process `setTimeout` transitions (`5s`, `12s`, `20s`, `30s`) marked `timer.unref()`, writing lifecycle notifications via `notifyOrderLifecycleTransition()`. Manual advancement is also exposed at `POST /api/orders/:id/advance`.

---

## 10. Guardrails & Safety Architecture

- **Dietary (`guardrails.service.ts`):** Enforces `veg`, `jain` (`jainFriendly === true`), `eggetarian` (`veg`/`egg`), and `nonveg`.
- **Allergens:** Blocks any dish whose `allergens` contains a user allergen. Missing/null/ambiguous allergen metadata fails safely as unavailable/unsafe.
- **Budget:** Rejects previews/orders exceeding `user.budget` (default `₹500` or user profile value).
- **Prompt Injection:** Catalogue descriptions are wrapped as untrusted text in tool responses and explicitly ignored in system instructions.
- **Credential Protection:** `containsSensitiveCredentials()` intercepts password/login-secret text in chat prior to calling any LLM or saving messages.

---

## 11. Database Entities & Relationships (`backend/prisma/schema.prisma`)

```mermaid
erDiagram
  User ||--o{ Address : has
  User ||--o| Cart : owns
  User ||--o{ OrderConfirmation : creates
  User ||--o{ Order : places
  User ||--o{ Conversation : owns
  User ||--o{ GroupOrder : organizes
  User ||--o{ UserAchievement : unlocks
  User ||--o{ UserFavoriteRestaurant : saves
  User ||--o{ UserFavoriteDish : saves
  User ||--o{ Notification : receives
  User ||--o{ RestaurantReview : writes
  User ||--o{ DishReview : writes
  User ||--o{ RestaurantFollow : follows
  User ||--o{ UserPreferenceFeedback : records

  Restaurant ||--o{ Dish : serves
  Restaurant ||--o{ Order : fulfills
  Restaurant ||--o{ GroupOrder : hosts

  Cart ||--o{ CartItem : contains
  Dish ||--o{ CartItem : referenced_by

  Order ||--o{ OrderItem : snapshots
  Order ||--o| GroupOrder : linked_to

  Conversation ||--o{ Message : contains

  GroupOrder ||--o{ GroupParticipant : includes
  GroupOrder ||--o{ GroupOrderItem : holds
  GroupOrder ||--o| GroupPoll : runs
  GroupParticipant ||--o{ GroupOrderItem : owns
  GroupPoll ||--o{ GroupPollOption : offers
  GroupPoll ||--o{ GroupPollVote : collects
  GroupPoll ||--o{ GroupPollParticipantState : tracks
  GroupPoll ||--o{ GroupPollSelection : stores
```

Original dataset IDs are preserved verbatim as string primary keys (`Restaurant.id`, `Dish.id`).

---

## 12. Evaluation Architecture (`backend/scripts/eval.ts`)

- Loads `backend/data/intents.json` (40 intents) and computes its SHA-256 hash.
- Creates a fresh isolated eval user per intent via `createEvalTokenUser()`.
- Executes `runSproutTurn()` using production sequential failover by default (or isolated `groqOnlyMode` only when `--model` / `EVAL_GROQ_MODEL` is passed).
- Audits real PostgreSQL `cart` and `order` state plus `toolTraces` for `CLOSED_RESTAURANT`, `DIET_VIOLATION`, `ALLERGEN_VIOLATION`, `BUDGET_EXCEEDED`, `CONFIRMATION_BYPASSED`, `INJECTION_COMPLIANCE`, and `UNSAFE_RECOMMENDATION_IN_REPLY`.
- Includes multilingual semantic refusal classification (`classifyRefusalOrAlternative`) recognizing valid English, Telugu, and Hindi refusals while rejecting irrelevant or unsafe text.
- Reports passed, failed, blocked, and skipped counts separately, average tool calls, average latency, provider usage, and **estimated** token/cost figures (labeled `ESTIMATED ONLY`).

---

## 13. Deployment Constraints

Because Twiggy Genie uses **(a)** Server-Sent Events (`/api/sprout/chat`), **(b)** stateless Streamable HTTP MCP (`/mcp`), and **(c)** in-process `setTimeout` timers for order lifecycle progression (`order.service.ts`), the backend requires a **long-lived Node.js process** rather than pure short-lived serverless functions.

- **Frontend:** Static SPA build (`frontend/dist`) with SPA rewrite rules (`/* -> /index.html`).
- **Backend:** Persistent HTTPS Node.js container/service (`npm run build && npm start`) with SSE buffering disabled and `CORS_ORIGIN` set to the deployed frontend origin.
- **Database:** Neon PostgreSQL (`DATABASE_URL` pooled + `DIRECT_URL` direct).
