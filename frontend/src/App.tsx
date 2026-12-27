import { useCallback, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { CartDrawer } from "./components/CartDrawer";
import { DishCompareBasket } from "./components/DishCompareBasket";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { DishCompareProvider } from "./context/DishCompareContext";
import { DishComparePage } from "./pages/DishComparePage";
import { FavoritesPage } from "./pages/FavoritesPage";
import { FoodPassportPage } from "./pages/FoodPassportPage";
import { SavingsPage } from "./pages/SavingsPage";
import { FloatingSprout } from "./components/FloatingSprout";
import { Navbar } from "./components/Navbar";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { SproutWelcome } from "./components/SproutWelcome";
import { useAuth } from "./context/useAuth";
import { AuthProvider } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";
import { IntelligenceProvider } from "./context/IntelligenceContext";
import { ThemeProvider } from "./context/ThemeContext";
import { GroupOrderPage } from "./pages/GroupOrderPage";
import { HomePage } from "./pages/HomePage";
import { IntelligenceHubPage } from "./pages/IntelligenceHubPage";
import { LoginPage } from "./pages/LoginPage";
import { OrdersPage } from "./pages/OrdersPage";
import { ProfilePage } from "./pages/ProfilePage";
import { RegisterPage } from "./pages/RegisterPage";
import { RestaurantDetailPage } from "./pages/RestaurantDetailPage";
import { RestaurantsPage } from "./pages/RestaurantsPage";

const INTRO_SEEN_KEY = "twiggy_genie_sprout_intro_seen";

function hasSeenIntro(): boolean {
  try {
    return localStorage.getItem(INTRO_SEEN_KEY) === "true";
  } catch {
    return false;
  }
}

function SproutLauncherSlot({ showIntro }: { showIntro: boolean }) {
  const { user } = useAuth();
  if (showIntro) return null;
  return <FloatingSprout key={user?.id ?? "anon"} />;
}

export function App() {
  const [showIntro, setShowIntro] = useState<boolean>(() => !hasSeenIntro());

  const handleCompleteIntro = useCallback(() => {
    try {
      localStorage.setItem(INTRO_SEEN_KEY, "true");
    } catch {
      // Ignore storage access errors in restricted modes
    }
    setShowIntro(false);
  }, []);

  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
        <CartProvider>
          <DishCompareProvider>
          <IntelligenceProvider>
            <div className="min-h-screen pb-20 sprout-gradient-bg text-ink-900 md:pb-0">
            {showIntro && <SproutWelcome onComplete={handleCompleteIntro} />}
            <Navbar />
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/restaurants" element={<RestaurantsPage />} />
              <Route path="/restaurants/:id" element={<RestaurantDetailPage />} />
              <Route path="/explore" element={<IntelligenceHubPage />} />
              <Route path="/compare" element={<DishComparePage />} />
              <Route path="/group/:shareCode" element={<GroupOrderPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route
                path="/orders"
                element={
                  <ProtectedRoute>
                    <OrdersPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/passport"
                element={
                  <ProtectedRoute>
                    <FoodPassportPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/favorites"
                element={
                  <ProtectedRoute>
                    <FavoritesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/savings"
                element={
                  <ProtectedRoute>
                    <SavingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <CartDrawer />
            <DishCompareBasket />
            <MobileBottomNav />
            <SproutLauncherSlot showIntro={showIntro} />
            </div>
          </IntelligenceProvider>
          </DishCompareProvider>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
