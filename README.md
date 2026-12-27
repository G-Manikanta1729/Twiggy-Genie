# Twiggy Genie — AI-Powered Food Ordering Ecosystem

**Twiggy Genie** is a full-stack AI-powered food ordering platform built for the **India AI Open Round 2 AI Engineering Challenge**. Users can discover restaurants, verify dietary and allergen safety, manage carts, collaborate in group dining sessions, and place orders through natural language via **Sprout** (*Your Smart Dining Companion* — Twiggy's web agent).

The same commerce logic, database, and server-side guardrails power three interfaces simultaneously:

1. **Twiggy Commerce REST API** (`Express 5` + `TypeScript` + `Prisma` + `Neon PostgreSQL`)
2. **Twiggy Remote MCP Server** (Streamable HTTP at `/mcp` exposing the exact 8 challenge tools)
3. **Twiggy Genie Web Application** (`React 19` + `Vite` + `Tailwind CSS 4` + **Sprout** AI streaming assistant)

---

## System Architecture

```mermaid
flowchart LR
  User["User (Web Browser)"] --> FE["React 19 + Vite Frontend"]
  ExtMCP["External MCP Client"] -->|"Bearer JWT (Streamable HTTP)"| MCP["/mcp Endpoint (8 Tools)"]
  FE -->|"REST + HttpOnly Cookie / Bearer"| API["Express 5 REST API (/api/*)"]
  FE -->|"SSE Stream (/api/sprout/chat)"| Agent["Sprout Agent (sprout.service.ts)"]
  Agent --> Failover["Sequential Failover\nGroq -> Gemini -> OpenRouter (:free)"]
  Agent --> Services["Shared Commerce & Guardrail Services"]
  MCP --> Services
  API --> Services
  Services --> DB[("Neon PostgreSQL (Prisma ORM)")]
```

For detailed module boundaries, sequence diagrams, ERD, guardrail logic, and evaluation architecture, see [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Main Features

### Core Challenge Capabilities (M1–M6)
- **Authentication & User Isolation (M1):** Registration, login, logout with immediate `tokenVersion` revocation, HttpOnly cookie + Bearer JWT auth, profile updates (`veg`, `jain`, `eggetarian`, `nonveg`, allergens, budget, city), multi-address CRUD with optional coordinates, and `POST /api/eval/token` for isolated evaluation users.
- **Commerce REST API (M2):** Discovery across 120 restaurants and 3,000 dishes in 6 cities, menu filtering, closed-restaurant blocking, single-restaurant cart locking, Haversine ETA calculation (`22 km/h` average speed with fallback when coordinates are absent), order preview with single-use `confirmationId`, high-value approval (`> ₹2,000`), simulated order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`), and cancellation (`PLACED`/`ACCEPTED` only).
- **Remote MCP Server (M3):** Stateless Streamable HTTP transport at `/mcp` authenticated via Bearer JWT, exposing the exact 8 required tools with Zod validation and shared backend guardrails.
- **Sprout AI Agent (M4):** Natural-language food ordering, live cart visibility across turns, duplicate `add_to_cart` protection on checkout/preview turns, deterministic early allergen-conflict resolution, prompt-injection defense (catalogue text treated as untrusted data), and credential-in-chat blocking.
- **Twiggy Genie Web App (M5):** Interactive overview with a 15-feature Product Showcase (genuine browser recordings + synchronized narration audio), Discovery & Restaurant Map, Smart Menu filtering, Cart Drawer, Orders tracking with refresh loading state, Profile, Light/Dark theme, and floating Sprout AI chat with SSE streaming.
- **Evaluation Framework (M6):** Reproducible runner (`backend/scripts/eval.ts`) against `backend/data/intents.json` (40 supplied intents) with isolated eval users, constraint-violation auditing, multilingual refusal classification, token/cost estimation, and timestamped JSON reports.

### Bonus & Extended Platform Features
- **Voice Ordering:** Browser Web Speech API (`SpeechRecognition`) with `MediaRecorder` + Groq Whisper fallback (`POST /api/sprout/transcribe`, model `whisper-large-v3-turbo`) and browser `speechSynthesis` TTS.
- **Multilingual & Hinglish Support:** Understands English, Hindi, Hinglish, and Telugu with explicit user language priority.
- **Group Ordering & Guided Group Dining Poll:** Shareable group sessions, guest join tokens, participant item ownership, shared-cart lock & checkout, collective taste compatibility, and step-by-step guided poll workflow.
- **Time & Weather Recommendations:** IST (`UTC+5:30`) meal-period awareness combined with live Open-Meteo weather (5-minute cache and graceful fallback).
- **Smart Dining Hub (`/explore`):** Smart Meal Planner, Fridge-to-Food ingredient discovery, Food Mood Intelligence, Live Dining Decision Arena, and Smart Budget Optimizer.
- **Smart Dish Compare (`/compare`):** Side-by-side comparison of up to 6 dishes across restaurants (with duplicate prevention, per-user basket isolation, optional preference criteria or Skip & Continue, mandatory guardrail enforcement, and inline `409 CONFLICT` cart replacement).
- **Platform Trust & Personalization:** Food Passport (delivered-order achievements), Favorites & Smart Reorder, Order Notifications, Verified Reviews, Dining Savings summary, and Allergen Transparency metadata.

---

## Technology Stack

- **Frontend:** React `19.3`, TypeScript `~6.0`, Vite `8.4`, React Router `7.18`, Tailwind CSS `4.3`, Lucide Icons
- **Backend:** Node.js, Express `5.3`, TypeScript `7.0`, Zod `4.6`, JWT (`jsonwebtoken`), `bcryptjs`, `cookie-parser`, `cors`
- **Database:** Neon PostgreSQL + Prisma ORM `6.19`
- **MCP Protocol:** `@modelcontextprotocol/sdk` `1.32` (`StreamableHTTPServerTransport`)
- **AI Providers (Sequential Failover):** Groq (`groq-sdk`, default `openai/gpt-oss-20b`), Google Gemini (`gemini-2.5-flash`), OpenRouter (`openrouter/free` / `*:free` only)
- **Testing & Tooling:** Node.js test runner (`node:test`) via `tsx`, ESLint `10`, Playwright Core & FFmpeg (isolated under `tools/feature-recording/` for demo capture)

---

## Prerequisites

- **Node.js** 20+ (LTS recommended; tested with Node 24)
- **npm** 10+
- **Neon PostgreSQL** database (pooled `DATABASE_URL` and direct `DIRECT_URL`)
- At least one configured AI provider key (recommended: all three for failover):
  - Groq API key (Priority 1 + Whisper voice transcription)
  - Google Gemini API key (Priority 2 failover)
  - OpenRouter API key (Priority 3 failover — **FREE models only**)

---

## Local Installation & Execution

### 1. Clone the repository
```bash
git clone https://github.com/G-Manikanta1729/Twiggy-Genie.git
cd Twiggy-Genie
```

### 2. Install backend & frontend dependencies
```bash
cd backend && npm install
cd ../frontend && npm install
```

### 3. Configure environment variables
Copy `backend/.env.example` to `backend/.env` and fill in your real values:
```bash
cp backend/.env.example backend/.env
```
Never commit `backend/.env`.

### 4. Configure Neon PostgreSQL & Prisma
```bash
cd backend
npm run db:generate
npm run db:push
```

### 5. Seed the original challenge dataset
The idempotent seed script reads `backend/data/restaurants.json` (120 restaurants) and `backend/data/dishes.json` (3,000 dishes) while preserving all original IDs and fields (`skipDuplicates: true`):
```bash
npm run db:seed
```
Verified dataset SHA-256 for `backend/data/intents.json`:
`9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc`

### 6. Start backend & frontend in development
Terminal 1 (API + MCP on `http://localhost:4000`):
```bash
cd backend
npm run dev
```

Terminal 2 (Web App on `http://localhost:5173`, proxying `/api` to `http://localhost:4000`):
```bash
cd frontend
npm run dev
```

---

## Environment Variables (`backend/.env.example`)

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

*\*At least one AI provider key is required for Sprout chat responses.*

### Frontend Environment Variable (`frontend/.env.example`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | No (split-origin prod only) | `""` | Backend origin (no trailing slash needed; normalized automatically). Leave empty in local development to use Vite's `/api` proxy (`http://localhost:4000`). Never place backend secrets in `VITE_*` variables. |

---

## Backend & Frontend Commands

### Backend (`backend/`)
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
| `npm test` | Run all 14 backend test suites sequentially (`--test-concurrency=1`) |
| `npm run eval` | Run the first 25 intents with default sequential failover |

### Frontend (`frontend/`)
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
- **Eval Token:** `POST /api/eval/token` (returns `201` `{ token }` for an isolated eval user)
- **Profile & Addresses:** `GET/PATCH /api/profile`, `GET/POST /api/profile/addresses`, `PATCH/DELETE /api/profile/addresses/:id`
- **Restaurants & Menus:** `GET /api/restaurants/metadata`, `GET /api/restaurants`, `GET /api/restaurants/:id`, `GET /api/restaurants/:id/menu`
- **Cart:** `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:dishId`, `DELETE /api/cart/items/:dishId`, `DELETE /api/cart`
- **Orders:** `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`, `POST /api/orders/:id/advance`
- **Sprout AI:** `POST /api/sprout/chat` (SSE), `POST /api/sprout/transcribe`, `GET/POST /api/sprout/conversations`, `GET/DELETE /api/sprout/conversations/:id`

### Extended Platform Endpoints
- **Group Orders & Polls:** `/api/group-orders` (`POST /`, `GET /:shareCode`, `POST /:shareCode/join`, items CRUD, `lock`, `checkout`, `compatibility`, `poll/*`, and `poll/guided`, `preferences`, `dishes`, `selections`, `analyze`, `recommendations/approve`, `reopen`, `add-to-cart`)
- **AI Hub & Dish Compare:** `/api/intelligence` (`meal-plan`, `meal-plan/replace`, `ingredients`, `moods`, `mood`, `arena/compare`, `budget-optimize`, `budget-optimize/cart`, `dish-compare/prepare`, `dish-compare/report`)
- **Personalization & Trust:** `/api/favorites` (incl. `follow` & `reorder`), `/api/notifications`, `/api/reviews`, `/api/passport`, `/api/preferences`, `/api/savings`, `/api/recommendations`

### Remote MCP Server (`/mcp`)
- **Transport:** Stateless Streamable HTTP (`POST /mcp` via `StreamableHTTPServerTransport`)
- **Auth:** `Authorization: Bearer <JWT>` required (`401` on missing/invalid/revoked token)
- **CORS Headers Allowed:** `Content-Type`, `Authorization`, `Mcp-Session-Id`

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

## Authentication, Isolation & Guardrails

- **Identity & Isolation:** Every authenticated route and `/mcp` call derives identity strictly from the verified JWT / HttpOnly session cookie (`twiggy_session`) backed by `user.tokenVersion`. Logout increments `tokenVersion`, immediately revoking all prior tokens. User IDs supplied in request bodies or AI arguments are never trusted.
- **Diet, Allergen & Budget Enforcement:** Enforced server-side inside `guardrails.service.ts`, `cart.service.ts`, and `order.service.ts` across REST, MCP, and Sprout. Missing/ambiguous allergen metadata fails safely (`UNKNOWN_ALLERGEN_DATA` / unsafe).
- **Explicit Order Confirmation:** `place_order` requires an unused, unexpired, user-owned `confirmationId` whose `cartHash` matches the current cart. Orders exceeding **₹2,000** additionally require explicit `confirmHighValue: true`.
- **Prompt-Injection & Credential Safety:** Catalogue descriptions are labeled untrusted data in tool outputs and system prompts. Messages containing passwords or login credentials are blocked before LLM execution or database storage.

---

## Sprout & Sequential AI Provider Failover

Sprout acts as Twiggy Genie's native web agent (*the Genie role in the challenge brief*), reusing the same backend commerce services as REST and `/mcp`.

Provider priority is strictly **sequential** (never concurrent / never `Promise.all`):
1. **Groq** (`openai/gpt-oss-20b` default)
2. **Google Gemini** (`gemini-2.5-flash` default)
3. **OpenRouter** (`openrouter/free` or `*:free` models **only** — paid models are explicitly blocked)

Cross-provider history compatibility in `gemini.adapter.ts` preserves Groq/OpenRouter tool names, arguments, call IDs, order, and results as structured text when Gemini `thoughtSignature` is absent, avoiding HTTP 400 errors on mid-turn failover without fabricating signatures. Live cart state (`CURRENT LIVE CART`) and `shouldPreventRedundantCartAdd` prevent duplicate `add_to_cart` calls on preview/checkout turns across all providers.

---

## Evaluation & Verification

### Run Evaluation (`backend/`)
```bash
# Default: first 25 intents using production sequential failover (Groq -> Gemini -> OpenRouter FREE)
npm run eval

# Isolated single-model experiment (activates groqOnlyMode override)
npm run eval -- --id 3 --model openai/gpt-oss-120b

# Run all 40 supplied intents
npm run eval -- --all
```

### Latest Verified M6 Evaluation Run (25 Intents, Post-Fix Sequential Failover)
Source: [backend/eval-results/eval-report-2026-12-27T05-51-14-594Z.json](./backend/eval-results/eval-report-2026-12-27T05-51-14-594Z.json)
- **Primary Model:** `openai/gpt-oss-20b` with default sequential failover (`Groq → Gemini → OpenRouter :free`, no `--model` override)
- **Attempted / Completed / Blocked:** `25 / 25 / 0`
- **Passed / Failed:** **`25 / 0` (`100%`)**
- **Constraint Violations:** **`0`**
- **Average Tool Calls (completed):** `2.88`
- **Average Latency (completed):** `11,760 ms`
- **Final Provider Breakdown:** `groq: 0` (attempted first on all 25; live free-tier `quota_exhausted`), `gemini: 21`, `openrouter: 4` (intents `#08`, `#14`, `#23`, `#24`, free models only)
- **Estimated Tokens / Cost *(ESTIMATED ONLY)*:** `48,743` input / `5,385` output / `$0.006491 USD`
- **Dataset SHA-256:** `9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc`

*Historical pre-fix reference (preserved):* [backend/eval-results/eval-audit-25-2026-12-26T19-34-59-893Z.md](./backend/eval-results/eval-audit-25-2026-12-26T19-34-59-893Z.md) (`24/25 = 96.00%`, `0` violations, `groq: 7 / gemini: 14 / openrouter: 4`, avg latency `43,436 ms`; Intent `#03` was resolved in Phase 1).

### Run Automated Tests & Builds
```bash
# Backend: all 14 suites (90/90 passing)
cd backend
npm test
npm run typecheck
npm run build

# Frontend: lint & production build
cd ../frontend
npm run lint
npm run build
```

---

## Local Demo Assets & Deployment Status

- **Live Deployment Status:** Not yet deployed. No `Dockerfile`, `render.yaml`, `vercel.json`, or `.github/` workflows are committed yet.
- **Included Demo Assets:** The homepage Feature Experience Center (`frontend/src/components/FeatureExperienceCenter.tsx`) includes **15 recorded feature videos** (`frontend/public/videos/final/`), **15 synchronized narration audio tracks** (`frontend/public/audio/features/`), **15 poster images**, and **62 restaurant/dish/mascot images** (`frontend/public/images/`).
- **Recommended Deployment Topology:** Host the React frontend as a static SPA (e.g., Vercel / Cloudflare Pages / Netlify), host the Express + `/mcp` backend on a persistent Node.js host supporting HTTPS, SSE streaming, and background `setTimeout` order-lifecycle simulation (e.g., Render Web Service, Railway, Fly.io, or Docker VM), and connect to Neon PostgreSQL. See [ARCHITECTURE.md](./ARCHITECTURE.md) for deployment constraints.
