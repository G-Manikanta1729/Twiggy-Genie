export type ShowcaseCategoryId =
  | "discover"
  | "ordering"
  | "ai"
  | "group"
  | "insights";

export type RecordingStatus = "recorded" | "unavailable";

export interface FeatureShowcaseItem {
  id: string;
  categoryId: ShowcaseCategoryId;
  title: string;
  description: string;
  route: string;
  video: string;
  audio: string;
  poster: string;
  requiresAuth: boolean;
  recordingStatus: RecordingStatus;
}

export interface FeatureShowcaseCategory {
  id: ShowcaseCategoryId;
  label: string;
}

export const FEATURE_SHOWCASE_CATEGORIES: FeatureShowcaseCategory[] = [
  { id: "discover", label: "Discover & Explore" },
  { id: "ordering", label: "Cart & Ordering" },
  { id: "ai", label: "Sprout AI & Smart Dining" },
  { id: "group", label: "Group Dining" },
  { id: "insights", label: "Personalization & Insights" },
];

export const FEATURE_SHOWCASE_ITEMS: FeatureShowcaseItem[] = [
  // Category A — Discover & Explore
  {
    id: "restaurant-discovery",
    categoryId: "discover",
    title: "Restaurant Discovery & Smart Filtering",
    description:
      "Search across 120 kitchens in 6 cities and filter by cuisine, open status, rating, and your saved dietary profile.",
    route: "/restaurants",
    video: "/videos/final/restaurant-discovery.mp4",
    audio: "/audio/features/restaurant-discovery.mp3",
    poster: "/videos/posters/restaurant-discovery.webp",
    requiresAuth: false,
    recordingStatus: "recorded",
  },
  {
    id: "restaurant-map",
    categoryId: "discover",
    title: "Interactive Restaurant Map",
    description:
      "Switch to the interactive map view to browse nearby restaurant locations, ratings, and open hours visually.",
    route: "/restaurants?view=map",
    video: "/videos/final/restaurant-map.mp4",
    audio: "/audio/features/restaurant-map.mp3",
    poster: "/videos/posters/restaurant-map.webp",
    requiresAuth: false,
    recordingStatus: "recorded",
  },
  {
    id: "restaurant-details",
    categoryId: "discover",
    title: "Menu Exploration & Allergen Transparency",
    description:
      "Inspect dish-level dietary tags, Jain-friendly indicators, spice levels, and declared allergen details before adding to your cart.",
    route: "/restaurants/R001",
    video: "/videos/final/restaurant-details.mp4",
    audio: "/audio/features/restaurant-details.mp3",
    poster: "/videos/posters/restaurant-details.webp",
    requiresAuth: false,
    recordingStatus: "recorded",
  },
  {
    id: "smart-dish-compare",
    categoryId: "discover",
    title: "Smart Dish Compare",
    description:
      "Compare up to six dishes from different restaurants in one place. Explore their prices, available ingredient information, taste preferences, spice levels, dietary compatibility, allergen safety, and budget suitability through an intelligent comparison report. Get evidence-based recommendations and add a suitable dish to your cart.",
    route: "/compare",
    video: "/videos/final/smart-dish-compare.mp4",
    audio: "/audio/features/smart-dish-compare.mp3",
    poster: "/videos/posters/smart-dish-compare.webp",
    requiresAuth: false,
    recordingStatus: "recorded",
  },

  // Category B — Cart & Ordering
  {
    id: "cart-ordering",
    categoryId: "ordering",
    title: "Smart Cart & Order Preview",
    description:
      "Adjust dish quantities in the slide-over cart and generate a verified order preview with delivery ETA and budget checks.",
    route: "/restaurants/R001",
    video: "/videos/final/cart-ordering.mp4",
    audio: "/audio/features/cart-ordering.mp3",
    poster: "/videos/posters/cart-ordering.webp",
    requiresAuth: true,
    recordingStatus: "recorded",
  },
  {
    id: "order-tracking",
    categoryId: "ordering",
    title: "Live Order Tracking & Reorder",
    description:
      "Follow your order lifecycle from placement to delivery, refresh status updates, submit verified reviews, or reorder past meals.",
    route: "/orders",
    video: "/videos/final/order-tracking.mp4",
    audio: "/audio/features/order-tracking.mp3",
    poster: "/videos/posters/order-tracking.webp",
    requiresAuth: true,
    recordingStatus: "recorded",
  },
  {
    id: "favorites",
    categoryId: "ordering",
    title: "Favorites & Availability Alerts",
    description:
      "Save preferred restaurants and dishes in one place and manage availability notifications when kitchens reopen.",
    route: "/favorites",
    video: "/videos/final/favorites.mp4",
    audio: "/audio/features/favorites.mp3",
    poster: "/videos/posters/favorites.webp",
    requiresAuth: true,
    recordingStatus: "recorded",
  },
  {
    id: "notifications",
    categoryId: "ordering",
    title: "Smart Notifications Center",
    description:
      "Receive timely order updates, group dining invites, and availability alerts in the notification center with unread tracking.",
    route: "/orders",
    video: "/videos/final/notifications.mp4",
    audio: "/audio/features/notifications.mp3",
    poster: "/videos/posters/notifications.webp",
    requiresAuth: true,
    recordingStatus: "recorded",
  },

  // Category C — Sprout AI & Smart Dining
  {
    id: "sprout-ai",
    categoryId: "ai",
    title: "Sprout AI Dining Companion",
    description:
      "Chat with Sprout in English or Hinglish to search dishes, manage your cart, navigate pages, and preview orders using real backend tools.",
    route: "/explore",
    video: "/videos/final/sprout-ai.mp4",
    audio: "/audio/features/sprout-ai.mp3",
    poster: "/videos/posters/sprout-ai.webp",
    requiresAuth: false,
    recordingStatus: "recorded",
  },
  {
    id: "smart-dining-hub",
    categoryId: "ai",
    title: "Smart Dining Hub",
    description:
      "Plan daily meals within a budget, match dishes to fridge ingredients, explore food moods, compare kitchens, and optimize combos.",
    route: "/explore",
    video: "/videos/final/smart-dining-hub.mp4",
    audio: "/audio/features/smart-dining-hub.mp3",
    poster: "/videos/posters/smart-dining-hub.webp",
    requiresAuth: false,
    recordingStatus: "recorded",
  },

  // Category D — Group Dining
  {
    id: "group-dining",
    categoryId: "group",
    title: "Group Dining & Shared Cart",
    description:
      "Start a group order, share an invite link, and let friends add their own dishes to a synchronized shared cart.",
    route: "/restaurants?group=start",
    video: "/videos/final/group-dining.mp4",
    audio: "/audio/features/group-dining.mp3",
    poster: "/videos/posters/group-dining.webp",
    requiresAuth: false,
    recordingStatus: "recorded",
  },
  {
    id: "guided-group-poll",
    categoryId: "group",
    title: "Guided Group Dining Poll & Compatibility",
    description:
      "Collect everyone's dietary needs and spice preferences in a guided poll to see group taste compatibility before ordering.",
    route: "/restaurants?group=start",
    video: "/videos/final/guided-group-poll.mp4",
    audio: "/audio/features/guided-group-poll.mp3",
    poster: "/videos/posters/guided-group-poll.webp",
    requiresAuth: false,
    recordingStatus: "recorded",
  },

  // Category E — Personalization & Insights
  {
    id: "profile-preferences",
    categoryId: "insights",
    title: "Dietary Profile, Allergens & Addresses",
    description:
      "Configure your dietary mode, allergen shield, city, budget limit, and saved delivery addresses in one place.",
    route: "/profile",
    video: "/videos/final/profile-preferences.mp4",
    audio: "/audio/features/profile-preferences.mp3",
    poster: "/videos/posters/profile-preferences.webp",
    requiresAuth: true,
    recordingStatus: "recorded",
  },
  {
    id: "food-passport",
    categoryId: "insights",
    title: "Food Passport & Achievements",
    description:
      "Track cuisines explored, cities tasted, and milestone badges earned from your completed orders.",
    route: "/passport",
    video: "/videos/final/food-passport.mp4",
    audio: "/audio/features/food-passport.mp3",
    poster: "/videos/posters/food-passport.webp",
    requiresAuth: true,
    recordingStatus: "recorded",
  },
  {
    id: "savings-analytics",
    categoryId: "insights",
    title: "Dining Savings & Spend Analytics",
    description:
      "Review your monthly food spending, delivery fee savings, and order breakdown across restaurants.",
    route: "/savings",
    video: "/videos/final/savings-analytics.mp4",
    audio: "/audio/features/savings-analytics.mp3",
    poster: "/videos/posters/savings-analytics.webp",
    requiresAuth: true,
    recordingStatus: "recorded",
  },
];
