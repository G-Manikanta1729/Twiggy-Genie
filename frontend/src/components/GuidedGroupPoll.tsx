import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  groupOrderApi,
  guidedPollApi,
  type GuidedPollDishItem,
  type GuidedPollStateResponse,
} from "../lib/api";
import { resolveDishImage } from "../utils/imageResolver";
import { Alert } from "./Alert";
import { SmartImage } from "./SmartImage";

const CUISINE_OPTIONS = [
  "South Indian",
  "North Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
];

const DIET_CHOICES: Array<{
  value: "veg" | "jain" | "eggetarian" | "nonveg";
  label: string;
}> = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-Vegetarian" },
];

type PollStageId =
  | "members"
  | "preferences"
  | "discover"
  | "selections"
  | "analysis"
  | "decision"
  | "cart";

const STAGES: Array<{ id: PollStageId; label: string }> = [
  { id: "members", label: "1. Members" },
  { id: "preferences", label: "2. Preferences" },
  { id: "discover", label: "3. Discover Dishes" },
  { id: "selections", label: "4. My Selections" },
  { id: "analysis", label: "5. Group Analysis" },
  { id: "decision", label: "6. Final Decision" },
  { id: "cart", label: "7. Shared Cart" },
];

interface GuidedGroupPollProps {
  shareCode: string;
  isOrganizer: boolean;
  hasJoined: boolean;
  participantToken?: string;
  onCartUpdated: () => Promise<void>;
  onReviewCartClick: () => void;
}

