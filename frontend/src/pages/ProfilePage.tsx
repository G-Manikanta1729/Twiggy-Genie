import {
  Loader2,
  LogOut,
  MapPin,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Star,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Alert } from "../components/Alert";
import {
  AllergenSelector,
  CitySelect,
  DietSelector,
} from "../components/PreferenceSelectors";
import { useAuth } from "../context/useAuth";
import {
  ApiError,
  authApi,
  preferencesApi,
  type LearnedPreferencesResponse,
} from "../lib/api";
import { DIET_OPTIONS, type Address, type DietType, type User } from "../types/auth";

interface AddressFormState {
  label: string;
  line1: string;
  area: string;
  city: string;
  pincode: string;
  lat: string;
  lng: string;
  isDefault: boolean;
}

const emptyAddressForm = (city: string): AddressFormState => ({
  label: "",
  line1: "",
  area: "",
  city,
  pincode: "",
  lat: "",
  lng: "",
  isDefault: false,
});

function ProfilePreferencesForm({
  user,
  onUserUpdated,
}: {
  user: User;
  onUserUpdated: (user: User) => void;
}) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(String(user.budget));
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    variant: "success" | "error";
    message: string;
  } | null>(null);

  async function handleSaveProfile(event: FormEvent) {
    event.preventDefault();
    setProfileFeedback(null);

    const parsedBudget = Number(budget);
    if (name.trim().length < 2) {
      setProfileFeedback({
        variant: "error",
        message: "Name must be at least 2 characters long.",
      });
      return;
    }
    if (!Number.isInteger(parsedBudget) || parsedBudget < 50 || parsedBudget > 50000) {
      setProfileFeedback({
        variant: "error",
        message: "Budget must be a whole number between ₹50 and ₹50,000.",
      });
      return;
    }

    setSavingProfile(true);
    try {
      const result = await authApi.updateProfile({
        name: name.trim(),
        city,
        diet,
        allergens,
        budget: parsedBudget,
      });
      onUserUpdated(result.user);
      setProfileFeedback({
        variant: "success",
        message: "Your dining profile and safety preferences have been saved.",
      });
    } catch (err) {
      setProfileFeedback({
        variant: "error",
        message:
          err instanceof ApiError
            ? err.message
            : "Could not save profile changes.",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  return (
    <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card sm:p-8 lg:col-span-7">
      <div className="mb-6 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink-950">
            Dining Preferences & Safety
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            Sprout enforces these settings strictly on every recommendation and
            order.
          </p>
        </div>
        <ShieldCheck className="h-5 w-5 shrink-0 text-sprout-600" />
      </div>

      {profileFeedback && (
        <div className="mb-5">
          <Alert
            variant={profileFeedback.variant}
            message={profileFeedback.message}
            onDismiss={() => setProfileFeedback(null)}
          />
        </div>
      )}

      <form onSubmit={handleSaveProfile} className="space-y-5">
        <div>
          <label
            htmlFor="prof-name"
            className="mb-1.5 block text-sm font-medium text-ink-900"
          >
            Full name
          </label>
          <input
            id="prof-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-surface-border bg-white px-4 py-2.5 text-sm text-ink-950 outline-none focus:border-sprout-500 focus:ring-2 focus:ring-sprout-500/20"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="prof-city"
              className="mb-1.5 block text-sm font-medium text-ink-900"
            >
              Preferred city
            </label>
            <CitySelect id="prof-city" value={city} onChange={setCity} />
          </div>

          <div>
            <label
              htmlFor="prof-budget"
              className="mb-1.5 block text-sm font-medium text-ink-900"
            >
              Default budget (₹)
            </label>
            <div className="relative">
              <Wallet className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <input
                id="prof-budget"
                type="number"
                min={50}
                max={50000}
                step={50}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="w-full rounded-xl border border-surface-border bg-white py-2.5 pr-4 pl-10 text-sm font-medium text-ink-950 outline-none focus:border-sprout-500 focus:ring-2 focus:ring-sprout-500/20"
              />
            </div>
          </div>
        </div>

        <div>
          <span className="mb-2 block text-sm font-medium text-ink-900">
            Dietary preference
          </span>
          <DietSelector value={diet} onChange={setDiet} />
        </div>

        <div>
          <span className="mb-2 block text-sm font-medium text-ink-900">
            Allergens to strictly avoid
          </span>
          <AllergenSelector selected={allergens} onChange={setAllergens} />
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-surface-border pt-4">
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-2 rounded-xl bg-sprout-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sprout-700 disabled:opacity-65"
          >
            {savingProfile ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="h-4 w-4" />
                Save preferences
              </>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}

export function ProfilePage() {
  const { user, addresses, setUser, setAddresses, logout } = useAuth();
  const navigate = useNavigate();

  // Address form state
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addressForm, setAddressForm] = useState<AddressFormState>(() =>
    emptyAddressForm(user?.city ?? "Bengaluru"),
  );
  const [savingAddress, setSavingAddress] = useState(false);
  const [busyAddressId, setBusyAddressId] = useState<string | null>(null);
  const [learnedPrefs, setLearnedPrefs] =
    useState<LearnedPreferencesResponse | null>(null);
  const [resettingLearned, setResettingLearned] = useState(false);

  useEffect(() => {
    let cancelled = false;
    preferencesApi
      .getLearned()
      .then((res) => {
        if (!cancelled) setLearnedPrefs(res.learned);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const [addressFeedback, setAddressFeedback] = useState<{
    variant: "success" | "error";
    message: string;
  } | null>(null);

  if (!user) return null;

  const dietMeta = DIET_OPTIONS.find((d) => d.value === user.diet);

  function openNewAddressForm() {
    setEditingAddressId(null);
    setAddressForm(emptyAddressForm(user?.city ?? "Bengaluru"));
    setAddressFeedback(null);
    setShowAddressForm(true);
  }

  function openEditAddressForm(addr: Address) {
    setEditingAddressId(addr.id);
    setAddressForm({
      label: addr.label,
      line1: addr.line1,
      area: addr.area ?? "",
      city: addr.city,
      pincode: addr.pincode ?? "",
      lat: addr.lat !== null ? String(addr.lat) : "",
      lng: addr.lng !== null ? String(addr.lng) : "",
      isDefault: addr.isDefault,
    });
    setAddressFeedback(null);
    setShowAddressForm(true);
  }

  async function handleSaveAddress(event: FormEvent) {
    event.preventDefault();
    setAddressFeedback(null);

    if (!addressForm.label.trim() || addressForm.line1.trim().length < 5) {
      setAddressFeedback({
        variant: "error",
        message: "Please provide a label and a complete street address.",
      });
      return;
    }

    const latVal = addressForm.lat.trim() ? Number(addressForm.lat) : null;
    const lngVal = addressForm.lng.trim() ? Number(addressForm.lng) : null;
    if (
      (latVal !== null && (!Number.isFinite(latVal) || latVal < -90 || latVal > 90)) ||
      (lngVal !== null && (!Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180))
    ) {
      setAddressFeedback({
        variant: "error",
        message: "Latitude must be between -90 and 90, and longitude between -180 and 180.",
      });
      return;
    }

    const payload = {
      label: addressForm.label.trim(),
      line1: addressForm.line1.trim(),
      area: addressForm.area.trim() || null,
      city: addressForm.city,
      pincode: addressForm.pincode.trim() || null,
      lat: latVal,
      lng: lngVal,
      isDefault: addressForm.isDefault,
    };

    setSavingAddress(true);
    try {
      if (editingAddressId) {
        await authApi.updateAddress(editingAddressId, payload);
      } else {
        await authApi.createAddress(payload);
      }
      const refreshed = await authApi.listAddresses();
      setAddresses(refreshed.addresses);
      setShowAddressForm(false);
      setEditingAddressId(null);
      setAddressFeedback({
        variant: "success",
        message: editingAddressId
          ? "Address updated."
          : "New delivery address added.",
      });
    } catch (err) {
      setAddressFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Could not save address.",
      });
    } finally {
      setSavingAddress(false);
    }
  }

  async function handleSetDefault(addressId: string) {
    setBusyAddressId(addressId);
    setAddressFeedback(null);
    try {
      await authApi.updateAddress(addressId, { isDefault: true });
      const refreshed = await authApi.listAddresses();
      setAddresses(refreshed.addresses);
      setAddressFeedback({
        variant: "success",
        message: "Default delivery address updated.",
      });
    } catch (err) {
      setAddressFeedback({
        variant: "error",
        message:
          err instanceof ApiError
            ? err.message
            : "Could not update default address.",
      });
    } finally {
      setBusyAddressId(null);
    }
  }

  async function handleDeleteAddress(addressId: string) {
    setBusyAddressId(addressId);
    setAddressFeedback(null);
    try {
      await authApi.deleteAddress(addressId);
      const refreshed = await authApi.listAddresses();
      setAddresses(refreshed.addresses);
      setAddressFeedback({
        variant: "success",
        message: "Delivery address removed.",
      });
    } catch (err) {
      setAddressFeedback({
        variant: "error",
        message:
          err instanceof ApiError
            ? err.message
            : "Could not delete address.",
      });
    } finally {
      setBusyAddressId(null);
    }
  }

  async function handleSignOut() {
    await logout();
    navigate("/login");
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:py-10">
      {/* Header Banner */}
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card sm:flex-row sm:items-center sm:p-8">
        <div className="flex items-center gap-4">
          <div
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sprout-600 to-sky-dome-600 font-display text-xl font-extrabold text-white shadow-sm"
          >
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink-950">
              {user.name}
            </h1>
            <p className="text-sm text-ink-500">{user.email}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-sprout-50 px-2.5 py-0.5 text-xs font-semibold text-sprout-700 ring-1 ring-sprout-200">
                {dietMeta?.label ?? user.diet}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-dome-50 px-2.5 py-0.5 text-xs font-semibold text-sky-dome-600 ring-1 ring-sky-dome-200">
                <MapPin className="h-3 w-3" />
                {user.city}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-ink-700">
                <Wallet className="h-3 w-3" />₹{user.budget.toLocaleString("en-IN")}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSignOut}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-surface-border bg-white px-4 py-2.5 text-sm font-semibold text-ink-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
        >
          <LogOut className="h-4 w-4" />
          Sign out all sessions
        </button>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <ProfilePreferencesForm
          key={user.id}
          user={user}
          onUserUpdated={setUser}
        />

        {/* Saved Addresses */}
        <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card sm:p-8 lg:col-span-5">
          <div className="mb-5 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold text-ink-950">
                Delivery Addresses
              </h2>
              <p className="mt-1 text-xs text-ink-500">
                Add optional coordinates for accurate ETA calculation.
              </p>
            </div>
            {!showAddressForm && (
              <button
                type="button"
                onClick={openNewAddressForm}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sprout-50 px-3 py-2 text-xs font-semibold text-sprout-700 ring-1 ring-sprout-200 transition hover:bg-sprout-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Add address
              </button>
            )}
          </div>

          {addressFeedback && (
            <div className="mb-4">
              <Alert
                variant={addressFeedback.variant}
                message={addressFeedback.message}
                onDismiss={() => setAddressFeedback(null)}
              />
            </div>
          )}

          {showAddressForm && (
            <form
              onSubmit={handleSaveAddress}
              className="mb-5 space-y-3 rounded-2xl border border-sprout-200 bg-sprout-50/40 p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink-950">
                  {editingAddressId ? "Edit address" : "New delivery address"}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddressForm(false)}
                  aria-label="Cancel address form"
                  className="rounded-md p-1 text-ink-400 hover:bg-white hover:text-ink-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Label (Home, Work)"
                  required
                  value={addressForm.label}
                  onChange={(e) =>
                    setAddressForm((s) => ({ ...s, label: e.target.value }))
                  }
                  className="rounded-xl border border-surface-border bg-white px-3 py-2 text-sm outline-none focus:border-sprout-500"
                />
                <input
                  type="text"
                  placeholder="Pincode (6 digits)"
                  value={addressForm.pincode}
                  onChange={(e) =>
                    setAddressForm((s) => ({ ...s, pincode: e.target.value }))
                  }
                  className="rounded-xl border border-surface-border bg-white px-3 py-2 text-sm outline-none focus:border-sprout-500"
                />
              </div>

              <input
                type="text"
                placeholder="Flat / Street address"
                required
                value={addressForm.line1}
                onChange={(e) =>
                  setAddressForm((s) => ({ ...s, line1: e.target.value }))
                }
                className="w-full rounded-xl border border-surface-border bg-white px-3 py-2 text-sm outline-none focus:border-sprout-500"
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Area / Landmark"
                  value={addressForm.area}
                  onChange={(e) =>
                    setAddressForm((s) => ({ ...s, area: e.target.value }))
                  }
                  className="rounded-xl border border-surface-border bg-white px-3 py-2 text-sm outline-none focus:border-sprout-500"
                />
                <CitySelect
                  id="addr-city"
                  value={addressForm.city}
                  onChange={(val) =>
                    setAddressForm((s) => ({ ...s, city: val }))
                  }
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="number"
                  step="any"
                  placeholder="Latitude (optional)"
                  value={addressForm.lat}
                  onChange={(e) =>
                    setAddressForm((s) => ({ ...s, lat: e.target.value }))
                  }
                  className="rounded-xl border border-surface-border bg-white px-3 py-2 text-sm outline-none focus:border-sprout-500"
                />
                <input
                  type="number"
                  step="any"
                  placeholder="Longitude (optional)"
                  value={addressForm.lng}
                  onChange={(e) =>
                    setAddressForm((s) => ({ ...s, lng: e.target.value }))
                  }
                  className="rounded-xl border border-surface-border bg-white px-3 py-2 text-sm outline-none focus:border-sprout-500"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-ink-700">
                <input
                  type="checkbox"
                  checked={addressForm.isDefault}
                  onChange={(e) =>
                    setAddressForm((s) => ({ ...s, isDefault: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-sprout-600 focus:ring-sprout-500"
                />
                Set as default delivery address
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAddressForm(false)}
                  className="rounded-xl border border-surface-border bg-white px-3 py-2 text-xs font-semibold text-ink-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAddress}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sprout-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
                >
                  {savingAddress && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save address
                </button>
              </div>
            </form>
          )}

          {addresses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-surface-border bg-surface-canvas p-6 text-center">
              <MapPin className="mx-auto h-7 w-7 text-ink-400" />
              <p className="mt-2 text-sm font-semibold text-ink-900">
                No saved addresses yet
              </p>
              <p className="mt-1 text-xs text-ink-500">
                Add your home or work address for faster checkout and ETA
                estimates.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {addresses.map((addr) => {
                const isBusy = busyAddressId === addr.id;
                return (
                  <li
                    key={addr.id}
                    className={`rounded-2xl border p-4 transition ${
                      addr.isDefault
                        ? "border-sprout-300 bg-sprout-50/40"
                        : "border-surface-border bg-surface-canvas/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-ink-950">
                            {addr.label}
                          </span>
                          {addr.isDefault && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sprout-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                              <Star className="h-2.5 w-2.5 fill-current" />
                              Default
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-ink-700">
                          {addr.line1}
                          {addr.area ? `, ${addr.area}` : ""}
                        </p>
                        <p className="text-xs text-ink-500">
                          {addr.city}
                          {addr.pincode ? ` – ${addr.pincode}` : ""}
                        </p>
                        {addr.lat !== null && addr.lng !== null && (
                          <p className="mt-1 text-[11px] font-medium text-sky-dome-600">
                            GPS: {addr.lat.toFixed(4)}, {addr.lng.toFixed(4)}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditAddressForm(addr)}
                          aria-label={`Edit ${addr.label}`}
                          className="rounded-lg p-1.5 text-ink-500 transition hover:bg-white hover:text-ink-900"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteAddress(addr.id)}
                          aria-label={`Delete ${addr.label}`}
                          className="rounded-lg p-1.5 text-ink-500 transition hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {!addr.isDefault && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSetDefault(addr.id)}
                        className="mt-2.5 text-xs font-semibold text-sprout-700 transition hover:underline disabled:opacity-50"
                      >
                        {isBusy ? "Updating..." : "Set as default"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Learned Food Preferences (Transparent & Separate from Explicit Guardrails) */}
      {learnedPrefs && (
        <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-ink-950">
                Learned Food Preferences
              </h2>
              <p className="text-xs text-ink-500">
                {learnedPrefs.explicitGuardrails.note}
              </p>
            </div>
            <button
              type="button"
              disabled={resettingLearned}
              onClick={async () => {
                setResettingLearned(true);
                try {
                  await preferencesApi.resetLearned();
                  const refreshed = await preferencesApi.getLearned();
                  setLearnedPrefs(refreshed.learned);
                } finally {
                  setResettingLearned(false);
                }
              }}
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
            >
              {resettingLearned ? "Resetting..." : "Reset Learned Feedback"}
            </button>
          </div>

          <div className="mt-4 grid gap-4 text-xs sm:grid-cols-3">
            <div className="rounded-2xl border border-surface-border bg-surface-canvas p-4">
              <p className="font-bold text-ink-950">Inferred Cuisines</p>
              <p className="mt-1 text-ink-600">
                {learnedPrefs.inferredFavoriteCuisines.length > 0
                  ? learnedPrefs.inferredFavoriteCuisines
                      .map((c) => c.cuisine)
                      .join(", ")
                  : "Not enough history yet"}
              </p>
            </div>
            <div className="rounded-2xl border border-surface-border bg-surface-canvas p-4">
              <p className="font-bold text-ink-950">Liked Dishes</p>
              <p className="mt-1 text-ink-600">
                {learnedPrefs.likedDishes.length > 0
                  ? learnedPrefs.likedDishes.map((d) => d.dishName).join(", ")
                  : "No explicit likes recorded"}
              </p>
            </div>
            <div className="rounded-2xl border border-surface-border bg-surface-canvas p-4">
              <p className="font-bold text-ink-950">Inferred Spice Avg</p>
              <p className="mt-1 text-ink-600">
                {learnedPrefs.inferredSpicePreference !== null
                  ? `${learnedPrefs.inferredSpicePreference}/5`
                  : "Unavailable"}
              </p>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
