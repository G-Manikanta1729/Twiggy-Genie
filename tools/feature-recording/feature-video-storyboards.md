# Twiggy Genie — Production-Ready Feature Video Storyboards (Finalized)

> **Phase 1.4 Deliverable (Final Aligned Storyboards & Recording Plan)**  
> **Original Assets Preserved:** All 14 existing `.mp4` files in `frontend/public/videos/features/` and `.webp` posters in `frontend/public/videos/posters/` remain completely unchanged.  
> **Safe Data Rule:** All data-changing demonstrations (cancellation, review submission, notification generation, profile saves, group orders) use a dedicated disposable demo account and controlled test records.  
> **Planned Supplemental Clips Directory:** `tools/feature-recording/supplemental-clips/{slug}-*.mp4`  
> **Planned Final Assembled Videos Directory:** `frontend/public/videos/final/{slug}.mp4` (1280×720, 16:9, H.264, separate from originals)  
> **Planned Narration Audio Directory:** `frontend/public/audio/features/{slug}.mp3` (to be generated in Phase 2 after approval)

---

## 1. Restaurant Discovery & Smart Filtering
- **Original Source:** `frontend/public/videos/features/restaurant-discovery.mp4` (`9.77s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/restaurant-discovery-part2.mp4` (`32.23s`)
- **Final Assembled Duration:** `42.00s` (Original `00:00.00–00:09.77` + Supplemental `00:09.77–00:42.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:04.50` | `restaurant-discovery.mp4` (Original) | `00:00.00 → 00:04.50` | `/restaurants` header & grid | Page loads at `1280×720`; cursor moves to search bar | 120 restaurant listings grid & Profile Guardrails pill visible | "Restaurant Discovery helps you narrow down 120 restaurant listings across six cities without manually checking every menu." | Continue in original clip |
| 2 | `00:04.50–00:09.77` | `restaurant-discovery.mp4` (Original) | `00:04.50 → 00:09.77` | `/restaurants` search bar & card | Types `"Dosa"`, clears, scrolls, clicks card | Matching Dosa kitchens filter and open detail view | "Here on the Discover page, you can type a restaurant or dish keyword in the search box," | Cut cleanly to filter bar on `/restaurants` |
| 3 | `00:09.77–00:22.00` | `restaurant-discovery-part2.mp4` (Supplemental) | `00:00.00 → 00:12.23` | `/restaurants` filter row | Select City `"Bengaluru"`, Cuisine `"South Indian"`, Sort `"Top rated"`, toggle `Open now only` | Grid updates live to open Bengaluru South Indian listings | "choose a specific city, pick a cuisine from the dropdown, sort by rating or price, and toggle Open now only." | Pan focus to Profile Guardrails pill |
| 4 | `00:22.00–00:34.00` | `restaurant-discovery-part2.mp4` (Supplemental) | `00:12.23 → 00:24.23` | `/restaurants` cards & guardrail badge | Hover `Profile Guardrails On`, scroll restaurant cards | Rating, city, cuisine, price tier, and open status clearly shown | "When you are signed in, your saved dietary, allergen, and budget guardrails are applied automatically on the server. Each card shows the restaurant's rating, city, cuisine, price tier, and open status." | Click a restaurant card |
| 5 | `00:34.00–00:42.00` | `restaurant-discovery-part2.mp4` (Supplemental) | `00:24.23 → 00:32.23` | `/restaurants/:id` | Click restaurant card | Opens restaurant detail & menu page | "Click any card to open its full menu—making restaurant discovery fast, structured, and personalized." | Fade out |

---

## 2. Interactive Restaurant Map
- **Original Source:** `frontend/public/videos/features/restaurant-map.mp4` (`8.43s`)
- **Supplemental Sources:** `restaurant-map-intro.mp4` (`8.00s`), `restaurant-map-part2.mp4` (`21.57s`)
- **Final Assembled Duration:** `38.00s` (Intro `00:00.00–00:08.00` + Original `00:08.00–00:16.43` + Part 2 `00:16.43–00:38.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:08.00` | `restaurant-map-intro.mp4` (Supplemental) | `00:00.00 → 00:08.00` | `/restaurants` → **Map** toggle | Click **Map** toggle next to **List** | URL updates to `/restaurants?view=map`; coordinate grid renders | "The Interactive Restaurant Map gives you a visual coordinate view of mapped restaurants inside Discover. On the Discover page, click the Map toggle button next to List." | Continue onto map canvas |
| 2 | `00:08.00–00:16.43` | `restaurant-map.mp4` (Original) | `00:00.00 → 00:08.43` | `/restaurants?view=map` | Click open pin on coordinate canvas | Pin highlights; Open (green) vs Closed (grey) legend visible | "Every restaurant in the current filter results with available latitude and longitude coordinates appears as a clickable pin—green for open restaurants and grey for closed ones." | Transition to multi-pin selection |
| 3 | `00:16.43–00:28.00` | `restaurant-map-part2.mp4` (Supplemental) | `00:00.00 → 00:11.57` | Map side preview card | Click a second pin and inspect right card | Side card updates photo, rating, cuisine, and hours | "Clicking any pin updates the preview card on the right with that restaurant's photo, rating, cuisine, and opening hours." | Click View Menu |
| 4 | `00:28.00–00:38.00` | `restaurant-map-part2.mp4` (Supplemental) | `00:11.57 → 00:21.57` | `/restaurants/:id` | Click **View Menu** on preview card | Navigates to selected restaurant's menu | "From there, click View Menu to jump straight to its dishes. It is a clean, visual way to compare mapped options before ordering." | Fade out |

---

## 3. Menu Exploration & Allergen Transparency
- **Original Source:** `frontend/public/videos/features/restaurant-details.mp4` (`11.47s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/restaurant-details-part2.mp4` (`36.53s`)
- **Final Assembled Duration:** `48.00s` (Original `00:00.00–00:11.47` + Supplemental `00:11.47–00:48.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:06.50` | `restaurant-details.mp4` (Original) | `00:00.00 → 00:06.50` | `/restaurants/R001` header | Page loads `Chaat Hub 1` and scrolls to menu | Restaurant hours, rating, and menu bar visible | "Menu Exploration and Allergen Transparency help you inspect every dish before it reaches your cart. Open any restaurant from Discover to view its header details and full menu." | Continue in original clip |
| 2 | `00:06.50–00:11.47` | `restaurant-details.mp4` (Original) | `00:06.50 → 00:11.47` | `/restaurants/R001` search bar | Type `"Masala"` and clear search | Dish cards filter live by name | "Using the menu controls, you can search dishes by name," | Cut to filter dropdowns |
| 3 | `00:11.47–00:22.00` | `restaurant-details-part2.mp4` (Supplemental) | `00:00.00 → 00:10.53` | `/restaurants/R001` menu filters | Select dish type, spice level, toggle `Jain-friendly only` & `Hide dishes blocked` | Menu updates to Jain-friendly / profile-safe items | "filter by veg, egg, or non-veg, choose a spice level, toggle Jain-friendly only, or hide dishes blocked by your saved profile." | Scroll to dish card badges |
| 4 | `00:22.00–00:36.00` | `restaurant-details-part2.mp4` (Supplemental) | `00:10.53 → 00:24.53` | Dish card safety indicators | Hover dietary mark, prep time, declared allergens / missing-info flag | Shows declared allergens or missing/unavailable warning | "Each dish card displays its dietary mark, prep time, price, and declared allergen status. If declared allergens match your profile—or if allergen information is missing or unavailable—the system flags the dish rather than guessing." | Click transparency panel |
| 5 | `00:36.00–00:48.00` | `restaurant-details-part2.mp4` (Supplemental) | `00:24.53 → 00:36.53` | `Allergen transparency & why recommended` | Click **Allergen transparency & why recommended** | Expands server safety explanation for dish | "Expand Allergen transparency on any dish to review the exact safety check before ordering." | Fade out |

---

## 4. Smart Cart & Order Preview
- **Original Source:** `frontend/public/videos/features/cart-ordering.mp4` (`9.93s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/cart-ordering-part2.mp4` (`36.07s`)
- **Final Assembled Duration:** `46.00s` (Original `00:00.00–00:09.93` + Supplemental `00:09.93–00:46.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:06.50` | `cart-ordering.mp4` (Original) | `00:00.00 → 00:06.50` | `/restaurants/R001` → **Cart** | Click **Add** on dish, click **Cart** in navbar | `CartDrawer` opens with added dish | "Smart Cart and Order Preview keep every checkout transparent and controlled. After adding safe dishes from a restaurant menu, click Cart in the top header to open the slide-over drawer." | Continue in original clip |
| 2 | `00:06.50–00:09.93` | `cart-ordering.mp4` (Original) | `00:06.50 → 00:09.93` | `CartDrawer` quantity | Click `+` quantity button and **Preview Order** | Quantity increments; Preview Order triggers | "Adjust quantities with the plus and minus buttons," | Cut to supplemental drawer scroll |
| 3 | `00:09.93–00:20.00` | `cart-ordering-part2.mp4` (Supplemental) | `00:00.00 → 00:10.07` | `CartDrawer` items & address | Remove/adjust item, select saved delivery address | Subtotal & selected delivery address update | "remove items, and choose one of your saved delivery addresses." | Click Preview Order |
| 4 | `00:20.00–00:34.00` | `cart-ordering-part2.mp4` (Supplemental) | `00:10.07 → 00:24.07` | `CartDrawer` Order Preview | Click **Preview Order** and scroll preview card | Shows subtotal, delivery fee, ETA, and budget status | "Next, click Preview Order. The backend verifies your cart, calculates the delivery fee and estimated arrival time, checks your saved budget, and issues a verified preview." | Increase qty > ₹2,000 |
| 5 | `00:34.00–00:46.00` | `cart-ordering-part2.mp4` (Supplemental) | `00:24.07 → 00:36.07` | `CartDrawer` High-Value Approval | Increase qty above ₹2,000 and preview (stop before placing) | Extra ₹2,000+ approval checkbox appears | "If an order exceeds two thousand rupees, an extra high-value approval checkbox is required before placing it. You always see the complete breakdown before confirming." | Fade out |

---

## 5. Live Order Tracking & Reorder
- **Original Source:** `frontend/public/videos/features/order-tracking.mp4` (`7.53s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/order-tracking-part2.mp4` (`38.47s`)
- **Final Assembled Duration:** `46.00s` (Original `00:00.00–00:07.53` + Supplemental `00:07.53–00:46.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:07.53` | `order-tracking.mp4` (Original) | `00:00.00 → 00:07.53` | `/orders` header & **Refresh** | Click **Refresh** and scroll order card | Spinner feedback; 5-step tracker updates | "Live Order Tracking and Reorder let you manage every meal after checkout. Open My Orders from your Home dashboard or account menu. Click Refresh anytime to fetch the latest server status—the button shows a loading state while updating your five-stage tracker from Placed through Delivered." | Scroll to early test order |
| 2 | `00:07.53–00:18.00` | `order-tracking-part2.mp4` (Supplemental) | `00:00.00 → 00:10.47` | `/orders` **Cancel Order** | Click **Cancel Order** on eligible demo order | Order updates to `Order Cancelled` badge | "While an order is still in an eligible early stage, you can cancel it directly from the card." | Scroll to delivered demo order |
| 3 | `00:18.00–00:32.00` | `order-tracking-part2.mp4` (Supplemental) | `00:10.47 → 00:24.47` | `/orders` **Rate & Review** | Click **Rate & Review**, select stars & submit | Verified review saved on delivered order | "For delivered orders, you can submit a verified star rating and review for the restaurant and dishes," | Click Reorder |
| 4 | `00:32.00–00:46.00` | `order-tracking-part2.mp4` (Supplemental) | `00:24.47 → 00:38.47` | `/orders` **Reorder** → `CartDrawer` | Click **Reorder** on delivered order | Re-validates prices/guardrails and adds items to Cart | "or click Reorder to re-check current availability, prices, and your dietary guardrails before adding those items back to your cart." | Fade out |

---

## 6. Favorites & Availability Alerts
- **Original Source:** `frontend/public/videos/features/favorites.mp4` (`8.20s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/favorites-part2.mp4` (`31.80s`)
- **Final Assembled Duration:** `40.00s` (Original `00:00.00–00:08.20` + Supplemental `00:08.20–00:40.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:08.20` | `favorites.mp4` (Original) | `00:00.00 → 00:08.20` | `/restaurants/R001` → `/favorites` | Click **Favorite** on restaurant, navigate to `/favorites` | Restaurant saved; `/favorites` loads saved list | "Favorites and Availability Alerts keep your preferred restaurants and dishes organized in one place. While browsing any restaurant page, click Favorite to save the kitchen, or tap the heart icon on individual dishes." | Focus saved dishes grid |
| 2 | `00:08.20–00:24.00` | `favorites-part2.mp4` (Supplemental) | `00:00.00 → 00:15.80` | `/favorites` saved dishes | Scroll to saved dishes, click **Add** on a dish | Dish added to Cart; Cart count increments | "Later, open Favorites from your account menu to see your saved restaurants and dishes together. From this page, you can jump straight to a saved restaurant's menu, add a saved dish directly to your cart," | Focus remove & alert controls |
| 3 | `00:24.00–00:40.00` | `favorites-part2.mp4` (Supplemental) | `00:15.80 → 00:31.80` | `/favorites` Availability Alerts | Toggle availability alert / remove item | Alert preference updates cleanly | "remove items you no longer want, or manage availability alerts so you are notified when a closed favorite restaurant opens again." | Fade out |

---

## 7. Smart Notifications Center
- **Original Source:** `frontend/public/videos/features/notifications.mp4` (`5.77s`)
- **Supplemental Sources:** `notifications-part1.mp4` (`14.00s`), `notifications-part2.mp4` (`20.23s`)
- **Final Assembled Duration:** `40.00s` (Part 1 `00:00.00–00:14.00` + Original `00:14.00–00:19.77` + Part 2 `00:19.77–00:40.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:14.00` | `notifications-part1.mp4` (Supplemental) | `00:00.00 → 00:14.00` | Navbar bell & top-right toast | Click page (unlocks audio), safe demo order triggers polling alert | Unread badge increments; 30s top-right toast appears | "The Smart Notifications Center keeps you informed as you browse Twiggy Genie. Whenever you are signed in, the bell icon in the top header tracks your unread alerts for order updates, group dining activity, and restaurant availability. When a new notification arrives during polling, after your initial interaction with the page, a subtle chime plays and a temporary popup appears in the top-right corner for thirty seconds." | Click bell icon |
| 2 | `00:14.00–00:19.77` | `notifications.mp4` (Original) | `00:00.00 → 00:05.77` | Notification dropdown | Click Bell icon in top header | Dropdown opens showing unread notifications | "Click the bell icon anytime to open the dropdown list," | Continue inside open dropdown |
| 3 | `00:19.77–00:40.00` | `notifications-part2.mp4` (Supplemental) | `00:00.00 → 00:20.23` | Notification dropdown actions | Click an alert item (navigates to `/orders`), reopen & click **Mark all read** | Navigates to target page; unread badge clears | "click an alert to navigate directly to its page, or click Mark all read to clear your unread badge." | Fade out |

---

## 8. Sprout AI Dining Companion
- **Original Source:** `frontend/public/videos/features/sprout-ai.mp4` (`8.47s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/sprout-ai-part2.mp4` (`41.53s`)
- **Final Assembled Duration:** `50.00s` (Original `00:00.00–00:08.47` + Supplemental `00:08.47–00:50.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:08.47` | `sprout-ai.mp4` (Original) | `00:00.00 → 00:08.47` | Home → Sprout chat panel | Click bottom-right launcher; type `"Find vegetarian dishes under 300 in Bengaluru"` | Drawer opens; mic & Listen icons visible; query submitted | "Sprout is Twiggy Genie's AI dining companion, accessible on every page from the bottom-right launcher. Click the Sprout icon to open the chat panel. You can type in English or Hinglish, and the panel also provides microphone and Listen controls." | Continue onto completed response |
| 2 | `00:08.47–00:28.00` | `sprout-ai-part2.mp4` (Supplemental) | `00:00.00 → 00:19.53` | Sprout response & tool badges | Scroll response; hover tool badges (`search_restaurants` / `get_menu`) | Real catalogue dishes under ₹300 + tool trace badges shown | "Ask Sprout a real question—such as finding vegetarian dishes under three hundred rupees in Bengaluru. Sprout queries the live restaurant and dish catalogue through backend tools while applying your saved dietary, allergen, and budget guardrails on the server." | Ask navigation/cart command |
| 3 | `00:28.00–00:50.00` | `sprout-ai-part2.mp4` (Supplemental) | `00:19.53 → 00:41.53` | Sprout cart, navigation & history | Ask `"Add the first dish to my cart"` (shows `add_to_cart` badge + Cart badge increment), ask `"Open my orders"`, click **History** & **New Conversation** | Cart count updates; app navigates to `/orders`; history drawer & fresh chat open | "Tool activity badges show which actions ran, and you can also ask Sprout to navigate pages, add items to your cart, or start a new conversation anytime." | Fade out |

---

## 9. Smart Dining Hub
- **Original Source:** `frontend/public/videos/features/smart-dining-hub.mp4` (`8.93s`)
- **Supplemental Sources:** `smart-dining-hub-meal-actions.mp4` (`8.00s`), `smart-dining-hub-part2.mp4` (`37.07s`)
- **Final Assembled Duration:** `54.00s` (Original Part 1 `00:00.00–00:05.50` + Meal Actions `00:05.50–00:13.50` + Original Part 2 `00:13.50–00:16.93` + Part 2 `00:16.93–00:54.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:05.50` | `smart-dining-hub.mp4` (Original) | `00:00.00 → 00:05.50` | `/explore` Meal Planner | Click **Generate Meal Plan** | Generates Breakfast/Lunch/Snacks/Dinner within ₹500 | "The Smart Dining Hub brings five planning tools together under AI Hub in the top navigation bar. First, the Meal Planner generates an initial full-day plan from real catalogue dishes." | Demonstrate Cheaper option & Add to cart |
| 2 | `00:05.50–00:13.50` | `smart-dining-hub-meal-actions.mp4` (Supplemental) | `00:00.00 → 00:08.00` | `/explore` Meal Planner controls & slots | Enter Daily Budget (`₹500`), toggle Meal Slots, click **Generate Meal Plan**, then click **Cheaper option** and **Add to cart** on a slot | Plan regenerates for selected slots; cheaper dish swaps in; item added to Cart | "You can adjust your daily budget, select specific meal slots, generate an updated plan, swap in a cheaper option, and click Add to cart on any slot." | Switch to Fridge-to-Food |
| 3 | `00:13.50–00:16.93` | `smart-dining-hub.mp4` (Original) | `00:05.50 → 00:08.93` | `/explore` Fridge-to-Food | Click **Fridge-to-Food**, select `paneer`, click **Find Matching Dishes** | Matching paneer dishes render | "Second, Fridge-to-Food matches ingredients you select, like paneer or tomato," | Continue on Fridge-to-Food results |
| 4 | `00:16.93–00:26.00` | `smart-dining-hub-part2.mp4` (Supplemental) | `00:00.00 → 00:09.07` | `/explore` Fridge-to-Food → Food Moods | Scroll matching dishes, click **Food Moods** & select a mood | Mood-matched safe dishes load | "to compatible dishes. Third, Food Moods suggests profile-safe dishes tailored to your current craving." | Switch to Decision Arena |
| 5 | `00:26.00–00:40.00` | `smart-dining-hub-part2.mp4` (Supplemental) | `00:09.07 → 00:23.07` | `/explore` Decision Arena | Click **Decision Arena**, select 2 restaurants & compare | Side-by-side comparison table renders | "Fourth, Decision Arena compares two restaurants side by side across ratings, price, prep time, and safe dish counts." | Switch to Budget Optimizer |
| 6 | `00:40.00–00:54.00` | `smart-dining-hub-part2.mp4` (Supplemental) | `00:23.07 → 00:37.07` | `/explore` Budget Optimizer | Click **Budget Optimizer**, enter target budget & optimize | Optimal meal combinations within budget render | "Finally, Budget Optimizer builds meal combinations that maximize value within your chosen spending limit." | Fade out |

---

## 10. Group Dining & Shared Cart
- **Original Source:** `frontend/public/videos/features/group-dining.mp4` (`17.60s`)
- **Supplemental Sources:** `group-dining-guest.mp4` (`18.40s`), `group-dining-preview.mp4` (`22.00s`)
- **Final Assembled Duration:** `58.00s` (Original `00:00.00–00:17.60` + Guest `00:17.60–00:36.00` + Preview `00:36.00–00:58.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:10.00` | `group-dining.mp4` (Original) | `00:00.00 → 00:10.00` | `/restaurants/R001` → `/group/:shareCode` | Click **Start Group Order**, copy invite link | Group room opens with shareable link | "Group Dining and Shared Cart make ordering together straightforward across separate devices. From a restaurant page, click Start Group Order to open a dedicated group room with a shareable link. Copy and send that link to friends." | Cut to Guest browser |
| 2 | `00:10.00–00:17.60` | `group-dining.mp4` (Original) | `00:10.00 → 00:17.60` | `/group/:shareCode` Organizer view | Organizer adds item and scrolls shared cart | Organizer item & synced cart state visible | "Each person adds their own dishes from the menu, and every item is tagged with its owner's name so participants cannot modify another member's selections." | Show Guest browser session |
| 3 | `00:17.60–00:36.00` | `group-dining-guest.mp4` (Supplemental) | `00:00.00 → 00:18.40` | `/group/:shareCode` (Guest browser) | Guest enters `"Aarav Guest"`, clicks **Join**, adds dish, hovers organizer item (no edit/remove controls shown) | Guest joins without account; item tagged to guest; organizer item locked from guest edits | "When a participant opens the link in their own browser, they enter their name and click Join—no separate account needed. Both the organizer and guests see the shared cart synchronize with per-person subtotals." | Return to Organizer Lock & Preview |
| 4 | `00:36.00–00:58.00` | `group-dining-preview.mp4` (Supplemental) | `00:00.00 → 00:22.00` | Organizer Sync, Lock & Checkout Preview | Return to Organizer browser showing guest's new item in shared cart with owner tag & updated subtotal; click **Lock Group Order** & open Group Checkout Preview (stop before submit) | Guest item synced in organizer cart with ownership & subtotal; cart locks and checkout preview displays | "Once everyone is ready, the organizer locks the cart and opens the group checkout preview for final approval." | Fade out |

---

## 11. Guided Group Dining Poll & Compatibility
- **Original Source:** `frontend/public/videos/features/guided-group-poll.mp4` (`10.27s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/guided-group-poll-stages.mp4` (`51.73s`)
- **Final Assembled Duration:** `62.00s` (Original `00:00.00–00:10.27` + Supplemental `00:10.27–01:02.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:10.27` | `guided-group-poll.mp4` (Original) | `00:00.00 → 00:10.27` | `/group/:shareCode` → `1. Members` | Scroll to Guided Poll; Stage 1 (`1. Members`) | Shows joined group members | "When a group needs help deciding what to order, the Guided Group Dining Poll inside every Group Order room walks everyone through seven clear stages. In Stage One, Members, participants join the session." | Advance to Stage 2 |
| 2 | `00:10.27–00:22.00` | `guided-group-poll-stages.mp4` (Supplemental) | `00:00.00 → 00:11.73` | `2. Preferences` (5-step wizard) | Complete cuisines, diet, budget, spice, notes & submit | Preferences saved for participant | "In Stage Two, Preferences, each member completes a quick five-step check for cuisines, dietary mode, budget, spice level, and notes." | Advance to Stages 3 & 4 |
| 3 | `00:22.00–00:35.00` | `guided-group-poll-stages.mp4` (Supplemental) | `00:11.73 → 00:24.73` | `3. Discover Dishes` & `4. My Selections` | Browse compatible dishes, shortlist picks in My Selections | Personal dish selections saved | "Stage Three, Discover Dishes, surfaces compatible dishes, and Stage Four, My Selections, lets each member shortlist their favorites." | Advance to Stage 5 |
| 4 | `00:35.00–00:48.00` | `guided-group-poll-stages.mp4` (Supplemental) | `00:24.73 → 00:37.73` | `5. Group Analysis` | Open Group Analysis stage | Sprout taste compatibility & dietary overlap render | "In Stage Five, Group Analysis, Sprout calculates group taste compatibility and dietary overlap." | Advance to Stages 6 & 7 |
| 5 | `00:48.00–01:02.00` | `guided-group-poll-stages.mp4` (Supplemental) | `00:37.73 → 00:51.73` | `6. Final Decision` & `7. Shared Cart` | Organizer approves winning picks & adds to Shared Cart | Approved dishes appear inside Shared Cart | "Finally, in Stage Six, Final Decision, the organizer approves the winning selections, and Stage Seven adds those approved dishes straight into the Shared Cart." | Fade out |

---

## 12. Dietary Profile, Allergens & Addresses
- **Original Source:** `frontend/public/videos/features/profile-preferences.mp4` (`6.57s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/profile-preferences-part2.mp4` (`37.43s`)
- **Final Assembled Duration:** `44.00s` (Original `00:00.00–00:06.57` + Supplemental `00:06.57–00:44.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:06.57` | `profile-preferences.mp4` (Original) | `00:00.00 → 00:06.57` | `/profile` header & preferences | Page loads and scrolls preference cards | City, budget, diet cards, and allergen toggles visible | "Your Dietary Profile, Allergens, and Addresses page is where you configure your personal rules on Twiggy Genie. Open it from your account dropdown or the Manage Profile link on the Home dashboard." | Focus left preference form |
| 2 | `00:06.57–00:25.00` | `profile-preferences-part2.mp4` (Supplemental) | `00:00.00 → 00:18.43` | `/profile` preferences form | Change **Preferred city**, change **Default budget**, select **Dietary preference**, toggle an **Allergen** chip, and click **Save Preferences** | Updated preferences save and success confirmation banner appears | "On the left, choose your preferred city, default budget, dietary preference—Vegetarian, Jain, Eggetarian, or Non-Veg—and select any allergens to block, then click Save Preferences. Those settings are stored in your account and enforced by the backend across discovery, menus, and Sprout AI." | Focus right addresses panel |
| 3 | `00:25.00–00:44.00` | `profile-preferences-part2.mp4` (Supplemental) | `00:18.43 → 00:37.43` | `/profile` Delivery Addresses | Click **Add address**, fill label/line1/city + optional lat/lng, save | New address card appears in list | "On the right, you can add a new delivery address, with optional latitude and longitude coordinates for ETA calculations." | Fade out |

---

## 13. Food Passport & Achievements
- **Original Source:** `frontend/public/videos/features/food-passport.mp4` (`8.23s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/food-passport-part2.mp4` (`29.77s`)
- **Final Assembled Duration:** `38.00s` (Original `00:00.00–00:08.23` + Supplemental `00:08.23–00:38.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:08.23` | `food-passport.mp4` (Original) | `00:00.00 → 00:08.23` | `/passport` header & scroll | Open `/passport` and scroll top summary | Verified order count, cuisines, and cities stats visible | "Food Passport turns your real order history into a personal culinary milestone tracker. Open Food Passport from your Home dashboard or account dropdown." | Focus summary metric cards |
| 2 | `00:08.23–00:22.00` | `food-passport-part2.mp4` (Supplemental) | `00:00.00 → 00:13.77` | `/passport` summary metrics | Hover across total orders, cuisines explored, cities tasted | Highlights completed-order/cuisine/city totals | "The statistics displayed here are calculated from completed orders recorded in your account. At the top, you can review your total orders, cuisines explored, and cities tasted across the six supported cities." | Scroll slowly through badge grid |
| 3 | `00:22.00–00:38.00` | `food-passport-part2.mp4` (Supplemental) | `00:13.77 → 00:29.77` | `/passport` achievement badges | Scroll & hover unlocked and locked badge cards | Unlocked badges & locked milestone criteria clearly readable | "Below, the achievement grid shows badges you have already unlocked alongside locked milestones with their exact requirements, giving you a clear view of your dining journey." | Fade out |

---

## 14. Dining Savings & Spend Analytics
- **Original Source:** `frontend/public/videos/features/savings-analytics.mp4` (`8.67s`)
- **Supplemental Source:** `tools/feature-recording/supplemental-clips/savings-analytics-part2.mp4` (`31.33s`)
- **Final Assembled Duration:** `40.00s` (Original `00:00.00–00:08.67` + Supplemental `00:08.67–00:40.00`)

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:08.67` | `savings-analytics.mp4` (Original) | `00:00.00 → 00:08.67` | `/savings` header & scroll | Open `/savings` and scroll summary cards | Summary spend and order cards visible | "Dining Savings and Spend Analytics give you an honest breakdown of your food spending. Open Dining Savings from your account dropdown to view metrics calculated from your real, non-cancelled orders." | Focus summary metric cards |
| 2 | `00:08.67–00:25.00` | `savings-analytics-part2.mp4` (Supplemental) | `00:00.00 → 00:16.33` | `/savings` summary cards | Hover total spend, order count, average value, and ₹35 fee savings | Shows estimated delivery-fee savings on ₹499+ orders | "The summary cards show your total spend, order count, average order value, and estimated delivery-fee savings—representing the thirty-five-rupee delivery fee waived on qualifying orders of four hundred ninety-nine rupees or more." | Scroll to monthly spend chart |
| 3 | `00:25.00–00:40.00` | `savings-analytics-part2.mp4` (Supplemental) | `00:16.33 → 00:31.33` | `/savings` monthly chart & breakdown | Scroll & hover monthly spend bars and restaurant totals | Monthly spend bars & restaurant totals clearly readable | "Below, the monthly spending chart and restaurant breakdown help you spot trends and keep your dining budget on track." | Fade out |

---

## 15. Smart Dish Compare
- **Original Recording Source:** `frontend/public/videos/features/smart-dish-compare.mp4`
- **Final Assembled Video:** `frontend/public/videos/final/smart-dish-compare.mp4` (`1280×720`, 16:9, H.264)
- **Narration Audio:** `frontend/public/audio/features/smart-dish-compare.mp3`
- **Poster Image:** `frontend/public/videos/posters/smart-dish-compare.webp`

| Seg | Final Timestamps | Source File (Type) | Source In → Out | Visible Route / Section | Exact UI Action | Expected Screen Result | Exact Narration Spoken | Transition |
|---|---|---|---|---|---|---|---|---|
| 1 | `00:00.00–00:13.00` | `smart-dish-compare.mp4` (Recorded) | `00:00.00 → 00:13.00` | `/restaurants/R001` dish cards | Open R001 menu; click **Compare** on two veg dishes (`Idli Sambar`, `Medu Vada`) | Buttons flip from `Compare` to `✓ Added`; bottom-left floating basket appears showing count `2` without duplicates | "Smart Dish Compare lets you evaluate up to six dishes across different restaurants side by side before ordering. While browsing any menu, click the compact Compare button on a dish card—its state switches immediately to Added, and a floating comparison basket tracks your picks across pages while preventing duplicates." | Navigate to `/restaurants/R002` |
| 2 | `00:13.00–00:25.00` | `smart-dish-compare.mp4` (Recorded) | `00:13.00 → 00:25.00` | `/restaurants/R002` + floating basket | Add two dishes from R002 (`4` selected); expand Compare Basket; remove 1 dish via trash button | Basket updates from `4` to `3` across kitchens while keeping other picks intact | "Navigate to another restaurant to add dishes from a different kitchen, then expand the basket to review your list or remove any unwanted dish." | Click **Final Compare** |
| 3 | `00:25.00–00:39.00` | `smart-dish-compare.mp4` (Recorded) | `00:25.00 → 00:39.00` | `/compare` preparation screen | Inspect mandatory guardrails banner and `Previous Order Insights (Inferred / Unconfirmed)` | Active profile diet, allergens, budget, and order inference state clearly visible | "When ready, click Final Compare to open your comparison workspace. Here, Smart Dish Compare displays your mandatory dietary and allergen guardrails alongside previous delivered-order insights, clearly labeled as unconfirmed suggestions." | Highlight & choose optional preferences, then Skip & Continue |
| 4 | `00:39.00–00:49.00` | `smart-dish-compare.mp4` (Recorded) | `00:39.00 → 00:49.00` | `/compare` preferences form | Click an optional ingredient chip and taste chip, then click **Skip & Continue** | Both preference selection and Skip & Continue workflow demonstrated cleanly | "Select optional ingredient and taste preferences, or click Skip and Continue anytime without weakening safety checks." | Load Final Comparison Report |
| 5 | `00:49.00–01:00.00` | `smart-dish-compare.mp4` (Recorded) | `00:49.00 → 01:00.00` | `/compare` final report | Scroll through Recommendation Hero, `Category-Wise Breakdown`, and side-by-side dish cards | Real prices, Jain/diet badges, spice, allergen transparency, and evidence-backed or insufficient-data winners visible | "In the final report, Sprout compares real prices, dietary and Jain suitability, spice levels, and allergen transparency, declaring category winners only when catalogue evidence supports them." | Scroll to Add Recommended CTA |
| 6 | `01:00.00–01:07.00` | `smart-dish-compare.mp4` (Recorded) | `01:00.00 → 01:07.00` | `/compare` cart action | Click **Add Recommended to Cart** | Recommended dish added via validated cart API; success confirmation & cart count update cleanly | "Click Add Recommended to Cart to order safely using Twiggy Genie's validated cart." | Smooth hold & fade out |