export function GuidedGroupPoll({
  shareCode,
  isOrganizer,
  hasJoined,
  participantToken,
  onCartUpdated,
  onReviewCartClick,
}: GuidedGroupPollProps) {
  const [state, setState] = useState<GuidedPollStateResponse | null>(null);
  const [stage, setStage] = useState<PollStageId>("members");
  const [initialLoading, setInitialLoading] = useState(hasJoined);
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Guided 5-step Preferences state
  const [prefStep, setPrefStep] = useState(1);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">(
    "veg",
  );
  const [budget, setBudget] = useState("400");
  const [spice, setSpice] = useState(3);
  const [notes, setNotes] = useState("");

  // Dish Discovery state
  const [dishes, setDishes] = useState<GuidedPollDishItem[]>([]);
  const [loadingDishes, setLoadingDishes] = useState(false);
  const [dishSearch, setDishSearch] = useState("");
  const [dishCuisineFilter, setDishCuisineFilter] = useState("");
  const [confirmReopen, setConfirmReopen] = useState(false);

  const selectionQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const startingPollRef = useRef(false);
  const stateVersionRef = useRef(0);
  const hydratedPollKeyRef = useRef<string | null>(null);
  const stateRef = useRef<GuidedPollStateResponse | null>(null);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const pollId = state?.poll?.id ?? null;

  const loadState = useCallback(
    async (
      surfaceError = false,
      manualSync = false,
    ): Promise<GuidedPollStateResponse | null> => {
      if (!hasJoined) {
        setInitialLoading(false);
        return null;
      }
      // Do not overwrite pending local selection mutations during automatic background polling
      if (!manualSync && selectionQueueRef.current.size > 0) {
        return stateRef.current;
      }
      const reqVersion = ++stateVersionRef.current;
      try {
        const res = await guidedPollApi.getState(shareCode, participantToken);
        // Discard stale responses superseded by a newer mutation or sync
        if (reqVersion < stateVersionRef.current) {
          return stateRef.current;
        }
        setState(res);
        setError((prev) =>
          prev && prev.includes("load group dining poll") ? null : prev,
        );

        const hydrationKey = res.poll
          ? `${res.poll.id}:${res.caller.participantId}`
          : null;
        if (hydrationKey && hydratedPollKeyRef.current !== hydrationKey) {
          hydratedPollKeyRef.current = hydrationKey;
          if (res.myPreferences) {
            setCuisines(res.myPreferences.preferredCuisines);
            if (res.myPreferences.preferredDiet) {
              setDiet(res.myPreferences.preferredDiet);
            }
            if (res.myPreferences.preferredBudget) {
              setBudget(String(res.myPreferences.preferredBudget));
            }
            if (res.myPreferences.preferredSpice) {
              setSpice(res.myPreferences.preferredSpice);
            }
            if (res.myPreferences.additionalNotes) {
              setNotes(res.myPreferences.additionalNotes);
            }
            const savedStep = res.myPreferences.preferencesStep;
            if (typeof savedStep === "number" && savedStep >= 1 && savedStep <= 5) {
              setPrefStep(savedStep);
            }
          }
          if (res.poll?.allSelectionsAddedToCart) {
            setStage("cart");
          } else if (res.poll?.status === "FINALIZED") {
            setStage("decision");
          }
        } else if (res.poll?.allSelectionsAddedToCart) {
          setStage("cart");
        } else if (res.poll?.status === "FINALIZED") {
          setStage((prev) => (prev === "cart" ? "cart" : "decision"));
        }
        return res;
      } catch (err) {
        const isPreJoinUnauth =
          err instanceof ApiError && err.status === 401 && !hasJoined;
        if (!isPreJoinUnauth && (surfaceError || hasJoined)) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not load group dining poll. Click Sync to retry.",
          );
        }
        return null;
      } finally {
        setInitialLoading(false);
      }
    },
    [shareCode, hasJoined, participantToken],
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadState();
    }, 0);
    const interval = window.setInterval(() => {
      void loadState();
    }, 5000);
  return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
    };
  }, [loadState]);

  const loadDishes = useCallback(async () => {
    if (!hasJoined) return;
    setLoadingDishes(true);
    try {
      const res = await guidedPollApi.discoverDishes(
        shareCode,
        {
          q: dishSearch.trim() || undefined,
          cuisine: dishCuisineFilter || undefined,
          diet,
        },
        participantToken,
      );
      setDishes(res.items);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not load poll dishes.",
      );
    } finally {
      setLoadingDishes(false);
    }
  }, [shareCode, hasJoined, dishSearch, dishCuisineFilter, diet, participantToken]);

  useEffect(() => {
    if (stage === "discover" && pollId) {
      const t = window.setTimeout(() => {
        void loadDishes();
      }, 0);
  return () => window.clearTimeout(t);
    }
  }, [stage, pollId, loadDishes]);

  if (!hasJoined) {
  return (
      <section className="rounded-3xl border border-surface-border bg-white p-5 shadow-card text-xs text-ink-600">
        Join this group order above to participate in the interactive Group
        Dining Poll.
      </section>
    );
  }

  const poll = state?.poll ?? null;
  const members = state?.members ?? [];
  const mySelections = state?.mySelections ?? [];
  const otherSelections = state?.otherSelections ?? [];
  const approvedRecs = state?.approvedRecommendations ?? [];
  const analysis = poll?.analysisSummary ?? null;

  async function handleStartPoll() {
    if (startingPollRef.current) return;
    startingPollRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await groupOrderApi.startPoll(shareCode, {
        title: "Interactive Group Dining Poll",
      });
      const latest = await loadState(true);
      if (latest?.poll) {
        if (latest.poll.allSelectionsAddedToCart) {
          setStage("cart");
        } else if (latest.poll.status === "FINALIZED") {
          setStage("decision");
        } else {
          setStage("preferences");
        }
      }
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === "POLL_EXISTS" || err.code === "POLL_ALREADY_FINALIZED")
      ) {
        const latest = await loadState(true);
        if (latest?.poll) {
          setStage(
            latest.poll.allSelectionsAddedToCart
              ? "cart"
              : latest.poll.status === "FINALIZED"
                ? "decision"
                : "preferences",
          );
          if (err.code === "POLL_ALREADY_FINALIZED") {
            setSuccessMsg(
              "Loaded finalized poll. You can review the decision or reopen the poll.",
            );
          }
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : "Could not start poll.");
    } finally {
      startingPollRef.current = false;
      setBusy(false);
    }
  }

  async function handleSavePrefStep(nextStep: number, complete = false) {
    setBusy(true);
    setError(null);
    try {
      const res = await guidedPollApi.savePreferences(
        shareCode,
        {
          preferredCuisines: cuisines,
          preferredDiet: diet,
          preferredBudget: Number(budget) || 400,
          preferredSpice: spice,
          additionalNotes: notes.trim() || undefined,
          preferencesStep: nextStep,
          complete,
        },
        participantToken,
      );
      stateVersionRef.current += 1;
      setState(res);
      if (complete) {
        setSuccessMsg("Preferences completed! Now discover safe dishes.");
        setStage("discover");
      } else {
        setPrefStep(nextStep);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not save preferences.",
      );
    } finally {
      setBusy(false);
    }
  }

  function handleSelectionQty(dishId: string, quantity: number) {
    setError(null);
    const prevQueue = selectionQueueRef.current.get(dishId) ?? Promise.resolve();

    const run = prevQueue
      .catch(() => {})
      .then(async () => {
        const snapshot = stateRef.current;
        if (snapshot) {
          const prevList = snapshot.mySelections ?? [];
          const existing = prevList.find((s) => s.dishId === dishId);
          const dishMeta = dishes.find((d) => d.id === dishId);

          let nextSelections = prevList;
          if (quantity <= 0) {
            nextSelections = prevList.filter((s) => s.dishId !== dishId);
          } else if (existing) {
            nextSelections = prevList.map((s) =>
              s.dishId === dishId
                ? { ...s, quantity, lineTotal: s.unitPrice * quantity }
                : s,
            );
          } else if (dishMeta) {
            nextSelections = [
              ...prevList,
              {
                id: `optimistic-${dishId}`,
                participantId: snapshot.caller.participantId,
                participantName: snapshot.caller.displayName,
                dishId: dishMeta.id,
                dishName: dishMeta.name,
                restaurantId: dishMeta.restaurantId,
                restaurantName: dishMeta.restaurantName,
                cuisine: dishMeta.cuisine,
                restaurantOpen: true,
                vegType: dishMeta.vegType,
                spiceLevel: dishMeta.spiceLevel,
                allergens: dishMeta.allergens,
                unitPrice: dishMeta.price,
                quantity,
                lineTotal: dishMeta.price * quantity,
                isRecommendation: false,
                organizerApproved: false,
                addedToCart: false,
              },
            ];
          }

          setState({
            ...snapshot,
            mySelections: nextSelections,
            mySelectionTotal: nextSelections.reduce(
              (sum, s) => sum + s.lineTotal,
              0,
            ),
          });
        }

        try {
          const res = await guidedPollApi.upsertSelection(
            shareCode,
            { dishId, quantity },
            participantToken,
          );
          stateVersionRef.current += 1;
          setState(res);
        } catch (err) {
          stateVersionRef.current += 1;
          setState(snapshot);
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not update selection.",
          );
        }
      })
      .finally(() => {
        if (selectionQueueRef.current.get(dishId) === run) {
          selectionQueueRef.current.delete(dishId);
        }
      });

    selectionQueueRef.current.set(dishId, run);
  }

  async function handleManualSync() {
    if (syncing) return;
    setSyncing(true);
    setError(null);
    try {
      if (selectionQueueRef.current.size > 0) {
        await Promise.all(
          Array.from(selectionQueueRef.current.values()).map((p) =>
            p.catch(() => {}),
          ),
        );
      }
      const latest = await loadState(true, true);
      await onCartUpdated().catch(() => {});
      if (stage === "discover" && latest?.poll) {
        await loadDishes();
      }
      if (latest) {
        setSuccessMsg("Poll synced with latest group updates.");
      }
    } finally {
      setSyncing(false);
    }
  }

  return (
    <section className="rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-sprout-600" />
            <h2 className="font-display text-lg font-bold text-ink-950">
              Interactive Group Dining Experience
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-ink-500">
            {poll
              ? `${poll.title} · Status: ${poll.status}`
              : "Review group members and start the guided poll."}
          </p>
        </div>

        <button
          type="button"
          disabled={syncing}
          onClick={() => void handleManualSync()}
          className="inline-flex items-center gap-1 rounded-xl border border-surface-border bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-surface-canvas disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${syncing ? "animate-spin text-sprout-600" : ""}`}
          />
          {syncing ? "Syncing..." : "Sync"}
        </button>
      </div>

      {/* 7-Step Workflow Stepper */}
      {poll && (
        <div className="mt-4 flex gap-1.5 overflow-x-auto pb-2">
          {STAGES.map((s) => {
            const active = stage === s.id;
  return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStage(s.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-sprout-600 text-white shadow-xs"
                    : "border border-surface-border bg-surface-canvas text-ink-700 hover:bg-sprout-50"
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <div className="mt-4">
          <Alert variant="error" message={error} onDismiss={() => setError(null)} />
        </div>
      )}
      {successMsg && (
        <div className="mt-4">
          <Alert
            variant="success"
            message={successMsg}
            onDismiss={() => setSuccessMsg(null)}
          />
        </div>
      )}

      {/* STAGE 1: GROUP MEMBERS & PROGRESS */}
      {(!poll || stage === "members") && (
        <div className="mt-5 space-y-4">
          <div className="overflow-x-auto rounded-2xl border border-surface-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-canvas text-ink-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Participant</th>
                  <th className="px-4 py-2.5 font-semibold">Preferences</th>
                  <th className="px-4 py-2.5 font-semibold">Dish Selection</th>
                  <th className="px-4 py-2.5 font-semibold">Overall</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {members.map((m) => (
                  <tr key={m.participantId}>
                    <td className="px-4 py-2.5 font-semibold text-ink-950">
                      {m.displayName}{" "}
                      {m.isOrganizer && (
                        <span className="ml-1 rounded-full bg-sprout-100 px-2 py-0.5 text-[10px] font-bold text-sprout-800">
                          Organizer
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">{m.preferencesStatus}</td>
                    <td className="px-4 py-2.5">
                      {m.selectionStatus} ({m.selectionCount})
                    </td>
                    <td className="px-4 py-2.5 font-semibold">
                      {m.overallStatus}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {initialLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-surface-border bg-surface-canvas p-4 text-xs text-ink-600">
              <Loader2 className="h-4 w-4 animate-spin text-sprout-600" />
              Loading group dining poll...
            </div>
          ) : !poll ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sprout-200 bg-sprout-50/60 p-4 text-xs">
              <p className="text-ink-700">
                Participants will answer 5 quick preference questions, pick
                their favorite dishes, review Sprout&apos;s group analysis, and
                add selections to the shared cart.
              </p>
              {isOrganizer ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStartPoll()}
                  className="rounded-xl bg-sprout-600 px-4 py-2 font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
                >
                  {busy ? "Starting..." : "Start Group Poll"}
                </button>
              ) : (
                <span className="font-semibold text-sprout-800">
                  Waiting for organizer to start the poll.
                </span>
              )}
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setStage("preferences")}
                className="inline-flex items-center gap-1 rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sprout-700"
              >
                Go to My Preferences <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* STAGE 2: GUIDED 5-STEP MY PREFERENCES */}
      {poll && stage === "preferences" && (
        <div className="mt-5 rounded-2xl border border-surface-border bg-surface-canvas/50 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-500">
            <span>Step {prefStep} of 5</span>
            <span>
              {state?.myPreferences?.preferencesCompleted
                ? "Completed (editable while poll is open)"
                : "In Progress"}
            </span>
          </div>

          {prefStep === 1 && (
            <div className="mt-4 space-y-3">
              <h3 className="font-display text-base font-bold text-ink-950">
                Which cuisines are you craving?
              </h3>
              <div className="flex flex-wrap gap-2">
                {CUISINE_OPTIONS.map((c) => {
                  const selected = cuisines.includes(c);
  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() =>
                        setCuisines((prev) =>
                          prev.includes(c)
                            ? prev.filter((x) => x !== c)
                            : [...prev, c],
                        )
                      }
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                        selected
                          ? "bg-sprout-600 text-white"
                          : "border border-surface-border bg-white text-ink-700 hover:bg-sprout-50"
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {prefStep === 2 && (
            <div className="mt-4 space-y-3">
              <h3 className="font-display text-base font-bold text-ink-950">
                What is your dietary preference?
              </h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {DIET_CHOICES.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setDiet(d.value)}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                      diet === d.value
                        ? "border-sprout-600 bg-sprout-600 text-white"
                        : "border-surface-border bg-white text-ink-800 hover:bg-sprout-50"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {prefStep === 3 && (
            <div className="mt-4 space-y-3">
              <h3 className="font-display text-base font-bold text-ink-950">
                What is your preferred individual budget (INR)?
              </h3>
              <input
                type="number"
                min={50}
                max={10000}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="w-40 rounded-xl border border-surface-border bg-white px-3.5 py-2 text-sm font-bold text-ink-950"
              />
            </div>
          )}

          {prefStep === 4 && (
            <div className="mt-4 space-y-3">
              <h3 className="font-display text-base font-bold text-ink-950">
                Preferred spice level (1 = Mild, 5 = Extra Spicy)
              </h3>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setSpice(lvl)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-3.5 py-2 text-xs font-bold ${
                      spice === lvl
                        ? "border-sprout-600 bg-sprout-600 text-white"
                        : "border-surface-border bg-white text-ink-700"
                    }`}
                  >
                    <Flame className="h-3.5 w-3.5" />
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
          )}

          {prefStep === 5 && (
            <div className="mt-4 space-y-3">
              <h3 className="font-display text-base font-bold text-ink-950">
                Any additional dining notes? (Optional)
              </h3>
              <textarea
                rows={2}
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Prefer quick prep time or light dinner..."
                className="w-full rounded-xl border border-surface-border bg-white p-3 text-xs outline-none focus:border-sprout-500"
              />
            </div>
          )}

          <div className="mt-6 flex items-center justify-between">
            <button
              type="button"
              disabled={prefStep <= 1 || busy}
              onClick={() => setPrefStep((s) => Math.max(1, s - 1))}
              className="inline-flex items-center gap-1 rounded-xl border border-surface-border bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 disabled:opacity-45"
            >
              <ChevronLeft className="h-4 w-4" />
              Back
            </button>

            {prefStep < 5 ? (
              <button
                type="button"
                disabled={busy || (prefStep === 1 && cuisines.length === 0)}
                onClick={() => void handleSavePrefStep(prefStep + 1, false)}
                className="inline-flex items-center gap-1 rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-50"
              >
                Next <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || poll.status !== "OPEN"}
                onClick={() => void handleSavePrefStep(5, true)}
                className="inline-flex items-center gap-1 rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                Save &amp; Discover Dishes
              </button>
            )}
          </div>
        </div>
      )}

      {/* STAGE 3: DISH DISCOVERY */}
      {poll && stage === "discover" && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <input
                type="text"
                value={dishSearch}
                onChange={(e) => setDishSearch(e.target.value)}
                placeholder="Search safe dishes..."
                className="w-full rounded-xl border border-surface-border bg-surface-canvas py-2 pr-3 pl-9 text-xs outline-none focus:border-sprout-500 focus:bg-white"
              />
            </div>
            <select
              value={dishCuisineFilter}
              onChange={(e) => setDishCuisineFilter(e.target.value)}
              aria-label="Filter poll dishes by cuisine"
              className="rounded-xl border border-surface-border bg-white px-3 py-2 text-xs"
            >
              <option value="">All cuisines</option>
              {CUISINE_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setStage("selections")}
              className="rounded-xl bg-ink-950 px-3.5 py-2 text-xs font-semibold text-white"
            >
              My Selections ({mySelections.reduce((s, i) => s + i.quantity, 0)})
            </button>
          </div>

          {loadingDishes ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-sprout-600" />
            </div>
          ) : (
            <div className="grid max-h-[420px] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
              {dishes.map((d) => {
                const img = resolveDishImage(d.id, d.name);
                const selected = mySelections.find((s) => s.dishId === d.id);
  return (
                  <div
                    key={d.id}
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3 text-xs ${
                      selected
                        ? "border-sprout-400 bg-sprout-50/50"
                        : "border-surface-border bg-white"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <SmartImage
                        src={img.src}
                        fallbackSrc={img.fallbackSrc}
                        alt={img.alt}
                        className="h-14 w-14 shrink-0 rounded-xl border border-surface-border"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-bold text-ink-950">
                          {d.name}
                        </p>
                        <p className="truncate text-[11px] text-ink-500">
                          {d.restaurantName} · {d.cuisine}
                        </p>
                        <p className="text-[11px] font-semibold text-ink-700">
                          ₹{d.price} · {d.vegType} · Spice {d.spiceLevel}/5
                        </p>
                      </div>
                    </div>

                    {poll.status === "OPEN" && (
                      <div className="shrink-0">
                        {selected ? (
                          <div className="inline-flex items-center gap-1 rounded-xl border border-sprout-300 bg-white px-2 py-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleSelectionQty(
                                  d.id,
                                  selected.quantity - 1,
                                )
                              }
                              aria-label={`Decrease ${d.name}`}
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-[16px] text-center font-bold">
                              {selected.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleSelectionQty(
                                  d.id,
                                  selected.quantity + 1,
                                )
                              }
                              aria-label={`Increase ${d.name}`}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSelectionQty(d.id, 1)}
                            className="rounded-xl bg-sprout-600 px-3 py-1.5 font-semibold text-white hover:bg-sprout-700"
                          >
                            Select
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* STAGE 4: MY SELECTIONS & OTHER PARTICIPANTS */}
      {poll && stage === "selections" && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-surface-border bg-surface-canvas/50 p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-ink-950">
                {state?.caller.displayName}&apos;s Selections
              </h3>
              <span className="font-bold text-sprout-800">
                ₹{state?.mySelectionTotal ?? 0}
              </span>
            </div>
            {mySelections.length === 0 ? (
              <p className="mt-3 text-xs text-ink-500">
                No dishes selected yet. Open Discover Dishes to add items.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {mySelections.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl bg-white p-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-ink-950">
                        {s.dishName}
                      </p>
                      <p className="text-[11px] text-ink-500">
                        {s.restaurantName} · ₹{s.unitPrice} × {s.quantity} = ₹
                        {s.lineTotal}
                      </p>
                    </div>
                    {poll.status === "OPEN" && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleSelectionQty(s.dishId, s.quantity - 1)
                          }
                          aria-label={`Decrease ${s.dishName}`}
                          className="rounded border px-1.5 py-0.5"
                        >
                          -
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleSelectionQty(s.dishId, s.quantity + 1)
                          }
                          aria-label={`Increase ${s.dishName}`}
                          className="rounded border px-1.5 py-0.5"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSelectionQty(s.dishId, 0)}
                          aria-label={`Remove ${s.dishName}`}
                          className="p-1 text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {poll.status === "OPEN" && mySelections.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    if (selectionQueueRef.current.size > 0) {
                      await Promise.all(
                        Array.from(selectionQueueRef.current.values()).map((p) =>
                          p.catch(() => {}),
                        ),
                      );
                    }
                    const res = await guidedPollApi.completeSelections(
                      shareCode,
                      participantToken,
                    );
                    stateVersionRef.current += 1;
                    setState(res);
                    setSuccessMsg("Your dish selections are marked Completed!");
                    if (isOrganizer) setStage("analysis");
                  } catch (err) {
                    setError(
                      err instanceof ApiError
                        ? err.message
                        : "Could not complete selections.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
                className="mt-4 w-full rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sprout-700"
              >
                Complete My Dish Selection
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-surface-border bg-white p-4">
            <h3 className="font-display text-sm font-bold text-ink-950">
              Other Participants&apos; Selections (Read-Only)
            </h3>
            {otherSelections.length === 0 ? (
              <p className="mt-3 text-xs text-ink-500">
                Other participants haven&apos;t added poll selections yet.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {otherSelections.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl bg-surface-canvas px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-ink-950">
                        {s.quantity} × {s.dishName}
                      </p>
                      <p className="text-[11px] text-ink-500">
                        By {s.participantName} · {s.restaurantName}
                      </p>
                    </div>
                    <span className="font-semibold">₹{s.lineTotal}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* STAGE 5: SPROUT GROUP ANALYSIS */}
      {poll && stage === "analysis" && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-sprout-600" />
              <h3 className="font-display text-base font-bold text-ink-950">
                Sprout Group Analysis
              </h3>
            </div>
            {isOrganizer && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const res = await guidedPollApi.analyze(shareCode);
                    stateVersionRef.current += 1;
                    setState(res);
                  } catch (err) {
                    setError(
                      err instanceof ApiError
                        ? err.message
                        : "Could not run group analysis.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
                className="rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
              >
                {busy ? "Analyzing..." : "Run Sprout Analysis"}
              </button>
            )}
          </div>

          {!analysis ? (
            <p className="rounded-2xl border border-dashed border-surface-border p-6 text-center text-xs text-ink-500">
              {isOrganizer
                ? "Click 'Run Sprout Analysis' to evaluate collective cuisines, diets, allergens, and budgets."
                : "Waiting for the organizer to run Sprout Group Analysis."}
            </p>
          ) : (
            <div className="space-y-4">
              {analysis.aiWarning && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {analysis.aiWarning}
                </div>
              )}
              <div className="rounded-2xl border border-sprout-200 bg-sprout-50/70 p-4 text-xs text-ink-800">
                <p className="font-semibold text-sprout-900">
                  {analysis.sproutNarrative}
                </p>
                <p className="mt-1.5 text-[11px] text-ink-600">
                  Diet: <strong>{analysis.strictestDiet}</strong> · Max
                  individual budget: <strong>₹{analysis.maxIndividualBudget}</strong>{" "}
                  · Estimated group total:{" "}
                  <strong>₹{analysis.estimatedGroupTotal}</strong>
                </p>
                <p className="mt-1 text-[11px] text-ink-500">
                  {analysis.uncertaintyNote}
                </p>
              </div>

              {analysis.recommendedDishes.length > 0 && (
                <div>
                  <p className="text-xs font-bold text-ink-900">
                    Sprout Recommendations (Require Explicit Organizer Approval)
                  </p>
                  <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
                    {analysis.recommendedDishes.map((rec) => {
                      const isApproved = approvedRecs.some(
                        (a) => a.dishId === rec.dishId,
                      );
  return (
                        <div
                          key={rec.dishId}
                          className="flex items-center justify-between gap-2 rounded-2xl border border-surface-border bg-white p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold text-ink-950">
                              {rec.name} (₹{rec.price})
                            </p>
                            <p className="truncate text-[11px] text-ink-500">
                              {rec.explanation}
                            </p>
                          </div>
                          {isOrganizer && poll.status === "OPEN" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                setError(null);
                                try {
                                  const res =
                                    await guidedPollApi.approveRecommendation(
                                      shareCode,
                                      {
                                        dishId: rec.dishId,
                                        approved: !isApproved,
                                      },
                                    );
                                  stateVersionRef.current += 1;
                                  setState(res);
                                } catch (err) {
                                  setError(
                                    err instanceof ApiError
                                      ? err.message
                                      : "Could not update recommendation approval.",
                                  );
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className={`shrink-0 rounded-lg px-2.5 py-1 font-semibold ${
                                isApproved
                                  ? "bg-sprout-600 text-white"
                                  : "border border-sprout-300 text-sprout-700 hover:bg-sprout-50"
                              }`}
                            >
                              {isApproved ? "Approved" : "Approve"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {isOrganizer && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setStage("decision")}
                    className="rounded-xl bg-ink-950 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Proceed to Final Decision →
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* STAGE 6: FINAL GROUP DINING DECISION */}
      {poll && stage === "decision" && (
        <div className="mt-5 space-y-4">
          <div className="rounded-3xl border border-sprout-300 bg-gradient-to-br from-sprout-50/70 via-white to-sky-dome-50/50 p-5">
            <h3 className="font-display text-lg font-extrabold text-ink-950">
              Your Group Dining Decision
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
              <div>
                <span className="text-ink-500">Finalized by</span>
                <p className="font-bold text-ink-950">{poll.finalizedByName}</p>
              </div>
              <div>
                <span className="text-ink-500">Selected Restaurant</span>
                <p className="font-bold text-ink-950">
                  {poll.selectedRestaurantName}
                </p>
              </div>
              <div>
                <span className="text-ink-500">Selected Cuisine</span>
                <p className="font-bold text-ink-950">{poll.selectedCuisine}</p>
              </div>
              <div>
                <span className="text-ink-500">Participants</span>
                <p className="font-bold text-ink-950">{members.length}</p>
              </div>
              <div>
                <span className="text-ink-500">Estimated Group Total</span>
                <p className="font-bold text-ink-950">
                  ₹{poll.estimatedGroupTotal}
                </p>
              </div>
              <div>
                <span className="text-ink-500">Budget Status</span>
                <p className="font-bold text-sprout-800">{poll.budgetStatus}</p>
              </div>
            </div>
          </div>

          {isOrganizer && poll.status === "OPEN" && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    await groupOrderApi.finalizePoll(shareCode);
                    await loadState();
                    setSuccessMsg("Group Dining Decision finalized!");
                  } catch (err) {
                    setError(
                      err instanceof ApiError
                        ? err.message
                        : "Could not finalize decision.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
                className="rounded-xl bg-sprout-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
              >
                {busy ? "Finalizing..." : "Finalize Group Decision"}
              </button>
            </div>
          )}

          {poll.status === "FINALIZED" && isOrganizer && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface-canvas p-4">
              <div>
                <p className="text-xs font-bold text-ink-950">
                  Add Poll Selections to Group Order
                </p>
                <p className="text-[11px] text-ink-500">
                  Your group&apos;s finalized selections will be added to the
                  shared group cart. Participants can review and manage their
                  own items before checkout.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {!confirmReopen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReopen(true)}
                    className="rounded-xl border border-surface-border bg-white px-3 py-2 text-xs font-semibold text-ink-700"
                  >
                    Reopen Poll
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        const res = await guidedPollApi.reopen(shareCode);
                        stateVersionRef.current += 1;
                        setState(res);
                        setConfirmReopen(false);
                        setSuccessMsg("Poll reopened! Participants can update choices.");
                      } catch (err) {
                        setError(
                          err instanceof ApiError
                            ? err.message
                            : "Could not reopen poll.",
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white"
                  >
                    Confirm Reopen
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      const res = await guidedPollApi.addToCart(shareCode);
                      await onCartUpdated();
                      await loadState();
                      setSuccessMsg(
                        res.alreadyAdded
                          ? "Finalized poll selections are already in the shared cart (no duplicates added)."
                          : `Added ${res.addedCount} poll selection(s) to the shared group cart!`,
                      );
                      setStage("cart");
                    } catch (err) {
                      setError(
                        err instanceof ApiError
                          ? err.message
                          : "Could not add selections to group cart.",
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  Add Poll Selections to Group Order
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STAGE 7: CONTINUE TO SHARED CART */}
      {poll && stage === "cart" && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-6 w-6 text-emerald-600" />
            <div>
              <p className="font-display text-sm font-bold text-emerald-950">
                Your group selections have been added to the shared cart.
              </p>
              <p className="text-xs text-emerald-800">
                Participants can review and edit their own items before the
                organizer checks out below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReviewCartClick}
            className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            Review Group Cart ↓
          </button>
        </div>
      )}
    </section>
  );
}
