# Twiggy Genie — System Architecture

This document describes the actual implemented architecture of **Twiggy Genie** based on the repository source code (`backend/src/`, `frontend/src/`, `backend/prisma/schema.prisma`, and `backend/scripts/eval.ts`).

**Sprout** (*Your Smart Dining Companion*) fulfills the **Genie** AI agent role described in the challenge brief.

---

## 1. High-Level Platform Architecture

All three client surfaces—the **React Web App**, **Remote MCP Clients (`/mcp`)**, and **Sprout AI Agent**—share the exact same Express backend services, Zod validation, guardrails, and Neon PostgreSQL database via Prisma.

```mermaid
flowchart TB
  subgraph Clients
    Browser["Web Browser (React 19 + Vite, Vercel)"]
    MCPClient["External MCP Client (Streamable HTTP)"]
  end

  subgraph Backend["Express 5 Backend (Render — backend/src/app.ts)"]
    AuthMW["Auth Middleware\n(Bearer JWT / HttpOnly Cookie + tokenVersion)"]
    REST["REST Routes (16 /api/* mounts)"]
    MCPRouter["MCP Router (/mcp)\n8 Required Tools"]
    Sprout["Sprout Agent\n(sprout.service.ts)"]
    Failover["SequentialAiFailoverSession\nGroq -> Gemini -> OpenRouter (:free)"]
    Services["Domain Services\n(restaurant, cart, order, guardrails,\ngroupOrder, groupPoll, guidedPoll,\nintelligence, dishCompare, etc.)"]
    Sim["ETA-Aligned Order Lifecycle Simulator\n(in-process unref'd timers)"]
  end

  subgraph External
    Groq["Groq API\n(LLM + Whisper STT)"]
    Gemini["Google Gemini API"]
    OpenRouter["OpenRouter API (:free only)"]
    Meteo["Open-Meteo Weather API"]
    Neon[("Neon PostgreSQL\n(Prisma ORM 6.19.3)")]
  end

  Browser -->|"HTTPS + Bearer / Credentials"| REST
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
- **SPA Routing (`frontend/vercel.json`):** Rewrites nested frontend paths to `/index.html` while excluding `/api/*`, static assets, videos, audio, and images.
- **Structured Streaming Markdown (`SafeMarkdown.tsx`, `utils/sproutMenuText.ts`):** Renders compact Markdown tables, numbered lists (with nested sub-bullets), bullet lists, headings (`#{1,4}`), horizontal rules, and code blocks. Uses `detectIncompleteTrailingTable()` during live SSE streaming to display a clean placeholder instead of partial pipe syntax, and `compactRedundantMenuText()` to avoid duplicating dish attributes when structured `get_menu` cards are already displayed.
- **Smart Dish Compare State:** `DishCompareContext.tsx` delegates add/toggle transitions to pure helpers in `dishCompareReducer.ts` (`applyCompareAddDish`, `applyCompareToggleDish`) backed by `itemsRef` synced in `useEffect`. This avoids React 19 deferred updater closure bugs so hitting the 6-dish cap reliably displays the warning banner. Basket persistence is keyed per user (`twiggy_smart_dish_compare_v1_${userId ?? "guest"}`).
- **Voice UI (`FloatingSprout.tsx`, `utils/sproutVoice.ts`):** Uses browser `SpeechRecognition` with Android-specific mic exclusivity (skips concurrent `getUserMedia`/`MediaRecorder` when `SpeechRecognition` exists on Android Chrome so hardware audio is not locked), `continuous = !isAndroid`, cumulative final-slot deduplication (`extractSpeechTranscriptChunk`), `180ms` restart pacing with interim flushing, and an auto-growing `<textarea>` (`28px`–`120px`, `overflow-y: auto` past cap, `Enter` submit / `Shift+Enter` newline). Desktop keeps `MediaRecorder` + Whisper fallback (`POST /api/sprout/transcribe`, model `whisper-large-v3-turbo`) and browser `speechSynthesis` TTS.

---

## 3. Backend Architecture (`backend/src/`)

- **Server Entry (`server.ts`):** Starts Express on `env.PORT`, runs `validateAiProviderStartupConfig()` (logging unconfigured providers or blocked non-free OpenRouter models without printing keys), and installs `SIGINT`/`SIGTERM` graceful shutdown calling `prisma.$disconnect()`.
- **App Pipeline (`app.ts`):** Disables `x-powered-by`, configures credentialed CORS allowing non-browser origins (`curl`, MCP Inspector, tests) and headers `["Content-Type", "Authorization", "Mcp-Session-Id", "X-Participant-Token"]`, parses cookies and JSON (`1mb` limit), mounts `GET /api/health`, **15 route modules across 16 `/api/*` prefixes**, `/mcp`, `notFoundHandler`, and `errorHandler`.
- **Route Modules (`backend/src/routes/`):**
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

## 4. Commerce API, Dynamic ETA & Group Dining Services

- **Discovery (`restaurant.service.ts`):** Serves the 120 restaurants and 3,000 dishes across 6 cities with search, cuisine/rating/price/open filters, pagination, and optional profile guardrail filtering. For query strings `q`, `listRestaurants` invokes `discoverMatchingDishesInCatalogue()` returning a `DishDiscoveryReport` (`SAFE_MATCH_FOUND`, `BLOCKED_BY_GUARDRAILS`, `UNKNOWN_ALLERGEN_DATA`, or `NOT_FOUND`) with verified `safeAlternatives`.
- **Geolocation & Dynamic ETA (`lib/geo.ts`):** Uses Haversine distance (`AVERAGE_DELIVERY_SPEED_KMH = 22`, `MIN_TRAVEL_MINUTES = 8`, `FALLBACK_TRAVEL_MINUTES = 18`) when both restaurant and selected saved-address coordinates are finite numbers (`etaSource: "haversine_gps"`). Falls back cleanly to `city_fallback_no_gps` (`distanceKm: null`) when coordinates are absent or invalid — never fabricating distances or substituting browser location. ETA aggregates actual maximum dish `prepMinutes` (seeded dishes span `10–30 min`) consistently across Cart, Order Preview (supporting optional `{ addressId }`), Place Order, My Orders, Order Tracking, and Group Order summary/checkout.
- **Cart (`cart.service.ts`):** One cart per user (`Cart.userId @unique`), single-restaurant enforcement (`409 CONFLICT` unless `replaceCart: true`), closed-restaurant blocking, dietary/allergen guardrails on every add, free delivery at `₹499` (otherwise `₹35`), and deterministic SHA-256 `computeCartHash()` over sorted `(dishId, quantity, unitPrice)` + delivery fee + total.
- **Group Orders & Guided Polls (`groupOrder.service.ts`, `groupPoll.service.ts`, `guidedPoll.service.ts`):**
  - `GET /api/group-orders/:shareCode` uses `optionalAuth` and returns sanitized `callerParticipant` attribution (no display-name guessing or PII exposure).
  - Participant resolution prioritizes authenticated `user.id` over stale/foreign `X-Participant-Token` values and runs inside the active Prisma transaction client (`tx`) with `{ maxWait: 10000, timeout: 15000 }` to avoid nested connection timeouts (`P2028`).
  - `startGroupPoll()` is idempotent and self-healing for `OPEN` polls (repairing missing options/metadata without wiping participant data), catches concurrent `P2002` races, and respects `FINALIZED` completion/reopen rules.
  - `GuidedGroupPoll.tsx` guards against stale overlapping responses via `stateVersionRef`, flushes queued `selectionQueueRef` writes before completion/manual sync, and refreshes dishes and parent shared cart on **Sync**.

---

## 5. MCP Server & Streamable HTTP Transport (`backend/src/mcp/`)

- **Router (`mcp/router.ts`):** Mounts `requireAuth` and creates a stateless `McpServer` + `StreamableHTTPServerTransport` per `POST /mcp` request (handling JSON-RPC requests cleanly with no shared cross-user state). `GET /mcp` and `DELETE /mcp` return `405`.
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

## 7. Sprout Agent, Streaming & Adaptive Formatting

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
  Agent->>Agent: classifyResponseFormatIntent() + buildSystemPrompt (rules 1-12)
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

- **Universal Intelligent Formatting (`classifyResponseFormatIntent`):** Selects between `interactive_cards`, `table`, `numbered_steps`, `bullet_list`, `structured_sections`, and `conversational` guidance per query across all three providers while preserving interactive UI cards (`MenuToolResultCard`, `ToolResultCards`) without redundant Markdown dumps.
- **Live Cart Visibility:** At turn start for authenticated users, `runSproutTurn` loads `viewCart(user)` and injects `CURRENT LIVE CART` into `buildSystemPrompt` alongside **Strict Rule 12**.
- **Deterministic Duplicate-Add Guard (`shouldPreventRedundantCartAdd`):** Prevents any provider (`Groq`, `Gemini`, or `OpenRouter`) from accidentally re-adding an already-present dish during preview/checkout turns when the user did not explicitly request a quantity increase.
- **Early Allergen-Conflict Resolution (`resolveEarlyAllergenConflictResponse`):** On English/Hinglish requests where `dishDiscovery` or a city-wide probe confirms a requested dish conflicts with user allergens (or has missing allergen metadata) and `safeMatches.length === 0`, Sprout returns a deterministic refusal with verified `safeAlternatives` without exhausting `MAX_TOOL_ROUNDS` (`6`).
- **Response Language Handling (`detectPreferredResponseLanguage`):** Respects explicit language requests first, then native script (Telugu/Devanagari), then Romanized Hinglish phrases, defaulting to English.
- **G2 Preference Memory from Past Orders (`sproutAdvanced.service.ts`):** `getOrderPreferenceMemory(userId)` aggregates a user's non-cancelled past orders (strictly scoped to `userId`) to compute `mostFrequentRestaurant`, `lastOrderSummary`, `topDishes`, and `usualByRestaurant`. `smartReorderAssistant` supports optional `restaurantQuery` matching (`"order my usual from ..."`), detects tied distinct past orders (`ambiguous: true` + `candidates`) so Sprout asks for clarification, and always revalidates availability, open status, current prices, diet, allergens, and budget via `validateReorder()` without mutating the cart or placing an order automatically.
- **Weather-Aware Smart Picks (`recommendations.service.ts` & `ContextualRecommendations.tsx`):** Combines IST (`UTC+5:30`) meal-period scoring with live Open-Meteo weather (free API, 5-minute cache, graceful fallback). Prefers the authenticated user's default saved address coordinates (`locationSource: "address_coordinates"`) when available for the target city, otherwise falls back to city coordinates (`"city_fallback"`). Computes a truthful `weatherInsight` string only when live weather is available and never allows weather boosts to override diet, allergen, or budget guardrails.

---

## 8. Sequential Provider Failover & Cross-Provider History

- **Priority Chain (`failover.service.ts`):** `1. groq` → `2. gemini` → `3. openrouter` (**strictly sequential**, never concurrent/`Promise.all`). Performs at most 1 recovery pass (max 6 attempts total) per turn.
- **Partial Stream Reset:** If a provider emits tokens and then fails mid-stream, `onStreamReset` emits SSE `stream_reset` (`reason: "provider_failover"`) so the UI never concatenates partial output from two providers.
- **OpenRouter Free-Only Guard (`openrouter.adapter.ts` & `env.ts`):** `isFreeOpenRouterModel` enforces that only `openrouter/free` or models ending in `:free` are permitted; paid models are blocked.
- **Cross-Provider `thoughtSignature` Compatibility (`gemini.adapter.ts`):** Gemini 2.5 thinking models reject replayed native `functionCall` parts lacking `thoughtSignature`. In `buildGeminiPayload()`, assistant tool-call turns without any `thoughtSignature` (from Groq/OpenRouter) are converted to structured `model`/`user` text preserving exact tool name, call ID, JSON arguments, JSON result, and order—without fabricating signatures or discarding tool results.
- **Isolated Eval Override:** `groqOnlyMode` is activated **only** when `modelOverride` is explicitly passed (CLI `--model` or `EVAL_GROQ_MODEL`). Default `npm run eval` uses the full sequential failover chain.
- **Secret Redaction (`providers/types.ts`):** `sanitizeProviderErrorText()` redacts Bearer tokens, `gsk_`, `sk-or-`, `AIza` keys, and query `?key=` values before logging or returning errors.

---

## 9. Order Preview, ETA-Aligned Lifecycle & Test-Only Fast Forward

```mermaid
stateDiagram-v2
  [*] --> CartValidated: preview_order (open, safe, <= budget, optional addressId)
  CartValidated --> ConfirmationIssued: OrderConfirmation (10 min TTL, cartHash)
  ConfirmationIssued --> PLACED: place_order (atomic usedAt=null, cartHash match, >2000 confirmHighValue=true)
  PLACED --> ACCEPTED: +1m ack timer / Fast Forward (test flag)
  ACCEPTED --> PREPARING: +2m kitchen start / Fast Forward (test flag)
  PREPARING --> OUT_FOR_DELIVERY: +prepMinutes / Fast Forward (test flag)
  OUT_FOR_DELIVERY --> DELIVERED: +prepMinutes + travelMinutes (etaMinutes) / Fast Forward
  PLACED --> CANCELLED: POST /api/orders/:id/cancel (or MCP cancel_order)
  ACCEPTED --> CANCELLED: POST /api/orders/:id/cancel (or MCP cancel_order)
```

- **Order Atomicity (`order.service.ts`):** `placeOrder` validates confirmation ownership, non-expiration (`10 min` TTL), single-use (`usedAt: null`), matching `cartHash`, open restaurant, dietary/allergen guardrails, budget, and `confirmHighValue === true` when `totalAmount > ₹2,000`. ETA is computed from the selected delivery address (`addressId` or default).
- **ETA-Aligned Lifecycle Simulator (`computeOrderLifecycleDelays`):** Replaces fixed short demo timers with cumulative delays derived from each order's actual `prepMinutes` and `travelMinutes` (marked `timer.unref()`, applied identically to individual and group orders).
- **Cancellation & Advance Race Protection:** Both `cancelUserOrder` and `advanceUserOrderStatus` perform atomic conditional `tx.order.updateMany` transitions (`status IN ["PLACED", "ACCEPTED"]` for cancel; `status = order.status` for advance) and clear pending in-process timers via `clearOrderLifecycleTimers(orderId)` upon `CANCELLED` or `DELIVERED`.
- **Controlled Test-Only Fast Forward (`isOrderFastForwardEnabled`):**
  - `POST /api/orders/:id/advance` is disabled by default in production and development (`403 FAST_FORWARD_DISABLED`), enabled only when `ENABLE_ORDER_FAST_FORWARD=true` is explicitly set (or under the Node test runner unless explicitly `"false"`).
  - Returns `fastForwardEnabled` from `GET /api/orders` so `OrdersPage.tsx` renders the compact `Fast Forward TEST` button only when authorized by the backend.
  - Strictly preserves authentication, ownership (`404` for non-owners), single-stage progression, terminal-state blocking (`409`), and the 8-tool MCP catalog.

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

## 12. Evaluation & E2E Verification Architecture

- **M6 Agent Evaluation (`backend/scripts/eval.ts`):** Loads `backend/data/intents.json` (40 intents), creates isolated eval users per intent, runs `runSproutTurn()` with sequential failover by default (or isolated `groqOnlyMode` only with `--model` / `EVAL_GROQ_MODEL`), audits live PostgreSQL cart/order/trace state for constraint violations, classifies multilingual refusals, and outputs timestamped JSON reports with **estimated** token/cost figures (`ESTIMATED ONLY`).
- **Production E2E Suite (`tools/e2e-suite/`):** Isolated Playwright + TypeScript harness covering desktop/mobile read-only checks, API auth/error validation, isolated write E2E lifecycle, and live Streamable HTTP `/mcp` verification (exact 8 tools). Raw `trace.zip` is disabled on authenticated projects so ephemeral JWTs/cookies/`localStorage` are never persisted; `scripts/scan-artifacts.mjs` verifies zero secret leaks across generated outputs.
- **Live 40-Intent Browser Evaluation & Reports (`docs/evaluation/`):** Complete end-to-end execution logs (`intent-results.json`), screenshots of all 40 original intents (`screenshots/intents/`), Markdown report (`EVALUATION_REPORT.md`), and PDF report (`EVALUATION_REPORT.pdf`).
- **Backend Test Coverage:** 21 test suites under `backend/tests/` (including `preference_memory.test.ts`, `weather_recommendations.test.ts`, and `sprout_voice_textarea.test.ts`).

---

## 13. Deployment Topology & Constraints

Because Twiggy Genie uses **(a)** Server-Sent Events (`/api/sprout/chat`), **(b)** stateless Streamable HTTP MCP (`/mcp`), and **(c)** in-process `setTimeout` timers for order lifecycle progression (`order.service.ts`), the backend runs as a **long-lived Node.js process**:

- **Frontend (Vercel):** `https://twiggy-genie-pied-nine.vercel.app/` — static Vite build (`frontend/dist`) with `frontend/vercel.json` SPA rewrites and `VITE_API_BASE_URL` pointing to Render.
- **Backend + `/mcp` (Render Web Service):** `https://twiggy-genie-backend-bill.onrender.com` — persistent HTTPS Node.js process (`npm run build && npm start`) with `CORS_ORIGIN` configured for the Vercel origin.
- **Database:** Neon PostgreSQL (`DATABASE_URL` pooled + `DIRECT_URL` direct).
- **Restart Recovery Limitation:** Lifecycle timers are held in memory; while `placedAt` and `etaMinutes` are persisted on `Order` rows, automatic overdue catch-up on Render free-tier cold starts is intentionally omitted to avoid unexpected transitions or notification bursts on stale/fresh orders. In demo/evaluation mode, `ENABLE_ORDER_FAST_FORWARD=true` provides safe deterministic stage verification.
- **Repo Note:** No `Dockerfile`, `render.yaml`, or `.github/` CI/CD workflows are currently committed.
