# Twiggy Genie — Finalized Feature-by-Feature Narration Scripts

> **Phase 1.4 Deliverable (Final Aligned Scripts)**  
> Source of truth: Actual Twiggy Genie frontend components, backend services, routes, and dataset in `D:\twiggy-genie`.  
> **No source code, existing MP4 videos, posters, audio files, or database records were modified.**

---

## Table of Contents
1. [Restaurant Discovery & Smart Filtering](#1-restaurant-discovery--smart-filtering)
2. [Interactive Restaurant Map](#2-interactive-restaurant-map)
3. [Menu Exploration & Allergen Transparency](#3-menu-exploration--allergen-transparency)
4. [Smart Cart & Order Preview](#4-smart-cart--order-preview)
5. [Live Order Tracking & Reorder](#5-live-order-tracking--reorder)
6. [Favorites & Availability Alerts](#6-favorites--availability-alerts)
7. [Smart Notifications Center](#7-smart-notifications-center)
8. [Sprout AI Dining Companion](#8-sprout-ai-dining-companion)
9. [Smart Dining Hub](#9-smart-dining-hub)
10. [Group Dining & Shared Cart](#10-group-dining--shared-cart)
11. [Guided Group Dining Poll & Compatibility](#11-guided-group-dining-poll--compatibility)
12. [Dietary Profile, Allergens & Addresses](#12-dietary-profile-allergens--addresses)
13. [Food Passport & Achievements](#13-food-passport--achievements)
14. [Dining Savings & Spend Analytics](#14-dining-savings--spend-analytics)
15. [Smart Dish Compare](#15-smart-dish-compare)

---

## 1. Restaurant Discovery & Smart Filtering

### Feature Analysis
- **What it does:** Provides search, filtering, sorting, and pagination across Twiggy Genie's 120 restaurant listings across six cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune).
- **Problem solved:** Saves users from manually checking incompatible menus by filtering listings on the server according to city, cuisine, open status, rating, and saved profile guardrails.
- **Technical explanation:** `RestaurantsPage` queries `GET /api/restaurants` with debounced search text (`q`), `city`, `cuisine`, `onlyOpen`, `sortBy`, `page`, and `respectProfile`. The backend (`restaurant.service.ts`) queries Neon PostgreSQL via Prisma and returns matching restaurants with profile-safe dish counts.
- **Practical benefit:** Fast, deterministic narrowing of 120 restaurant listings with clear open/closed status and price-band indicators.

### Website Location & Route
- **Route:** `/restaurants`
- **Access:** Top Navbar → **Discover** (or Mobile Bottom Nav → **Discover**).

### Real-World Use Cases
1. A vegetarian diner in Bengaluru wants to view only currently open South Indian restaurants.
2. A user visiting Pune wants to browse top-rated kitchens filtered by their saved budget and allergen rules.
3. A user looking for a specific dish or kitchen name searches directly to open its menu.

### Complete Narration Script (Target: ~42 seconds · ~102 words)
"Restaurant Discovery helps you narrow down 120 restaurant listings across six cities without manually checking every menu. Here on the Discover page, you can type a restaurant or dish keyword in the search box, choose a specific city, pick a cuisine from the dropdown, sort by rating or price, and toggle Open now only. When you are signed in, your saved dietary, allergen, and budget guardrails are applied automatically on the server. Each card shows the restaurant's rating, city, cuisine, price tier, and open status. Click any card to open its full menu—making restaurant discovery fast, structured, and personalized."

---

## 2. Interactive Restaurant Map

### Feature Analysis
- **What it does:** Plots restaurants that have available `lat` and `lng` coordinates onto an interactive coordinate map inside Discover.
- **Problem solved:** Gives users a spatial overview of mapped restaurant coordinates and open/closed status rather than a text-only list.
- **Technical explanation:** `RestaurantMap.tsx` filters restaurants with finite non-zero `lat`/`lng` values, projects them onto a 2D coordinate grid with color-coded pins (green for open, slate for closed), and updates a side detail card when a pin is selected. (It does not rank restaurants by user distance.)
- **Practical benefit:** Visual comparison of mapped restaurants, instant open/closed status recognition, and direct navigation to the selected restaurant's menu.

### Website Location & Route
- **Route:** `/restaurants?view=map`
- **Access:** Discover (`/restaurants`) → **Map** toggle button beside **List**.

### Real-World Use Cases
1. A user browsing Discover wants to switch from the card grid to a spatial coordinate view of mapped restaurants.
2. A user wants to click through green (open) pins to inspect ratings and opening hours before opening a menu.

### Complete Narration Script (Target: ~38 seconds · ~96 words)
"The Interactive Restaurant Map gives you a visual coordinate view of mapped restaurants inside Discover. On the Discover page, click the Map toggle button next to List. Every restaurant in the current filter results with available latitude and longitude coordinates appears as a clickable pin—green for open restaurants and grey for closed ones. Clicking any pin updates the preview card on the right with that restaurant's photo, rating, cuisine, and opening hours. From there, click View Menu to jump straight to its dishes. It is a clean, visual way to compare mapped options before ordering."

---

## 3. Menu Exploration & Allergen Transparency

### Feature Analysis
- **What it does:** Displays a restaurant's full menu with search, dietary/spice/Jain filters, and dish-level allergen transparency evaluated by backend guardrails.
- **Problem solved:** Prevents accidental dietary or allergen mismatches and communicates clearly when ingredient or allergen data is unavailable.
- **Technical explanation:** `RestaurantDetailPage.tsx` calls `GET /api/restaurants/:id/menu`, which evaluates each dish in `guardrails.service.ts` against the user's saved `diet`, `allergens`, and `budget`. Declared allergens are listed explicitly, and dishes with missing or ambiguous allergen data are treated as unsafe rather than assumed safe.
- **Practical benefit:** Clear veg/egg/non-veg badges, Jain-friendly filtering, spice filtering, and honest allergen/unknown-data explanations.

### Website Location & Route
- **Route:** `/restaurants/:id` (e.g., `/restaurants/R001`)
- **Access:** Click any restaurant card from **Discover** (`/restaurants`) or **Smart Picks**.

### Real-World Use Cases
1. A user with a peanut allergy checks a dish's declared allergens and expands **Allergen transparency & why recommended** before adding it.
2. A Jain diner enables **Jain-friendly only** to isolate explicitly marked Jain-friendly dishes.
3. A user filters a 25-dish menu by spice level or hides dishes blocked by their saved profile.

### Complete Narration Script (Target: ~48 seconds · ~120 words)
"Menu Exploration and Allergen Transparency help you inspect every dish before it reaches your cart. Open any restaurant from Discover to view its header details and full menu. Using the menu controls, you can search dishes by name, filter by veg, egg, or non-veg, choose a spice level, toggle Jain-friendly only, or hide dishes blocked by your saved profile. Each dish card displays its dietary mark, prep time, price, and declared allergen status. If declared allergens match your profile—or if allergen information is missing or unavailable—the system flags the dish rather than guessing. Expand Allergen transparency on any dish to review the exact safety check before ordering."

---

## 4. Smart Cart & Order Preview

### Feature Analysis
- **What it does:** Manages the user's shopping cart in a slide-over drawer and requires a server-verified order preview before order placement.
- **Problem solved:** Prevents single-restaurant conflicts, stale price totals, and accidental high-value orders.
- **Technical explanation:** `CartDrawer.tsx` calls `/api/cart` for quantity updates and `/api/orders/preview` to generate a single-use `confirmationId` with calculated subtotal, delivery fee (₹35 under ₹499, free at ₹499+), delivery ETA, and budget checks. Orders exceeding ₹2,000 require an explicit extra high-value confirmation checkbox (`confirmHighValue`) before `/api/orders` accepts placement.
- **Practical benefit:** Live server-calculated totals, delivery address selection, transparent ETA, and an explicit confirmation gate before any order is placed.

### Website Location & Route
- **Route:** Global **CartDrawer** overlay (accessible from any page).
- **Access:** Click **Add** on a menu dish or click **Cart** in the top navigation bar.

### Real-World Use Cases
1. A user adjusts item quantities in the cart and selects a saved delivery address before checking out.
2. A user reviews the delivery fee, ETA, and budget warning in Order Preview—and confirms explicitly if the total exceeds ₹2,000.

### Complete Narration Script (Target: ~46 seconds · ~116 words)
"Smart Cart and Order Preview keep every checkout transparent and controlled. After adding safe dishes from a restaurant menu, click Cart in the top header to open the slide-over drawer. Adjust quantities with the plus and minus buttons, remove items, and choose one of your saved delivery addresses. Next, click Preview Order. The backend verifies your cart, calculates the delivery fee and estimated arrival time, checks your saved budget, and issues a verified preview. If an order exceeds two thousand rupees, an extra high-value approval checkbox is required before placing it. You always see the complete breakdown before confirming."

---

## 5. Live Order Tracking & Reorder

### Feature Analysis
- **What it does:** Displays active and historical orders with a 5-stage status tracker, refresh control, early cancellation, verified post-delivery reviews, and guardrail-checked reordering.
- **Problem solved:** Centralizes order tracking, cancellation, authentic reviews, and safe reordering in one view.
- **Technical explanation:** `OrdersPage.tsx` queries `GET /api/orders`. Clicking **Refresh** fetches updated server status with loading/disabled state feedback. Each order renders a 5-step tracker (`Placed`, `Accepted`, `Preparing`, `Out for delivery`, `Delivered`) or `Order Cancelled`. Delivered orders unlock **Rate & Review** (`/api/reviews`) and **Reorder** (`/api/favorites/reorder`, which re-validates current availability and guardrails).
- **Practical benefit:** Clear lifecycle visibility, safe cancellation when eligible, and one-click reordering checked against current prices and dietary rules.

### Website Location & Route
- **Route:** `/orders`
- **Access:** Home Dashboard → **My Orders**, or User Dropdown → **My Orders**.

### Real-World Use Cases
1. A user opens My Orders and clicks **Refresh** to check whether their order has moved to Preparing or Out for delivery.
2. A user cancels an eligible newly placed order, or submits a verified star rating and review on a delivered order.
3. A user clicks **Reorder** on a past meal to validate current prices and safety before adding items back to the cart.

### Complete Narration Script (Target: ~46 seconds · ~115 words)
*(Demonstrated using a dedicated disposable demo account and controlled test order records.)*  
"Live Order Tracking and Reorder let you manage every meal after checkout. Open My Orders from your Home dashboard or account menu. Click Refresh anytime to fetch the latest server status—the button shows a loading state while updating your five-stage tracker from Placed through Delivered. While an order is still in an eligible early stage, you can cancel it directly from the card. For delivered orders, you can submit a verified star rating and review for the restaurant and dishes, or click Reorder to re-check current availability, prices, and your dietary guardrails before adding those items back to your cart."

---

## 6. Favorites & Availability Alerts

### Feature Analysis
- **What it does:** Lets signed-in users save favorite restaurants and dishes and manage availability alerts for closed restaurants.
- **Problem solved:** Eliminates repeated searching for trusted spots and notifies users when a saved closed restaurant becomes open.
- **Technical explanation:** Favorite toggles on `/restaurants/:id` and `/favorites` call `/api/favorites`. `FavoritesPage.tsx` renders saved restaurants, saved dishes with **Add** to cart buttons, and availability alert toggles (`availabilityAlerts`).
- **Practical benefit:** One-click access to preferred restaurants and dishes plus proactive reopening alerts.

### Website Location & Route
- **Route:** `/favorites`
- **Access:** User Dropdown → **Favorites** (heart/Favorite buttons on `/restaurants/:id` save items).

### Real-World Use Cases
1. A user saves a favorite restaurant and dish while browsing its menu, then returns to `/favorites` later to add the dish to their cart.
2. A user enables an availability alert so they receive a notification when a closed favorite restaurant reopens.

### Complete Narration Script (Target: ~40 seconds · ~100 words)
"Favorites and Availability Alerts keep your preferred restaurants and dishes organized in one place. While browsing any restaurant page, click Favorite to save the kitchen, or tap the heart icon on individual dishes. Later, open Favorites from your account menu to see your saved restaurants and dishes together. From this page, you can jump straight to a saved restaurant's menu, add a saved dish directly to your cart, remove items you no longer want, or manage availability alerts so you are notified when a closed favorite restaurant opens again."

---

## 7. Smart Notifications Center

### Feature Analysis
- **What it does:** Provides a header notification bell with unread badge, dropdown list, subtle Web Audio chime on new arrivals, and a 30-second top-right popup toast.
- **Problem solved:** Keeps users informed of order status updates, group dining activity, and availability alerts across all pages without manual refreshes.
- **Technical explanation:** `NotificationCenter.tsx` polls `/api/notifications`, updates the unread count badge, plays a subtle chime once per newly arrived notification (after user page interaction), displays a dismissible 30-second toast in the top-right corner, and supports **Mark all read** and click-through navigation.
- **Practical benefit:** Timely, non-intrusive awareness of order and group events from anywhere in the app.

### Website Location & Route
- **Route:** Global **Navbar** bell icon (authenticated sessions).
- **Access:** Click the **Bell** icon in the top-right header.

### Real-World Use Cases
1. A user receives a notification when an order updates or a group order event occurs, seeing the unread badge and top-right toast.
2. A user opens the notification dropdown, clicks an alert to jump to `/orders`, or clicks **Mark all read**.

### Complete Narration Script (Target: ~40 seconds · ~102 words)
*(Demonstrated using a dedicated disposable demo account and controlled test notification records.)*  
"The Smart Notifications Center keeps you informed as you browse Twiggy Genie. Whenever you are signed in, the bell icon in the top header tracks your unread alerts for order updates, group dining activity, and restaurant availability. When a new notification arrives during polling, after your initial interaction with the page, a subtle chime plays and a temporary popup appears in the top-right corner for thirty seconds. Click the bell icon anytime to open the dropdown list, click an alert to navigate directly to its page, or click Mark all read to clear your unread badge."

---

## 8. Sprout AI Dining Companion

### Feature Analysis
- **What it does:** Provides a persistent conversational AI assistant powered by Groq and connected to Twiggy Genie's real backend commerce and navigation tools.
- **Problem solved:** Lets users search dishes, navigate pages, manage their cart, and preview or track orders using natural English or Hinglish instead of manual multi-step clicks.
- **Technical explanation:** `FloatingSprout.tsx` calls `/api/sprout` (`sprout.service.ts`), passing current route/hub context. Sprout invokes real server-side tools (including the 8 MCP commerce tools and website navigation/hub tools) against Neon PostgreSQL, enforces dietary, allergen, and budget guardrails in backend code, and persists conversation history per user. Voice input (Web Speech / transcription) and Listen (speech output) are also supported.
- **Benefits:** Conversational discovery in English or Hinglish, real database-backed tool execution with visible tool badges, and persistent multi-conversation history.

### Website Location & Route
- **Route:** Global floating launcher (bottom-right corner on all pages).
- **Access:** Click the circular **Sprout** mascot button at the bottom-right corner.

### Real-World Use Cases
1. A user asks *"Find vegetarian dishes under 300 in Bengaluru"* or uses Hinglish like *"Mujhe spicy veg food chahiye under 300"*.
2. A user asks Sprout to add a recommended dish to the cart, preview an order, or navigate to `/orders`.
3. A user starts a **New Conversation** or switches between saved chats in **History**.

### Complete Narration Script (Target: ~50 seconds · ~126 words)
"Sprout is Twiggy Genie's AI dining companion, accessible on every page from the bottom-right launcher. Click the Sprout icon to open the chat panel. You can type in English or Hinglish, and the panel also provides microphone and Listen controls. Ask Sprout a real question—such as finding vegetarian dishes under three hundred rupees in Bengaluru. Sprout queries the live restaurant and dish catalogue through backend tools while applying your saved dietary, allergen, and budget guardrails on the server. Tool activity badges show which actions ran, and you can also ask Sprout to navigate pages, add items to your cart, or start a new conversation anytime."

---

## 9. Smart Dining Hub

### Feature Analysis
- **What it does:** A 5-tab AI dining intelligence workspace: **Meal Planner**, **Fridge-to-Food**, **Food Moods**, **Decision Arena**, and **Budget Optimizer**.
- **Problem solved:** Addresses multi-meal budgeting, ingredient-driven discovery, craving matching, side-by-side restaurant comparison, and combo optimization in one workspace.
- **Technical explanation:** `IntelligenceHubPage.tsx` connects to `/api/intelligence` (`intelligence.service.ts`), combining user dietary/allergen guardrails with real catalogue dishes from Neon PostgreSQL and Groq reasoning across five tools.
- **Practical benefit:** Five specialized decision tools backed by actual catalogue dishes and prices, with direct **Add to cart** actions.

### Website Location & Route
- **Route:** `/explore`
- **Access:** Top Navbar → **AI Hub** (or Mobile Bottom Nav → **AI Hub**).

### Real-World Use Cases
1. Planning Breakfast, Lunch, Evening Snacks, and Dinner within a ₹500 daily budget in **Meal Planner**.
2. Turning available home ingredients like `paneer` and `tomato` into matching restaurant dishes in **Fridge-to-Food**.
3. Exploring craving categories in **Food Moods**, comparing two restaurants in **Decision Arena**, or building a best-value meal under a target amount in **Budget Optimizer**.

### Complete Narration Script (Target: ~54 seconds · ~136 words)
"The Smart Dining Hub brings five planning tools together under AI Hub in the top navigation bar. First, the Meal Planner generates an initial full-day plan from real catalogue dishes. You can adjust your daily budget, select specific meal slots, generate an updated plan, swap in a cheaper option, and click Add to cart on any slot. Second, Fridge-to-Food matches ingredients you select, like paneer or tomato, to compatible dishes. Third, Food Moods suggests profile-safe dishes tailored to your current craving. Fourth, Decision Arena compares two restaurants side by side across ratings, price, prep time, and safe dish counts. Finally, Budget Optimizer builds meal combinations that maximize value within your chosen spending limit."

---

## 10. Group Dining & Shared Cart

### Feature Analysis
- **What it does:** Enables collaborative group ordering where an organizer creates a group room, shares an invite link, and participants add their own dishes to a synchronized shared cart.
- **Problem solved:** Replaces passing one device around or manually collecting orders, while protecting each participant's items from accidental edits by others.
- **Technical explanation:** Starting a group order creates a `/group/:shareCode` session (`groupOrder.service.ts`). Friends join with a display name (receiving a `participantToken`, no full account required). Backend ownership rules ensure only the item's owner (or organizer) can edit/remove it. The organizer can **Lock** or **Unlock** the cart and complete **Group Checkout**.
- **Practical benefit:** Multi-device participation, clear per-person item ownership, synchronized totals, and organizer-controlled checkout.

### Website Location & Route
- **Route:** `/restaurants?group=start` → `/group/:shareCode`
- **Access:** Top Navbar → **Group Dining**, Home Dashboard → **Group Dining**, or **Start Group Order** on `/restaurants/:id`.

### Real-World Use Cases
1. Teammates or friends join one restaurant link from separate browsers, add their own dishes, and see one shared cart.
2. The organizer locks the group cart once everyone finishes adding items and places the combined order.

### Complete Narration Script (Target: ~62 seconds · ~146 words)
"Group Dining and Shared Cart make ordering together straightforward across separate devices. From a restaurant page, click Start Group Order to open a dedicated group room with a shareable link. Copy and send that link to friends. When a participant opens the link in their own browser, they enter their name and click Join—no separate account needed. Each person adds their own dishes from the menu, and every item is tagged with its owner's name so participants cannot modify another member's selections. Both the organizer and guests see the shared cart synchronize with per-person subtotals. Once everyone is ready, the organizer locks the cart and opens the group checkout preview for final approval."

---

## 11. Guided Group Dining Poll & Compatibility

### Feature Analysis
- **What it does:** A 7-stage interactive group decision workflow embedded inside `/group/:shareCode` that reconciles preferences, dish votes, and Sprout taste compatibility before adding approved items to the shared cart.
- **Problem solved:** Helps mixed-diet groups agree on dishes safely and transparently before populating the shared cart.
- **Technical explanation:** `GuidedGroupPoll.tsx` (`guidedPoll.service.ts` + `sproutAdvanced.service.ts`) walks participants through: `1. Members` → `2. Preferences` (5-step wizard: cuisines, diet, budget, spice, notes) → `3. Discover Dishes` → `4. My Selections` → `5. Group Analysis` → `6. Final Decision` → `7. Shared Cart`.
- **Practical benefit:** Structured consensus building across vegetarian, Jain, eggetarian, and non-veg participants with one-click transfer of approved items to the group cart.

### Website Location & Route
- **Route:** `/group/:shareCode` (embedded **Guided Group Poll** section).
- **Access:** Open any Group Order room (`/group/:shareCode`) and use the **Guided Group Poll** panel.

### Real-World Use Cases
1. A group with mixed dietary preferences collects everyone's cuisine, budget, and spice inputs before picking dishes.
2. The organizer reviews Sprout's Group Analysis compatibility score, approves winning dishes, and adds them to the shared cart.

### Complete Narration Script (Target: ~62 seconds · ~146 words)
"When a group needs help deciding what to order, the Guided Group Dining Poll inside every Group Order room walks everyone through seven clear stages. In Stage One, Members, participants join the session. In Stage Two, Preferences, each member completes a quick five-step check for cuisines, dietary mode, budget, spice level, and notes. Stage Three, Discover Dishes, surfaces compatible dishes, and Stage Four, My Selections, lets each member shortlist their favorites. In Stage Five, Group Analysis, Sprout calculates group taste compatibility and dietary overlap. Finally, in Stage Six, Final Decision, the organizer approves the winning selections, and Stage Seven adds those approved dishes straight into the Shared Cart."

---

## 12. Dietary Profile, Allergens & Addresses

### Feature Analysis
- **What it does:** Manages the user's saved dietary preference, restricted allergens, preferred city, default budget, learned preferences, and delivery addresses (with optional coordinates).
- **Problem solved:** Stores dining safety rules and addresses once in Neon PostgreSQL so they apply consistently across every discovery, AI, and checkout endpoint.
- **Technical explanation:** `ProfilePage.tsx` updates user preferences via `/api/profile` and displays learned preferences from `/api/preferences`. Delivery addresses include optional `lat`/`lng` coordinates for more accurate ETA calculation when provided.
- **Practical benefit:** Centralized safety profile, multi-address management, and server-side enforcement across the platform.

### Website Location & Route
- **Route:** `/profile`
- **Access:** User Dropdown → **Profile & Preferences**, or Home Dashboard → **Manage Profile**.

### Real-World Use Cases
1. A user updates their dietary mode to Jain and adds peanuts to their allergen shield, then clicks **Save Preferences**.
2. A user adds a new delivery address with optional coordinates for work or home.

### Complete Narration Script (Target: ~44 seconds · ~110 words)
"Your Dietary Profile, Allergens, and Addresses page is where you configure your personal rules on Twiggy Genie. Open it from your account dropdown or the Manage Profile link on the Home dashboard. On the left, choose your preferred city, default budget, dietary preference—Vegetarian, Jain, Eggetarian, or Non-Veg—and select any allergens to block, then click Save Preferences. Those settings are stored in your account and enforced by the backend across discovery, menus, and Sprout AI. On the right, you can add a new delivery address, with optional latitude and longitude coordinates for ETA calculations."

---

## 13. Food Passport & Achievements

### Feature Analysis
- **What it does:** Tracks cuisines explored, cities tasted, total orders, and unlocked/locked achievement badges based on the user's actual order history.
- **Problem solved:** Gives users a motivating, data-backed summary of their culinary exploration across Twiggy Genie's 6 cities.
- **Technical explanation:** `FoodPassportPage.tsx` calls `GET /api/passport` (`passport.service.ts`), which queries the authenticated user's real orders in Neon PostgreSQL—never fabricating orders or badges.
- **Practical benefit:** Authentic milestone tracking and clear criteria for unlocking new culinary badges.

### Website Location & Route
- **Route:** `/passport`
- **Access:** Home Dashboard → **Food Passport**, or User Dropdown → **Food Passport**.

### Real-World Use Cases
1. A user checks how many cuisines and cities they have ordered from so far.
2. A user inspects locked achievement badges to see what milestone is needed next.

### Complete Narration Script (Target: ~38 seconds · ~95 words)
"Food Passport turns your real order history into a personal culinary milestone tracker. Open Food Passport from your Home dashboard or account dropdown. The statistics displayed here are calculated from completed orders recorded in your account. At the top, you can review your total orders, cuisines explored, and cities tasted across the six supported cities. Below, the achievement grid shows badges you have already unlocked alongside locked milestones with their exact requirements, giving you a clear view of your dining journey."

---

## 14. Dining Savings & Spend Analytics

### Feature Analysis
- **What it does:** Summarizes total spending, order count, average order value, estimated delivery-fee savings, and month-by-month spend breakdowns from real non-cancelled orders.
- **Problem solved:** Gives budget-focused users clear visibility into their actual spending patterns and estimated delivery-fee savings.
- **Technical explanation:** `SavingsPage.tsx` calls `GET /api/savings` (`savings.service.ts`), aggregating the user's real non-cancelled orders. Estimated delivery-fee savings reflect qualifying orders of ₹499 or more where the ₹35 delivery fee is waived (not external coupons or verified merchant discounts).
- **Practical benefit:** Honest, real-data spend tracking and monthly budget visibility.

### Website Location & Route
- **Route:** `/savings`
- **Access:** User Dropdown → **Dining Savings**.

### Real-World Use Cases
1. A user checks their total monthly food spend and average order value.
2. A user reviews estimated delivery-fee savings from qualifying orders above ₹499.

### Complete Narration Script (Target: ~40 seconds · ~100 words)
"Dining Savings and Spend Analytics give you an honest breakdown of your food spending. Open Dining Savings from your account dropdown to view metrics calculated from your real, non-cancelled orders. The summary cards show your total spend, order count, average order value, and estimated delivery-fee savings—representing the thirty-five-rupee delivery fee waived on qualifying orders of four hundred ninety-nine rupees or more. Below, the monthly spending chart and restaurant breakdown help you spot trends and keep your dining budget on track."

---

## 15. Smart Dish Compare

### Feature Analysis
- **What it does:** Lets users collect up to six dishes from different restaurants into a persistent comparison basket, customize optional ingredient and taste preferences (with Skip & Continue and unconfirmed delivered-order insights), and view an evidence-based side-by-side comparison report enforced by server dietary, allergen, and budget guardrails.
- **Problem solved:** Eliminates tab-switching across restaurant menus when comparing price, spice level, Jain suitability, allergen safety, and preference fit across multiple kitchens.
- **Technical explanation:** `CompareDishButton` attaches cleanly to dish cards across restaurant menus, Smart Dining Hub, Favorites, Contextual Recommendations, Group Ordering, and Sprout chat. `DishCompareContext` isolates selections per user in `localStorage`. On `/compare`, `POST /api/intelligence/dish-compare/prepare` and `/report` (`dishCompare.service.ts`) reuse `evaluateDishGuardrails`, `buildDishTransparency`, and `getLearnedFoodPreferences`, declaring category winners only when catalogue evidence supports them, and delegating **Add Recommended to Cart** to existing validated cart APIs.
- **Practical benefit:** Transparent, guardrail-protected dish selection across restaurants with honest unavailable-data disclosures and one-click cart addition.

### Website Location & Route
- **Route:** `/compare`
- **Access:** Compact `Compare` button on dish cards → floating **Compare Basket** → **Final Compare** (or Interactive Showcase → **Try This Feature**).

### Real-World Use Cases
1. A vegetarian diner with a peanut allergy compares four dishes across three restaurants to find the best value safe option within budget.
2. A busy user skips optional taste and ingredient selections via **Skip & Continue** while still receiving mandatory dietary, allergen, and price comparisons.
3. A returning customer accepts or ignores unconfirmed ingredient suggestions derived from delivered orders before choosing a dish to add to cart.

### Complete Narration Script (~66 seconds · ~166 words)
"Smart Dish Compare lets you evaluate up to six dishes across different restaurants side by side before ordering. While browsing any menu, click the compact Compare button on a dish card—its state switches immediately to Added, and a floating comparison basket tracks your picks across pages while preventing duplicates. Navigate to another restaurant to add dishes from a different kitchen, then expand the basket to review your list or remove any unwanted dish. When ready, click Final Compare to open your comparison workspace. Here, Smart Dish Compare displays your mandatory dietary and allergen guardrails alongside previous delivered-order insights, clearly labeled as unconfirmed suggestions. Select optional ingredient and taste preferences, or click Skip and Continue anytime without weakening safety checks. In the final report, Sprout compares real prices, dietary and Jain suitability, spice levels, and allergen transparency, declaring category winners only when catalogue evidence supports them. Click Add Recommended to Cart to order safely using Twiggy Genie's validated cart."
