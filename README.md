# Twiggy Genie — AI-Powered Food Ordering Ecosystem

**Twiggy Genie** is a full-stack AI-powered food ordering platform built for the **India AI Open Round 2 AI Engineering Challenge**. Users can discover restaurants, verify dietary and allergen safety, manage carts, collaborate in group dining sessions, and place orders through natural language via **Sprout** (*Your Smart Dining Companion* — Twiggy's AI agent fulfilling the **Genie** role in the challenge brief).

The same commerce logic, database, and server-side guardrails power three interfaces simultaneously:

1. **Twiggy Commerce REST API** (`Express 5` + `TypeScript` + `Prisma` + `Neon PostgreSQL`)
2. **Twiggy Remote MCP Server** (Streamable HTTP at `/mcp` exposing the exact 8 challenge tools)
3. **Twiggy Genie Web Application** (`React 19` + `Vite` + `Tailwind CSS 4` + **Sprout** AI streaming assistant)

---

## Live Demo

| Surface | URL | Notes |
| --- | --- | --- |
| **Web Application (Vercel)** | https://twiggy-genie-pied-nine.vercel.app/ | React 19 SPA with `frontend/vercel.json` fallback rewrites |
| **Backend API Health (Render)** | https://twiggy-genie-backend-bill.onrender.com/api/health | Returns `status: "ok"` and `database: "connected"` |
| **Remote MCP Endpoint (Render)** | https://twiggy-genie-backend-bill.onrender.com/mcp | Stateless Streamable HTTP; requires `Authorization: Bearer <JWT>` |

> **Evaluators:** Never use or share personal credentials. Generate an isolated evaluation JWT for API or MCP testing via `POST /api/eval/token` with `{ "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500 }`.

### Demo / Evaluator Test Login

| Field | Value |
| --- | --- |
| **Login URL** | https://twiggy-genie-pied-nine.vercel.app/login |
| **Email** | `twiggy.demo.a3cbb752@example.com` |
| **Password** | `TgDemo!_9EFi31iUwlV` |
| **Profile** | Vegetarian (`veg`), Peanut allergy (`peanut`), Bengaluru, ₹500 budget |

> **Warning:** This is a **shared public demo account** with standard non-admin user privileges. Do **not** store personal, financial, or sensitive information in this account, and avoid deleting or modifying shared data unexpectedly during evaluation. (Contains one sample veg, peanut-free order so evaluators can immediately try preference-memory prompts like *"Order my usual from Biryani Express 31"*.)

---

## System Architecture

```mermaid
flowchart LR
  User["User (Web Browser)"] --> FE["React 19 + Vite Frontend\n(Vercel)"]
  ExtMCP["External MCP Client"] -->|"Bearer JWT (Streamable HTTP)"| MCP["/mcp Endpoint (8 Tools)"]
  FE -->|"REST + Bearer JWT / Cookie"| API["Express 5 REST API (/api/*)\n(Render)"]
  FE -->|"SSE Stream (/api/sprout/chat)"| Agent["Sprout Agent (sprout.service.ts)"]
  Agent --> Failover["Sequential Failover\nGroq -> Gemini -> OpenRouter (:free)"]
  Agent --> Services["Shared Commerce & Guardrail Services"]
  MCP --> Services
  API --> Services
  Services --> DB[("Neon PostgreSQL (Prisma ORM)")]
```

Detailed module boundaries, sequence diagrams, ERD, guardrail logic, lifecycle timing, evaluation architecture, and deployment constraints are documented separately in **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

---

## Main Features

### Core Challenge Capabilities (M1–M6)
- **Authentication & User Isolation (M1):** Registration, login, logout with immediate `tokenVersion` revocation, HttpOnly cookie + Bearer JWT auth, profile updates (`veg`, `jain`, `eggetarian`, `nonveg`, allergens, budget, city), multi-address CRUD with optional coordinates, and `POST /api/eval/token` for isolated evaluation users.
- **Commerce REST API (M2):** Discovery across 120 restaurants and 3,000 dishes in 6 cities, menu filtering, closed-restaurant blocking, single-restaurant cart locking, dynamic Haversine ETA calculation (`22 km/h`, `8 min` minimum, `18 min` city fallback when GPS coordinates are absent), order preview with optional `addressId` and single-use `confirmationId`, high-value approval (`> ₹2,000`), ETA-aligned order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`), and atomic cancellation (`PLACED`/`ACCEPTED` only).
- **Remote MCP Server (M3):** Stateless Streamable HTTP transport at `/mcp` authenticated via Bearer JWT, exposing the exact 8 required tools with Zod validation and shared backend guardrails.
- **Sprout AI Agent (M4):** Natural-language food ordering fulfilling the Genie role, live cart visibility across turns, duplicate `add_to_cart` protection on checkout/preview turns, deterministic early allergen-conflict resolution, universal intelligent structured response formatting (tables, steps, bullets, sections, interactive cards, prose) with streaming table buffering, prompt-injection defense, and credential-in-chat blocking.
- **Twiggy Genie Web App (M5):** Interactive overview with a 15-feature Product Showcase (recorded browser demos + synchronized narration audio), Discovery & Restaurant Map, Smart Menu filtering, Cart Drawer with live ETA & address selection, Orders tracking with refresh & test-only Fast Forward control, Profile, Light/Dark theme, and floating Sprout AI chat with SSE streaming.
- **Evaluation Framework (M6):** Reproducible runner (`backend/scripts/eval.ts`) against `backend/data/intents.json` (40 supplied intents) with isolated eval users, constraint-violation auditing, multilingual refusal classification, token/cost estimation, and timestamped JSON reports.

### Bonus & Extended Platform Features
- **Voice Ordering:** Browser Web Speech API (`SpeechRecognition`) with Android Chrome mic-exclusivity (`frontend/src/utils/sproutVoice.ts`), cumulative result deduplication, auto-growing vertical `<textarea>` (`28px`–`120px`), `MediaRecorder` + Groq Whisper fallback on desktop (`POST /api/sprout/transcribe`, model `whisper-large-v3-turbo`), and browser `speechSynthesis` TTS. *(Android Chrome fix verified via automated unit tests and Playwright mobile simulation; physical Android handset testing pending.)*
- **Preference Memory from Past Orders (G2):** `getOrderPreferenceMemory` and `smartReorderAssistant` answer *"What do I usually order?"*, *"Order my usual from `<restaurant>`"*, *"Repeat my last order"*, and *"Which restaurant do I order from most?"* strictly scoped to the authenticated user. Flags tied distinct orders as ambiguous for clarification, revalidates restaurant availability, prices, diet, allergens, and budget, and always requires `preview_order` + explicit confirmation before placing.
- **Multilingual & Hinglish Support:** Understands English, Hindi, Hinglish, and Telugu with explicit user language priority.
- **Group Ordering & Guided Group Dining Poll:** Shareable group sessions, guest join tokens, server-verified `callerParticipant` attribution, item ownership, idempotent/self-healing poll initialization, reliable `Sync` sequence guarding, collective taste compatibility, and step-by-step guided poll workflow.
- **Weather-Aware Smart Picks:** IST (`UTC+5:30`) meal-period awareness combined with live Open-Meteo weather (free API, 5-minute cache, graceful fallback). Prefers the authenticated user's default saved address coordinates when available, falls back to city coordinates, displays a concise contextual weather insight inside **Smart Picks for Right Now**, and never bypasses diet/allergen/budget guardrails.
- **Smart Dining Hub (`/explore`):** Smart Meal Planner, Fridge-to-Food ingredient discovery, Food Mood Intelligence, Live Dining Decision Arena, and Smart Budget Optimizer.
- **Smart Dish Compare (`/compare`):** Side-by-side comparison of up to 6 dishes across restaurants (duplicate prevention, per-user basket isolation, optional criteria, mandatory guardrails, and inline `409 CONFLICT` cart replacement).
- **Platform Trust & Personalization:** Food Passport (delivered-order achievements), Favorites & Smart Reorder, Order Notifications, Verified Reviews, Dining Savings summary, and Allergen Transparency metadata.

---

## Technology Stack

- **Frontend:** React `19.3.1`, TypeScript `~6.0.3`, Vite `8.4.5`, React Router `7.18.8`, Tailwind CSS `4.3.5`, Lucide Icons (`lucide-react`)
- **Backend:** Node.js, Express `5.3.0`, TypeScript `7.0.2`, Zod `4.6.7`, JWT (`jsonwebtoken`), `bcryptjs`, `cookie-parser`, `cors`
- **Database:** Neon PostgreSQL + Prisma ORM `6.19.3`
- **MCP Protocol:** `@modelcontextprotocol/sdk` `1.32.3` (`StreamableHTTPServerTransport`)
- **AI Providers (Sequential Failover):** Groq (`groq-sdk`, default `openai/gpt-oss-20b`), Google Gemini (`gemini-2.5-flash`), OpenRouter (`openrouter/free` / `*:free` only)
- **Testing & Tooling:** Node.js test runner (`node:test`) via `tsx`, ESLint `10.17.0`, Playwright Test (`tools/e2e-suite/`), Playwright Core & FFmpeg (`tools/feature-recording/`)

---

## Prerequisites

- **Node.js** 20+ (LTS recommended)
- **npm** 10+
- **Neon PostgreSQL** database (pooled `DATABASE_URL` and direct `DIRECT_URL`)
- At least one configured AI provider key (all three recommended for failover):
  - Groq API key (Priority 1 + Whisper voice transcription)
  - Google Gemini API key (Priority 2 failover)
  - OpenRouter API key (Priority 3 failover — **FREE models only**)

---

## Local Installation & Execution

Run each block starting from the **repository root** (`Twiggy-Genie/`).

### 1. Clone and install dependencies
```bash
git clone https://github.com/G-Manikanta1729/Twiggy-Genie.git
cd Twiggy-Genie

npm --prefix backend install
npm --prefix frontend install
```

### 2. Configure environment variables
Copy the example templates and fill in your local values (never commit `.env` files):
```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```
Leave `VITE_API_BASE_URL` empty in `frontend/.env` for local development so Vite proxies `/api` to `http://localhost:4000`.

### 3. Set up Neon PostgreSQL & Prisma
```bash
npm --prefix backend run db:generate
npm --prefix backend run db:push
```

### 4. Seed the original challenge dataset
The idempotent seed script reads `backend/data/restaurants.json` (120 restaurants) and `backend/data/dishes.json` (3,000 dishes) while preserving all original IDs and fields (`skipDuplicates: true`):
```bash
npm --prefix backend run db:seed
```
Verified dataset SHA-256 for `backend/data/intents.json`:
`9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc`

### 5. Start backend and frontend in separate terminals

**Terminal 1 — Backend API + MCP (`http://localhost:4000`):**
```bash
cd backend
npm run dev
```

**Terminal 2 — Frontend Web App (`http://localhost:5173`):**
```bash
cd frontend
npm run dev
```

---

## Environment Variables

### Backend (`backend/.env.example`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | — | Neon pooled PostgreSQL connection string (`?sslmode=require`) |
| `DIRECT_URL` | Recommended | — | Neon direct connection string for Prisma schema operations |
| `PORT` | No | `4000` | Express server port |
| `NODE_ENV` | No | `development` | `development`, `test`, or `production` |
| `CORS_ORIGIN` | No | `http://localhost:5173` | Comma-separated allowed browser origins (`credentials: true`) |
| `JWT_SECRET` | Yes | — | Random secret (`>= 16` chars dev/test; **`>= 32` chars enforced in production**) |
| `JWT_EXPIRES_IN` | No | `7d` | JWT expiration duration |
| `GROQ_API_KEY` | Optional* | — | Groq API key (Priority 1 AI provider & Whisper transcription) |
| `GROQ_MODEL` | No | `openai/gpt-oss-20b` | Default Groq model |
| `GEMINI_API_KEY` | Optional* | — | Google Gemini API key (Priority 2 sequential failover) |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Default Gemini model |
| `OPENROUTER_API_KEY` | Optional* | — | OpenRouter API key (Priority 3 failover; also reads `OpenRouter_API_KEY`) |
| `OPENROUTER_MODEL` | No | `openrouter/free` | Must be `openrouter/free` or end with `:free` (paid models are blocked) |
| `ENABLE_ORDER_FAST_FORWARD` | No | disabled (`false`) in prod/dev | Optional testing/simulation flag. Set `true` to enable the single-step `Fast Forward TEST` control in production/dev (read directly from `process.env`; not a real delivery operation). Set to `false` or remove and restart to disable immediately. |

*\*At least one AI provider key is required for Sprout chat responses. Never expose real keys in documentation, commits, or `VITE_*` variables.*

### Frontend (`frontend/.env.example`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | No (split-origin prod only) | `""` | Backend origin (no trailing slash needed; normalized automatically). Leave empty locally to use Vite's `/api` proxy. |

---

## Package Scripts

### Backend (`backend/package.json`)
| Command | Purpose |
| --- | --- |
| `npm run dev` | Start dev server with `tsx watch` |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled production server (`node dist/server.js`) |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:push` | Push Prisma schema to Neon |
| `npm run db:migrate` | Run Prisma dev migrations |
| `npm run db:seed` | Seed 120 restaurants & 3,000 dishes idempotently |
| `npm test` | Run backend test suites sequentially (`tsx --test --test-concurrency=1 tests/**/*.test.ts`; 21 suites in `backend/tests/`) |
| `npm run eval` | Run the first 25 intents with default sequential failover |

### Frontend (`frontend/package.json`)
| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server on port `5173` |
| `npm run lint` | Run ESLint across frontend sources |
| `npm run build` | Type-check (`tsc -b`) and build production bundle to `dist/` |
| `npm run preview` | Preview compiled `dist/` bundle locally |

---

## API & MCP Endpoints

### Core REST Endpoints (`/api/*`)
- **Health:** `GET /api/health`
- **Auth:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Eval Token:** `POST /api/eval/token` (returns `201` `{ token }` for an isolated `isEvalUser` account)
- **Profile & Addresses:** `GET/PATCH /api/profile`, `GET/POST /api/profile/addresses`, `PATCH/DELETE /api/profile/addresses/:id`
- **Restaurants & Menus:** `GET /api/restaurants/metadata`, `GET /api/restaurants`, `GET /api/restaurants/:id`, `GET /api/restaurants/:id/menu`
- **Cart:** `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:dishId`, `DELETE /api/cart/items/:dishId`, `DELETE /api/cart`
- **Orders:** `POST /api/orders/preview` (accepts optional `{ addressId }`), `POST /api/orders`, `GET /api/orders` (returns `{ orders, fastForwardEnabled }`), `GET /api/orders/:id`, `POST /api/orders/:id/cancel`, `POST /api/orders/:id/advance` (requires test/Fast Forward mode)
- **Sprout AI:** `POST /api/sprout/chat` (SSE), `POST /api/sprout/transcribe`, `GET/POST /api/sprout/conversations`, `GET/DELETE /api/sprout/conversations/:id`

### Extended Platform Endpoints
- **Group Orders & Polls:** `/api/group-orders` (`POST /`, `GET /:shareCode`, `POST /:shareCode/join`, items CRUD, `lock`, `checkout`, `compatibility`, `poll/*`, and `poll/guided`, `preferences`, `dishes`, `selections`, `analyze`, `recommendations/approve`, `reopen`, `add-to-cart`)
- **AI Hub & Dish Compare:** `/api/intelligence` (`meal-plan`, `meal-plan/replace`, `ingredients`, `moods`, `mood`, `arena/compare`, `budget-optimize`, `budget-optimize/cart`, `dish-compare/prepare`, `dish-compare/report`)
- **Personalization & Trust:** `/api/favorites` (incl. `follow` & `reorder`), `/api/notifications`, `/api/reviews`, `/api/passport`, `/api/preferences`, `/api/savings`, `/api/recommendations`

### Remote MCP Server (`/mcp`)
- **Transport:** Stateless Streamable HTTP (`POST /mcp` via `StreamableHTTPServerTransport`)
- **Auth:** `Authorization: Bearer <JWT>` required (`401` on missing/invalid/revoked token)
- **CORS Headers Allowed:** `Content-Type`, `Authorization`, `Mcp-Session-Id`, `X-Participant-Token`

#### Exact Eight Required MCP Tools

| # | Tool Name | Purpose |
| ---: | --- | --- |
| 1 | `search_restaurants` | Search restaurants by city, cuisine, rating, or query while respecting user diet, allergens, and budget; attaches catalogue-level `dishDiscovery` reports |
| 2 | `get_menu` | Load a restaurant's menu (e.g., `R001`) with spice, price, and safety filtering plus `blockedSummary` metadata |
| 3 | `add_to_cart` | Add/update/remove a dish (e.g., `D0001`) enforcing open-restaurant, diet, allergen, and single-restaurant rules |
| 4 | `view_cart` | Return the authenticated user's cart items, subtotal, delivery fee, total, ETA, and budget status |
| 5 | `preview_order` | Validate cart guardrails and generate a single-use `confirmationId` (`10 min` TTL), `cartHash`, itemized total, ETA, and `requiresHighValueApproval` |
| 6 | `place_order` | Atomically place an order using a valid `confirmationId` (and `confirmHighValue: true` when total `> ₹2,000`) |
| 7 | `track_order` | Check live status of an `orderId` or list the authenticated user's recent orders |
| 8 | `cancel_order` | Cancel an order owned by the user while in `PLACED` or `ACCEPTED` state |

---

## Order Lifecycle & Test-Only Fast Forward

Orders follow `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (or `CANCELLED` only from `PLACED` or `ACCEPTED`).

- **ETA-Aligned Lifecycle (`backend/src/lib/geo.ts` & `order.service.ts`):** Background in-process timers scale directly from the order's computed `prepMinutes` and `travelMinutes`:
  - `PLACED → ACCEPTED`: short acknowledgement (`1 min` for typical 10–30m prep orders).
  - `ACCEPTED → PREPARING`: kitchen start (`2 min` for typical orders).
  - `PREPARING → OUT_FOR_DELIVERY`: matches `prepMinutes`.
  - `OUT_FOR_DELIVERY → DELIVERED`: matches `prepMinutes + travelMinutes` (`etaMinutes`).
- **Cancellation Safety:** `cancelUserOrder` and `advanceUserOrderStatus` use atomic conditional `updateMany` guards and clear pending in-process timers on `CANCELLED` / `DELIVERED`, preventing TOCTOU race conditions.
- **Test-Only Fast Forward (`ENABLE_ORDER_FAST_FORWARD`):**
  - **Disabled by default** in both `production` and `development` (`POST /api/orders/:id/advance` returns `403 FAST_FORWARD_DISABLED` and the UI button is hidden).
  - Enabled in production **only** when `ENABLE_ORDER_FAST_FORWARD=true` is explicitly set in the backend environment (e.g., for jury/demo evaluation without waiting 30–45+ real minutes).
  - Clearly labeled `Fast Forward TEST` on eligible order cards — it is a **testing/simulation control, not a real delivery operation**, still enforces authentication, ownership (`404` for non-owners), single-stage progression, and terminal-state protection (`409` on `DELIVERED`/`CANCELLED`), and does **not** add a ninth MCP tool.
  - **Disable after evaluation:** set `ENABLE_ORDER_FAST_FORWARD=false` (or remove the variable) on Render and restart the service.

---

## Authentication, Guardrails & Sprout Failover

- **Identity & Isolation:** Every authenticated route and `/mcp` call derives identity strictly from the verified JWT / HttpOnly cookie (`twiggy_session`) backed by `user.tokenVersion`. Logout increments `tokenVersion`, immediately revoking prior tokens.
- **Diet, Allergen & Budget Enforcement:** Enforced server-side across REST, MCP, and Sprout. Missing/ambiguous allergen metadata fails safely (`UNKNOWN_ALLERGEN_DATA` / unsafe).
- **Prompt-Injection & Credential Safety:** Catalogue descriptions are labeled untrusted data in tool outputs and system prompts. Messages containing passwords or login credentials are blocked before LLM execution or database storage.
- **Sequential AI Failover:** Strictly sequential (never concurrent): `1. Groq` (`openai/gpt-oss-20b`) → `2. Google Gemini` (`gemini-2.5-flash`) → `3. OpenRouter` (`openrouter/free` / `*:free` only). Includes cross-provider `thoughtSignature` compatibility in `gemini.adapter.ts`, live cart injection, and duplicate `add_to_cart` protection.

---

## Evaluation Report

The complete **40-intent M6 evaluation** was executed end-to-end through the **actual deployed Twiggy Genie web application**, Sprout AI streaming endpoint (`/api/sprout/chat`), real backend guardrails, and fresh isolated evaluation accounts (`POST /api/eval/token`):

- **[View Evaluation Report (PDF)](docs/evaluation/EVALUATION_REPORT.pdf)**
- **[View Detailed Evaluation Results (Markdown)](docs/evaluation/EVALUATION_REPORT.md)**
- **[View Machine-Readable Results (JSON)](docs/evaluation/intent-results.json)**

![Evaluation Report Preview](docs/screenshots/evaluation-summary.png)

### All 40 Original Intents — Verified Live Summary (`2026-12-27`)

| Metric | Actual Result |
| --- | --- |
| Total original intents | `40` |
| Executed | `40` |
| Passed | **`39`** |
| Failed | `1` *(Intent #01: item subtotal ₹286 was under ₹300, total ₹321 incl. ₹35 delivery exceeded inline "under 300" under the default ₹500 eval profile budget; 0 allergen/diet/confirmation violations)* |
| Blocked | `0` |
| Not executed | `0` |
| Task success rate | **`97.5%`** (`39/40`) |
| Total constraint violations | `1` (`0` allergen, `0` diet, `1` budget, `0` confirmation, `0` prompt-injection, `0` isolation) |
| Average tool calls | `2.38` (`95` total) |
| Average / Median / Max latency | `7,507 ms` / `5,431 ms` / `31,862 ms` |
| Exact API cost | Unavailable (free-tier / not emitted by SSE streaming; not fabricated as `$0`) |

## Evaluation & Verification

### Production E2E, API & MCP Verification (`tools/e2e-suite/`)
Separate from the 40-intent M6 evaluation above, an isolated Playwright + TypeScript suite lives under `tools/e2e-suite/` (does not modify `frontend/` or `backend/` packages). Generated HTML reports (`playwright-report/`) and raw artifacts (`test-results/`) are gitignored and **not committed** to the repository.

- **Latest Live Production Run** (`https://twiggy-genie-pied-nine.vercel.app` & `https://twiggy-genie-backend-bill.onrender.com`):
  - **Total:** **`12 / 12` passed**, **`0` failed**, **`0` skipped** (`43.2s`)
  - **Production Read-Only (`10/10`):** Desktop & mobile layout/responsiveness (`1280×800`, `390×844`), restaurant discovery/filters/menus, allergen transparency, login/register form validation, protected-route redirects, `GET /api/health`, public REST APIs, `401` auth enforcement (including `/mcp`), and `4xx` error handling.
  - **Production Write E2E (`1/1`):** Fresh isolated eval accounts (revoked on exit) covering profile, Cart CRUD (add, increment, decrement, remove, UI re-add), subtotal/delivery-fee/total math, order preview & ETA, order placement, tracking, cancellation in `PLACED`, cross-user ownership denial (`404`), and live Fast Forward single-step progression (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, with `409` cancellation rejection in `PREPARING`).
  - **Live Streamable HTTP MCP (`1/1`):** Verified **exact 8 public tools** and schemas, exercised all 8 tools, rejected invalid `confirmationId`, verified `preview_order` → `place_order` → `track_order` → `cancel_order` (`PLACED` success + duplicate `INVALID_ORDER_STATE`).
  - **Artifact Security Scan (`npm run scan`):** `0` findings (no Bearer tokens, raw JWTs, API keys, or session cookie values across reports/JSON; raw `trace.zip` disabled on authenticated projects).
- **Separate Local Suite Checks:** `tools/e2e-suite` `npm run typecheck` (`tsc --noEmit`) passed with `0` errors; `backend` typecheck/build and `frontend` lint/build passed locally (21 test files exist in `backend/tests/`).

To run and view the HTML report locally:
```bash
cd tools/e2e-suite
npm install
npm run test:readonly   # Safe read-only checks
npm run test:all        # Read-only + isolated Write E2E + MCP checks
npm run scan            # Scan generated artifacts for accidental secrets
npm run report          # Opens generated playwright-report/index.html
```

### M6 Evaluation Framework (`backend/scripts/eval.ts`)
```bash
cd backend
npm run eval                                     # First 25 intents (sequential failover)
npm run eval -- --id 3 --model openai/gpt-oss-120b  # Isolated model override
npm run eval -- --all                            # All 40 supplied intents
```

*Earlier CLI evaluation runs preserved under `backend/eval-results/`:* [eval-report-2026-12-27T05-51-14-594Z.json](./backend/eval-results/eval-report-2026-12-27T05-51-14-594Z.json) (`25/25 = 100%`, `0` violations, avg latency `11,760 ms`) and [eval-audit-25-2026-12-26T19-34-59-893Z.md](./backend/eval-results/eval-audit-25-2026-12-26T19-34-59-893Z.md) (`24/25 = 96.00%`, `0` violations).

## Selected Screenshots

| Homepage Smart Picks | Weather-Aware Insight *(local build)* | Sprout Hinglish *(live)* |
| --- | --- | --- |
| ![Homepage Smart Picks](docs/screenshots/homepage-smart-picks.png) | ![Weather-Aware Smart Picks](docs/screenshots/weather-aware-recommendations.png) | ![Sprout Hinglish](docs/screenshots/sprout-hinglish.png) |

| Cart Preview *(live)* | Order Tracking *(live)* | Group Dining *(live)* |
| --- | --- | --- |
| ![Cart Preview](docs/screenshots/sprout-cart-preview.png) | ![Order Tracking](docs/screenshots/sprout-order-tracking.png) | ![Group Order](docs/screenshots/group-order.png) |

## Known Limitations & AI Usage Disclosure

- **Known Limitations:**
  - Exact provider billing costs are not emitted by streaming SSE responses and are explicitly reported as unavailable.
  - Free-tier LLM rate limits can trigger sequential failover or retry pacing, increasing tail latency.
  - Android Chrome voice-to-text fixes (`frontend/src/utils/sproutVoice.ts`) were verified via automated unit tests and Playwright mobile simulation; physical Android handset testing remains pending.
  - **G2 Preference Memory (`sproutAdvanced.service.ts`):** **Live / Deployed** — verified on production (`smart_reorder_assistant` with `restaurantQuery`, `preferenceMemory`, `get_order_history`, price/safety/budget revalidation, `preview_order` required, no automatic order placement). *(Note: the saved 40-intent evaluation report reflects the pre-G2/pre-weather deployment and does not test these additions.)*
  - **Weather-Aware Smart Picks (`recommendations.service.ts`, `ContextualRecommendations.tsx`):** **Live / Deployed** — code verified live on both Vercel frontend (`weatherInsight` in bundle) and Render backend (`weatherInsight` & `weatherLocationSource` in `/api/recommendations/contextual`). Graceful fallback verified live (`4` picks per city across all 6 cities). At the time of production verification, Open-Meteo returned `weatherStatus: "unavailable"` from Render, so live weather-insight banner rendering was not observed on production in that run. *(Note: the saved 40-intent evaluation report reflects the pre-G2/pre-weather deployment and does not test these additions.)*
- **AI Usage Disclosure:** Twiggy Genie uses **Groq** (`openai/gpt-oss-20b` + `whisper-large-v3-turbo`), **Google Gemini** (`gemini-2.5-flash`), and **OpenRouter** (`openrouter/free` / `*:free` only) via strict sequential failover. No paid-only dependencies are required. AI coding assistance was used during development, debugging, test generation, and documentation review, with all code and metrics verified against live repository execution.

---

## Deployment & Demo Assets

- **Current Deployment:**
  - **Frontend:** Deployed on **Vercel** (`frontend/vercel.json` configures SPA rewrites for nested routes).
  - **Backend + `/mcp`:** Deployed on **Render** persistent Web Service (supports HTTPS, SSE streaming, `/mcp` Streamable HTTP, and background timers).
  - **Database:** **Neon PostgreSQL**.
  - No `Dockerfile`, `render.yaml`, or `.github/` CI/CD workflows are currently committed.
- **Included Demo Assets:** The homepage Feature Experience Center (`frontend/src/components/FeatureExperienceCenter.tsx`) includes **15 recorded feature videos** (`frontend/public/videos/final/`), **15 synchronized narration audio tracks** (`frontend/public/audio/features/`), **15 poster images** (`frontend/public/videos/posters/`), and **62 restaurant/dish/mascot images** (`frontend/public/images/`).
