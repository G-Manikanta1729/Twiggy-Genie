import {
  CheckCircle2,
  History,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import sproutMascot from "../assets/sprout-mascot.jpg";
import { useAuth } from "../context/useAuth";
import { useCart } from "../context/useCart";
import { useIntelligence } from "../context/useIntelligence";
import {
  ApiError,
  orderApi,
  sproutApi,
  type SproutConversationSummary,
  type SproutMessage,
  type SproutToolTrace,
} from "../lib/api";
import { CompareDishButton } from "./CompareDishButton";
import { SafeMarkdown } from "./SafeMarkdown";
import { compactRedundantMenuText } from "../utils/sproutMenuText";
import {
  MAX_SPROUT_TEXTAREA_HEIGHT,
  appendUniqueTranscript,
  computeAutoGrowTextareaHeight,
  extractSpeechTranscriptChunk,
  isAndroidDevice,
  shouldAutoScrollTextarea,
} from "../utils/sproutVoice";

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult:
    | ((event: {
        resultIndex?: number;
        results: ArrayLike<{
          isFinal?: boolean;
          0: { transcript: string };
        }>;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function activeConvStorageKey(userId: string): string {
  return `twiggy_sprout_active_conv_${userId}`;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read audio recording"));
    reader.readAsDataURL(blob);
  });
}

const AUTH_QUICK_PROMPTS = [
  "Mujhe spicy veg food chahiye under ₹300",
  "Open my orders",
  "Create a group order",
];

const GUEST_QUICK_PROMPTS = [
  "Show restaurants in Bengaluru",
  "Take me to Sign In",
];

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

interface MenuTraceDish {
  id: string;
  name: string;
  price: number;
  vegType: string;
  jainFriendly?: boolean;
  spiceLevel?: number;
  prepMinutes?: number;
  rating?: number;
  allergens?: string[];
  safety?: { safe: boolean; reasons?: string[] };
  transparency?: {
    recordedAllergens?: string[];
    ingredientInfoStatus?: string;
    allergenInfoStatus?: string;
    summary?: string;
  };
}

function MenuToolResultCard({
  data,
  onAddDish,
}: {
  data: Record<string, unknown>;
  onAddDish: (dishId: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);

  const restMeta = data.restaurant as
    | {
        id?: string;
        name?: string;
        cuisine?: string;
        rating?: number;
        openHours?: string;
        isOpen?: boolean;
      }
    | undefined;
  const blockedSummary = data.blockedSummary as
    | { blockedCount?: number; conflictReasons?: string[] }
    | undefined;
  const allSafeItems = (
    (data.items as MenuTraceDish[] | undefined) ?? []
  ).filter((d) => d.safety?.safe !== false);

  if (allSafeItems.length === 0 && !blockedSummary) return null;

  const visibleItems = showAll ? allSafeItems : allSafeItems.slice(0, 4);
  const hasMore = allSafeItems.length > 4;

  return (
    <div
      data-testid="sprout-structured-menu"
      className="mt-2 space-y-2 rounded-xl border border-surface-border bg-white p-2.5 text-[11px]"
    >
      {restMeta?.name && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-surface-border pb-1.5">
          <div className="min-w-0">
            <p className="truncate font-display text-xs font-bold text-ink-950">
              {restMeta.name}
              {restMeta.id ? (
                <span className="ml-1 font-mono text-[10px] font-normal text-ink-400">
                  ({restMeta.id})
                </span>
              ) : null}
            </p>
            <p className="text-[10px] text-ink-500">
              {[
                restMeta.cuisine,
                typeof restMeta.rating === "number"
                  ? `★ ${restMeta.rating.toFixed(1)}`
                  : null,
                restMeta.openHours,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {typeof restMeta.isOpen === "boolean" && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  restMeta.isOpen
                    ? "bg-sprout-100 text-sprout-800"
                    : "bg-rose-100 text-rose-700"
                }`}
              >
                {restMeta.isOpen ? "Open" : "Closed"}
              </span>
            )}
            <span className="rounded-full bg-surface-canvas px-2 py-0.5 text-[10px] font-medium text-ink-600">
              {allSafeItems.length} dish{allSafeItems.length === 1 ? "" : "es"}
            </span>
          </div>
        </div>
      )}

      {blockedSummary && (blockedSummary.blockedCount ?? 0) > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-1 text-[10px] text-amber-900">
          {blockedSummary.blockedCount} item(s) filtered by your safety guardrails
          {blockedSummary.conflictReasons && blockedSummary.conflictReasons.length > 0
            ? ` (${blockedSummary.conflictReasons.slice(0, 2).join("; ")})`
            : ""}
          .
        </div>
      )}

      <div className="space-y-1.5">
        {visibleItems.map((d) => {
          const allergens =
            d.transparency?.recordedAllergens ??
            (Array.isArray(d.allergens) ? d.allergens : []);
          const ingredientsUnavailable =
            d.transparency?.ingredientInfoStatus === "unavailable";

          return (
            <div
              key={d.id}
              data-testid="sprout-menu-dish-card"
              className="rounded-xl border border-surface-border bg-surface-canvas p-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1">
                    <p className="font-bold text-ink-950">{d.name}</p>
                    <span className="rounded bg-white px-1 py-0.5 font-mono text-[9px] text-ink-500 ring-1 ring-surface-border">
                      {d.id}
                    </span>
                    {d.jainFriendly && (
                      <span className="rounded bg-sprout-100 px-1.5 py-0.5 text-[9px] font-semibold text-sprout-800">
                        Jain
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[10px] text-ink-600">
                    <span className="font-semibold text-ink-900">₹{d.price}</span>
                    {" · "}
                    <span>{d.vegType}</span>
                    {typeof d.rating === "number"
                      ? ` · ★ ${d.rating.toFixed(1)}`
                      : ""}
                    {typeof d.prepMinutes === "number"
                      ? ` · ${d.prepMinutes}m`
                      : ""}
                    {typeof d.spiceLevel === "number"
                      ? ` · Spice ${d.spiceLevel}/5`
                      : ""}
                  </p>
                  <p className="mt-0.5 text-[10px] text-ink-500">
                    {allergens.length > 0
                      ? `Allergens: ${allergens.join(", ")}`
                      : "Allergens: None recorded"}
                    {ingredientsUnavailable
                      ? " · Full ingredients unavailable"
                      : ""}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <CompareDishButton
                    compact
                    dish={{
                      id: d.id,
                      name: d.name,
                      restaurantId: restMeta?.id ?? "unknown",
                      restaurantName: restMeta?.name ?? "Menu Pick",
                      price: d.price,
                      vegType: d.vegType,
                      spiceLevel: d.spiceLevel,
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => onAddDish(d.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sprout-600 px-2 py-1 font-semibold text-white hover:bg-sprout-700"
                  >
                    <ShoppingBag className="h-3 w-3" />
                    Add
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {hasMore && (
        <button
          type="button"
          onClick={() => setShowAll((prev) => !prev)}
          className="w-full rounded-lg border border-sprout-200 bg-sprout-50/60 py-1 text-center text-[10px] font-semibold text-sprout-800 hover:bg-sprout-100/70"
        >
          {showAll
            ? "Show fewer dishes"
            : `Show all ${allSafeItems.length} dishes`}
        </button>
      )}
    </div>
  );
}

function ToolResultCards({
  trace,
  onQuickPrompt,
  onAddDish,
  onConfirmPreview,
  onCancelOrder,
  onCloseChat,
}: {
  trace: SproutToolTrace;
  onQuickPrompt: (text: string) => void;
  onAddDish: (dishId: string) => void;
  onConfirmPreview: (confirmationId: string, requiresHighValue: boolean) => void;
  onCancelOrder: (orderId: string) => void;
  onCloseChat: () => void;
}) {
  if (!trace.ok || !trace.data || typeof trace.data !== "object") return null;
  const data = trace.data as Record<string, unknown>;

  if (trace.tool === "create_group_order" && data.sharePath) {
    const sharePath = String(data.sharePath);
    return (
      <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-sprout-200 bg-sprout-50/70 px-3 py-2 text-[11px]">
        <div className="flex items-center gap-1.5 font-semibold text-sprout-800">
          <Users className="h-3.5 w-3.5" />
          <span>Group order created!</span>
        </div>
        <Link
          to={sharePath}
          onClick={onCloseChat}
          className="rounded-lg bg-sprout-600 px-2.5 py-1 font-semibold text-white hover:bg-sprout-700"
        >
          Open Group
        </Link>
      </div>
    );
  }

  if (trace.tool === "search_restaurants") {
    const items = (
      (data.items as Array<{
        id: string;
        name: string;
        cuisine: string;
        rating: number;
        eta?: { etaMinutes: number };
      }>) ?? []
    ).slice(0, 3);
    if (items.length === 0) return null;
    return (
      <div className="mt-2 space-y-1.5">
        {items.map((r) => (
          <div
            key={r.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-surface-border bg-surface-canvas px-2.5 py-2 text-[11px]"
          >
            <div className="min-w-0">
              <p className="truncate font-bold text-ink-950">{r.name}</p>
              <p className="text-ink-500">
                {r.cuisine} · ★ {r.rating.toFixed(1)} ·{" "}
                {r.eta?.etaMinutes ?? "?"}m
              </p>
            </div>
            <button
              type="button"
              onClick={() => onQuickPrompt(`Show menu for ${r.name} (${r.id})`)}
              className="shrink-0 rounded-lg bg-white px-2 py-1 font-semibold text-sprout-700 ring-1 ring-sprout-200 hover:bg-sprout-50"
            >
              Menu
            </button>
          </div>
        ))}
      </div>
    );
  }

  if (trace.tool === "get_menu") {
    return <MenuToolResultCard data={data} onAddDish={onAddDish} />;
  }

  if (trace.tool === "preview_order" && data.preview) {
    const preview = data.preview as {
      confirmationId: string;
      totalAmount: number;
      subtotal: number;
      deliveryFee: number;
      requiresHighValueApproval: boolean;
      restaurant: { name: string };
      eta: { etaMinutes: number };
      items: Array<{ dishName: string; quantity: number; lineTotal: number }>;
    };
    return (
      <div className="mt-2 rounded-xl border border-sprout-300 bg-sprout-50/70 p-3 text-[11px]">
        <p className="font-bold text-ink-950">
          Order Preview · {preview.restaurant.name}
        </p>
        <div className="mt-1.5 space-y-0.5 text-ink-700">
          {preview.items.map((i, idx) => (
            <div key={idx} className="flex justify-between">
              <span>
                {i.quantity} × {i.dishName}
              </span>
              <span>₹{i.lineTotal}</span>
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-sprout-200 pt-2 font-bold text-ink-950">
          <span>
            Total: ₹{preview.totalAmount} (ETA {preview.eta.etaMinutes}m)
          </span>
          <button
            type="button"
            onClick={() =>
              onConfirmPreview(
                preview.confirmationId,
                preview.requiresHighValueApproval,
              )
            }
            className="rounded-lg bg-sprout-600 px-2.5 py-1 text-white hover:bg-sprout-700"
          >
            Confirm &amp; Place
          </button>
        </div>
      </div>
    );
  }

  if (trace.tool === "track_order" && data.order) {
    const order = data.order as {
      id: string;
      restaurantName: string;
      status: string;
      totalAmount: number;
    };
    const cancellable =
      order.status === "PLACED" || order.status === "ACCEPTED";
    return (
      <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-sky-dome-200 bg-sky-dome-50/70 px-3 py-2 text-[11px]">
        <div>
          <p className="font-bold text-ink-950">{order.restaurantName}</p>
          <p className="text-ink-700">
            Status: <strong>{order.status}</strong> · ₹{order.totalAmount}
          </p>
        </div>
        {cancellable && (
          <button
            type="button"
            onClick={() => onCancelOrder(order.id)}
            className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100"
          >
            Cancel
          </button>
        )}
      </div>
    );
  }

  return null;
}

export function FloatingSprout() {
  const { user, refreshProfile } = useAuth();
  const { refreshCart, addItem, openDrawer } = useCart();
  const { activeTab, ingredients, selectedMood, dispatchSproutAction } =
    useIntelligence();
  const navigate = useNavigate();
  const location = useLocation();

  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>(
    undefined,
  );
  const [conversations, setConversations] = useState<
    SproutConversationSummary[]
  >([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const [messages, setMessages] = useState<SproutMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [streamingReply, setStreamingReply] = useState("");
  const [streamingTraces, setStreamingTraces] = useState<SproutToolTrace[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);

  // Voice Input & Output state
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [transcribingBg, setTranscribingBg] = useState(false);
  const [bgFallbackNote, setBgFallbackNote] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const isListeningRef = useRef(false);
  const interimTextRef = useRef("");
  const lastProcessedFinalRef = useRef("");
  const seenFinalIndicesRef = useRef<Set<number>>(new Set());
  const restartTimerRef = useRef<number | null>(null);
  const consecutiveEmptyRestartsRef = useRef(0);
  const gotResultInSegmentRef = useRef(false);
  const wentHiddenRef = useRef(false);
  const isVoiceAppendRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastAudioUiUpdateRef = useRef(0);

  const activeConvIdRef = useRef<string | undefined>(undefined);
  const abortControllerRef = useRef<AbortController | null>(null);
  const initializedUserIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const localMsgCounter = useRef(0);

  const speechInputSupported =
    Boolean(getSpeechRecognitionCtor()) ||
    (typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia));
  const speechOutputSupported =
    typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    if (!user) {
      let cancelled = false;
      Promise.resolve().then(() => {
        if (cancelled) return;
        abortControllerRef.current?.abort();
        initializedUserIdRef.current = null;
        activeConvIdRef.current = undefined;
        setConversationId(undefined);
        setConversations([]);
        setMessages([]);
        setHistoryOpen(false);
      });
      return () => {
        cancelled = true;
      };
    }

    if (!isOpen || initializedUserIdRef.current === user.id) return;
    initializedUserIdRef.current = user.id;

    let cancelled = false;
    sproutApi
      .listConversations()
      .then(async (res) => {
        if (cancelled) return;
        setConversations(res.conversations);
        const savedId = localStorage.getItem(activeConvStorageKey(user.id));
        const target =
          (savedId && res.conversations.find((c) => c.id === savedId)) ||
          res.conversations[0];
        if (!target) return;
        const detail = await sproutApi.getConversation(target.id);
        if (!cancelled) {
          activeConvIdRef.current = detail.conversation.id;
          setConversationId(detail.conversation.id);
          setMessages(detail.conversation.messages);
          localStorage.setItem(
            activeConvStorageKey(user.id),
            detail.conversation.id,
          );
        }
      })
      .catch(() => {
        // Silent fallback
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, user]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streamingReply, streamingTraces, activeTool, interimText]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden" && isListeningRef.current) {
        wentHiddenRef.current = true;
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const prevScrollTop = el.scrollTop;
    el.style.height = "auto";
    const { heightPx, overflowY } = computeAutoGrowTextareaHeight(
      el.scrollHeight,
      MAX_SPROUT_TEXTAREA_HEIGHT,
    );
    el.style.height = `${heightPx}px`;
    el.style.overflowY = overflowY;

    if (
      shouldAutoScrollTextarea(
        {
          scrollTop: prevScrollTop,
          clientHeight: el.clientHeight,
          scrollHeight: el.scrollHeight,
          selectionStart: el.selectionStart,
          valueLength: el.value.length,
        },
        isVoiceAppendRef.current,
      )
    ) {
      el.scrollTop = el.scrollHeight;
    } else {
      el.scrollTop = prevScrollTop;
    }
    isVoiceAppendRef.current = false;
  }, [inputText, isOpen]);

  useEffect(() => {
    return () => {
      isListeningRef.current = false;
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      recognitionRef.current?.stop();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      audioCtxRef.current?.close().catch(() => {});
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      abortControllerRef.current?.abort();
      if (speechOutputSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speechOutputSupported]);

  function speakText(text: string, msgId: string) {
    if (!speechOutputSupported) {
      setChatError("Speech playback is not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    if (speakingMsgId === msgId) {
      setSpeakingMsgId(null);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-IN";
    utterance.rate = 1.02;
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msgId);
    window.speechSynthesis.speak(utterance);
  }

  function stopSpeaking() {
    if (speechOutputSupported) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
  }

  function stopVoiceRecording(options?: { discardBgAudio?: boolean }) {
    isListeningRef.current = false;
    setIsListening(false);
    setAudioLevel(0);

    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    seenFinalIndicesRef.current.clear();
    consecutiveEmptyRestartsRef.current = 0;

    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore already stopped recognition
    }
    recognitionRef.current = null;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;

    const recorder = mediaRecorderRef.current;
    const shouldTranscribeBg =
      !options?.discardBgAudio &&
      (wentHiddenRef.current || !getSpeechRecognitionCtor()) &&
      Boolean(user);

    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = () => {
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;

        if (shouldTranscribeBg && chunks.length > 0) {
          const blob = new Blob(chunks, {
            type: recorder.mimeType || "audio/webm",
          });
          if (blob.size > 1000) {
            setTranscribingBg(true);
            blobToBase64(blob)
              .then((b64) => sproutApi.transcribeAudio(b64, blob.type))
              .then((res) => {
                if (res.text.trim()) {
                  setInputText((prev) =>
                    appendUniqueTranscript(prev, res.text),
                  );
                }
              })
              .catch(() => {
                setBgFallbackNote(
                  "Background audio transcription could not complete; your typed/live text was preserved.",
                );
              })
              .finally(() => {
                setTranscribingBg(false);
              });
          }
        }
      };
      try {
        recorder.stop();
      } catch {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    } else {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;

    if (interimTextRef.current.trim()) {
      const pendingInterim = interimTextRef.current.trim();
      isVoiceAppendRef.current = true;
      setInputText((prev) => appendUniqueTranscript(prev, pendingInterim));
      interimTextRef.current = "";
      setInterimText("");
    }
  }

  async function toggleListening() {
    if (isListeningRef.current) {
      stopVoiceRecording();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    const isAndroid = isAndroidDevice();
    const hasMedia =
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia);

    if (!Ctor && !hasMedia) {
      setChatError(
        "Voice input is not supported in this browser. Try Chrome or Edge, or type your request.",
      );
      return;
    }

    setChatError(null);
    setBgFallbackNote(null);
    wentHiddenRef.current = false;
    lastProcessedFinalRef.current = "";
    seenFinalIndicesRef.current.clear();
    consecutiveEmptyRestartsRef.current = 0;
    gotResultInSegmentRef.current = false;
    interimTextRef.current = "";
    setInterimText("");
    audioChunksRef.current = [];

    // On Android Chrome, opening getUserMedia/MediaRecorder alongside SpeechRecognition
    // holds an exclusive AudioRecord mic lock and prevents speech-to-text from receiving audio.
    const shouldCaptureMediaStream = hasMedia && !(isAndroid && Boolean(Ctor));

    if (shouldCaptureMediaStream) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          audioCtxRef.current = ctx;

          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = (now: number) => {
            if (!isListeningRef.current) return;
            if (now - lastAudioUiUpdateRef.current >= 90) {
              lastAudioUiUpdateRef.current = now;
              analyser.getByteTimeDomainData(data);
              let sum = 0;
              for (let i = 0; i < data.length; i += 1) {
                const v = (data[i] - 128) / 128;
                sum += v * v;
              }
              const rms = Math.sqrt(sum / data.length);
              setAudioLevel(Math.min(1, rms * 5));
            }
            rafRef.current = requestAnimationFrame(tick);
          };
          isListeningRef.current = true;
          rafRef.current = requestAnimationFrame(tick);
        }

        if (typeof MediaRecorder !== "undefined") {
          const recorder = new MediaRecorder(stream);
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) audioChunksRef.current.push(e.data);
          };
          recorder.start(1000);
          mediaRecorderRef.current = recorder;
        }
      } catch {
        setChatError(
          "Microphone permission was denied. Please allow mic access in your browser settings.",
        );
        return;
      }
    }

    isListeningRef.current = true;
    setIsListening(true);

    if (!Ctor) {
      if (!user) {
        setBgFallbackNote(
          "Live browser speech recognition is unavailable; sign in to transcribe recorded audio on stop.",
        );
      }
      return;
    }

    const recognition = new Ctor();
    recognition.lang = "en-IN";
    recognition.continuous = !isAndroid;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const { newFinalText, interimText: liveInterim } =
        extractSpeechTranscriptChunk(
          event.results,
          event.resultIndex,
          seenFinalIndicesRef.current,
        );

      if (newFinalText || liveInterim) {
        gotResultInSegmentRef.current = true;
        consecutiveEmptyRestartsRef.current = 0;
      }

      if (newFinalText) {
        const deduped =
          lastProcessedFinalRef.current === newFinalText ? "" : newFinalText;
        if (deduped) {
          lastProcessedFinalRef.current = deduped;
          isVoiceAppendRef.current = true;
          setInputText((prev) => appendUniqueTranscript(prev, deduped));
        }
      }

      interimTextRef.current = liveInterim;
      setInterimText(liveInterim);
    };

    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        stopVoiceRecording({ discardBgAudio: true });
        setChatError(
          "Microphone permission was denied. Please allow mic access in your browser settings.",
        );
      } else if (event.error === "audio-capture") {
        stopVoiceRecording({ discardBgAudio: true });
        setChatError(
          "No microphone could be accessed. Please check your device microphone and try again.",
        );
      } else if (event.error === "no-speech") {
        // Silence is normal — never stop or auto-submit
      } else if (event.error !== "aborted") {
        setBgFallbackNote(
          shouldCaptureMediaStream
            ? `Speech recognition paused (${event.error}); audio capture remains active.`
            : `Speech recognition paused (${event.error}); tap the mic to retry or type your message.`,
        );
      }
    };

    recognition.onend = () => {
      if (!isListeningRef.current) return;

      // Flush any uncommitted interim speech on Android before restarting a fresh segment
      if (isAndroid && interimTextRef.current.trim()) {
        const pending = interimTextRef.current.trim();
        isVoiceAppendRef.current = true;
        setInputText((prev) => appendUniqueTranscript(prev, pending));
        interimTextRef.current = "";
        setInterimText("");
      }

      // Reset segment indices because restarted Android/Chrome sessions start again at result index 0
      seenFinalIndicesRef.current.clear();

      if (isAndroid) {
        if (!gotResultInSegmentRef.current) {
          consecutiveEmptyRestartsRef.current += 1;
        } else {
          consecutiveEmptyRestartsRef.current = 0;
        }
        gotResultInSegmentRef.current = false;

        if (consecutiveEmptyRestartsRef.current >= 4) {
          stopVoiceRecording({ discardBgAudio: true });
          setBgFallbackNote(
            "Stopped listening after no speech was detected. Tap the mic to speak again.",
          );
          return;
        }

        if (restartTimerRef.current !== null) {
          window.clearTimeout(restartTimerRef.current);
        }
        restartTimerRef.current = window.setTimeout(() => {
          restartTimerRef.current = null;
          if (!isListeningRef.current) return;
          try {
            recognition.start();
          } catch {
            // Wait for manual restart
          }
        }, 180);
      } else {
        try {
          recognition.start();
        } catch {
          // Wait for visibility or manual stop
        }
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      if (isAndroid) {
        stopVoiceRecording({ discardBgAudio: true });
        setChatError(
          "Could not start speech recognition on this browser. Please type your message instead.",
        );
      }
    }
  }

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;

    if (isListeningRef.current) {
      stopVoiceRecording({ discardBgAudio: true });
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setChatError(null);
    setInputText("");
    setInterimText("");
    interimTextRef.current = "";
    setStreaming(true);
    setStreamingReply("");
    setStreamingTraces([]);
    setActiveTool(null);

    localMsgCounter.current += 1;
    const userMsg: SproutMessage = {
      id: `local-${localMsgCounter.current}`,
      role: "user",
      content: trimmed,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);

    const restMatch = location.pathname.match(/^\/restaurants\/([^/]+)/);
    const currentRestaurantId = restMatch?.[1]
      ? decodeURIComponent(restMatch[1])
      : undefined;

    try {
      let accumulatedText = "";
      const collectedTraces: SproutToolTrace[] = [];
      let collectedFollowUps: string[] = [];

      await sproutApi.streamChat(
        {
          message: trimmed,
          conversationId: user ? activeConvIdRef.current : undefined,
          context: {
            currentPath: location.pathname,
            currentRestaurantId,
            activeHubTab: location.pathname.startsWith("/explore")
              ? activeTab
              : undefined,
            activeIngredients: location.pathname.startsWith("/explore")
              ? ingredients
              : undefined,
            selectedMood: location.pathname.startsWith("/explore")
              ? selectedMood
              : undefined,
          },
          ...(!user
            ? {
                history: nextHistory
                  .slice(-8)
                  .map((m) => ({ role: m.role, content: m.content })),
              }
            : {}),
        },
        (ev) => {
          if (controller.signal.aborted) return;

          if (ev.type === "session" && user) {
            activeConvIdRef.current = ev.conversationId;
            setConversationId(ev.conversationId);
            localStorage.setItem(
              activeConvStorageKey(user.id),
              ev.conversationId,
            );
          } else if (ev.type === "tool_start") {
            setActiveTool(ev.tool);
          } else if (ev.type === "tool_result") {
            setActiveTool(null);
            collectedTraces.push(ev.trace);
            setStreamingTraces([...collectedTraces]);
            if (
              ev.trace.tool === "add_to_cart" ||
              ev.trace.tool === "place_order" ||
              ev.trace.tool === "view_cart"
            ) {
              void refreshCart();
            }
          } else if (ev.type === "ui_action") {
            dispatchSproutAction(ev.action);
          } else if (ev.type === "follow_ups") {
            collectedFollowUps = ev.suggestions;
          } else if (ev.type === "navigate") {
            if (ev.path === "/cart") {
              openDrawer();
            } else {
              navigate(ev.path);
            }
          } else if (ev.type === "profile_updated") {
            void refreshProfile();
          } else if (ev.type === "stream_reset") {
            accumulatedText = "";
            setStreamingReply("");
          } else if (ev.type === "token") {
            accumulatedText += ev.content;
            setStreamingReply(accumulatedText);
          } else if (ev.type === "done") {
            if (user) {
              activeConvIdRef.current = ev.conversationId;
              setConversationId(ev.conversationId);
              localStorage.setItem(
                activeConvStorageKey(user.id),
                ev.conversationId,
              );
              sproutApi
                .listConversations()
                .then((res) => setConversations(res.conversations))
                .catch(() => {});
            }
            localMsgCounter.current += 1;
            const msgId = `assistant-${localMsgCounter.current}`;
            const followUps =
              collectedFollowUps.length > 0
                ? collectedFollowUps
                : ev.followUps;
            setMessages((prev) => [
              ...prev,
              {
                id: msgId,
                role: "assistant",
                content: ev.message,
                toolTraces: ev.toolTraces,
                followUps,
              },
            ]);
            setStreamingReply("");
            setStreamingTraces([]);
            if (autoSpeak && speechOutputSupported) {
              speakText(ev.message, msgId);
            }
          } else if (ev.type === "error") {
            setChatError(ev.message);
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setChatError(
        err instanceof ApiError
          ? err.message
          : "Sprout could not complete your request. Please try again.",
      );
    } finally {
      if (abortControllerRef.current === controller) {
        setStreaming(false);
        setActiveTool(null);
      }
    }
  }

  function handleInputKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!streaming && (inputText.trim() || interimText.trim())) {
        const combined = appendUniqueTranscript(inputText, interimText);
        void sendMessage(combined);
      }
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const combined = appendUniqueTranscript(inputText, interimText);
    if (isListeningRef.current) {
      stopVoiceRecording({ discardBgAudio: true });
    }
    void sendMessage(combined);
  }

  async function handleCardAddDish(dishId: string) {
    if (!user) {
      navigate("/login");
      setIsOpen(false);
      return;
    }
    try {
      await addItem(dishId, 1);
      await sendMessage(`I added dish ${dishId} to my cart. Please show my cart.`);
    } catch (err) {
      setChatError(
        err instanceof ApiError ? err.message : "Could not add dish to cart.",
      );
    }
  }

  async function handleConfirmPreview(
    confirmationId: string,
    requiresHighValue: boolean,
  ) {
    try {
      if (requiresHighValue) {
        const confirmed = window.confirm(
          "This order exceeds ₹2,000. Do you explicitly confirm placing this high-value order?",
        );
        if (!confirmed) return;
      }
      const res = await orderApi.place({
        confirmationId,
        confirmHighValue: requiresHighValue,
      });
      await refreshCart();
      localMsgCounter.current += 1;
      setMessages((prev) => [
        ...prev,
        {
          id: `order-${localMsgCounter.current}`,
          role: "assistant",
          content: `Order ${res.order.id} placed successfully for ₹${res.order.totalAmount}! Estimated delivery: ${res.order.etaMinutes} minutes.`,
        },
      ]);
      navigate(`/orders?placed=${encodeURIComponent(res.order.id)}`);
    } catch (err) {
      setChatError(
        err instanceof ApiError ? err.message : "Could not place order.",
      );
    }
  }

  async function handleCancelOrder(orderId: string) {
    try {
      await orderApi.cancel(orderId, "Cancelled via Sprout");
      localMsgCounter.current += 1;
      setMessages((prev) => [
        ...prev,
        {
          id: `cancel-${localMsgCounter.current}`,
          role: "assistant",
          content: `Order ${orderId} has been cancelled.`,
        },
      ]);
    } catch (err) {
      setChatError(
        err instanceof ApiError ? err.message : "Could not cancel order.",
      );
    }
  }

  async function handleNewChat() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    stopSpeaking();
    setStreaming(false);
    setActiveTool(null);
    setMessages([]);
    setStreamingReply("");
    setStreamingTraces([]);
    setChatError(null);
    setHistoryOpen(false);

    if (!user) {
      activeConvIdRef.current = undefined;
      setConversationId(undefined);
      return;
    }

    try {
      const res = await sproutApi.createConversation();
      activeConvIdRef.current = res.conversation.id;
      setConversationId(res.conversation.id);
      localStorage.setItem(activeConvStorageKey(user.id), res.conversation.id);
      setConversations((prev) => [
        res.conversation,
        ...prev.filter((c) => c.id !== res.conversation.id),
      ]);
    } catch {
      activeConvIdRef.current = undefined;
      setConversationId(undefined);
    }
  }

  async function handleSelectConversation(convId: string) {
    if (!user) return;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    stopSpeaking();
    setStreaming(false);
    setActiveTool(null);
    setStreamingReply("");
    setStreamingTraces([]);
    setChatError(null);
    setHistoryOpen(false);
    setLoadingConv(true);

    try {
      const detail = await sproutApi.getConversation(convId);
      activeConvIdRef.current = detail.conversation.id;
      setConversationId(detail.conversation.id);
      setMessages(detail.conversation.messages);
      localStorage.setItem(
        activeConvStorageKey(user.id),
        detail.conversation.id,
      );
    } catch {
      setChatError("Could not load that conversation.");
    } finally {
      setLoadingConv(false);
    }
  }

  const quickPrompts = user ? AUTH_QUICK_PROMPTS : GUEST_QUICK_PROMPTS;

  return (
    <div className="fixed right-4 bottom-20 z-40 flex flex-col items-end gap-3 sm:right-6 md:bottom-6">
      {isOpen && (
        <section
          role="dialog"
          aria-label="Chat with Sprout"
          className={`flex flex-col overflow-hidden rounded-3xl border border-surface-border bg-white shadow-elevated transition-all ${
            isExpanded
              ? "h-[82vh] w-[calc(100vw-2rem)] sm:w-[460px]"
              : "h-[74vh] max-h-[620px] w-[calc(100vw-2rem)] sm:w-[420px]"
          }`}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-surface-border bg-gradient-to-r from-sky-dome-50 via-white to-sprout-50 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-sky-dome-200 bg-sky-dome-50">
                <img
                  src={sproutMascot}
                  alt="Sprout"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display text-sm font-bold text-ink-950">
                    Sprout
                  </h2>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sprout-100 px-2 py-0.5 text-[10px] font-semibold text-sprout-800">
                    <span className="h-1.5 w-1.5 rounded-full bg-sprout-600" />
                    {user ? "AI Assistant" : "Guest Mode"}
                  </span>
                </div>
                <p className="whitespace-nowrap text-[11px] text-ink-500">
                  Your Smart Dining Companion
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {speechOutputSupported && (
                <button
                  type="button"
                  onClick={() => {
                    if (autoSpeak) stopSpeaking();
                    setAutoSpeak((v) => !v);
                  }}
                  title={autoSpeak ? "Disable voice replies" : "Enable voice replies"}
                  aria-label={autoSpeak ? "Disable voice replies" : "Enable voice replies"}
                  className={`rounded-lg p-1.5 transition ${
                    autoSpeak
                      ? "bg-sprout-100 text-sprout-800"
                      : "text-ink-500 hover:bg-white hover:text-ink-900"
                  }`}
                >
                  {autoSpeak ? (
                    <Volume2 className="h-4 w-4" />
                  ) : (
                    <VolumeX className="h-4 w-4" />
                  )}
                </button>
              )}
              {user && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen((v) => !v)}
                  title="Conversation history"
                  aria-label="Toggle conversation history"
                  className={`rounded-lg p-1.5 transition ${
                    historyOpen
                      ? "bg-sprout-100 text-sprout-800"
                      : "text-ink-500 hover:bg-white hover:text-ink-900"
                  }`}
                >
                  <History className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleNewChat()}
                title="New conversation"
                aria-label="Start new conversation"
                className="rounded-lg p-1.5 text-ink-500 transition hover:bg-white hover:text-ink-900"
              >
                <MessageSquarePlus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                aria-label={isExpanded ? "Compact view" : "Expand view"}
                title={isExpanded ? "Compact" : "Expand"}
                className="hidden rounded-lg p-1.5 text-ink-500 transition hover:bg-white hover:text-ink-900 sm:inline-flex"
              >
                {isExpanded ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Minimize Sprout chat"
                title="Minimize"
                className="rounded-lg p-1.5 text-ink-500 transition hover:bg-white hover:text-ink-900"
              >
                <Minus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setIsOpen(false);
                }}
                aria-label="Close Sprout chat"
                title="Close"
                className="rounded-lg p-1.5 text-ink-500 transition hover:bg-white hover:text-ink-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Conversation History Switcher */}
          {historyOpen && user && (
            <div className="max-h-48 overflow-y-auto border-b border-surface-border bg-surface-canvas px-3 py-2">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wide text-ink-500">
                  Recent Conversations
                </span>
                <button
                  type="button"
                  onClick={() => void handleNewChat()}
                  className="text-[11px] font-semibold text-sprout-700 hover:underline"
                >
                  + New Chat
                </button>
              </div>
              {conversations.length === 0 ? (
                <p className="py-2 text-xs text-ink-500">
                  No saved conversations yet.
                </p>
              ) : (
                <div className="space-y-1">
                  {conversations.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void handleSelectConversation(c.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                        c.id === conversationId
                          ? "bg-sprout-100 font-semibold text-sprout-900"
                          : "bg-white text-ink-800 hover:bg-sprout-50"
                      }`}
                    >
                      <span className="truncate">
                        {c.title || "New conversation"}
                      </span>
                      <span className="ml-2 shrink-0 text-[10px] text-ink-400">
                        {new Date(c.updatedAt).toLocaleDateString()}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Messages Body */}
          <div
            ref={scrollRef}
            className="flex-1 space-y-3 overflow-y-auto bg-surface-canvas/60 p-4 text-sm"
          >
            {loadingConv && (
              <div className="flex items-center gap-2 rounded-xl border border-surface-border bg-white px-3 py-2 text-xs text-ink-600">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sprout-600" />
                Loading conversation...
              </div>
            )}
            {messages.length === 0 && !streaming && (
              <div className="space-y-3">
                <div className="rounded-2xl rounded-tl-sm border border-surface-border bg-white p-3.5 shadow-xs">
                  {user ? (
                    <>
                      <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-sprout-700">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>
                          Profile active: {user.diet} · {user.city} · ₹
                          {user.budget}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-ink-700">
                        Hi {user.name.split(" ")[0]}! Ask me in English or
                        Hinglish to search dishes, navigate pages, start a group
                        order, or manage your cart &amp; orders.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-sprout-700">
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Welcome to Twiggy Genie</span>
                      </div>
                      <p className="text-xs leading-relaxed text-ink-700">
                        Hi! I&apos;m Sprout, your smart dining companion. I can
                        help you discover delicious food, explore restaurants,
                        and manage your orders. Sign in or create an account to
                        unlock your personalized dining experience!
                      </p>
                      <div className="mt-3 flex gap-2">
                        <Link
                          to="/login"
                          onClick={() => setIsOpen(false)}
                          className="rounded-xl bg-sprout-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sprout-700"
                        >
                          Sign In
                        </Link>
                        <Link
                          to="/register"
                          onClick={() => setIsOpen(false)}
                          className="rounded-xl border border-surface-border bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-surface-canvas"
                        >
                          Create Account
                        </Link>
                      </div>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {quickPrompts.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      onClick={() => void sendMessage(qp)}
                      className="rounded-full border border-surface-border bg-white px-3 py-1.5 text-[11px] font-medium text-ink-700 transition hover:border-sprout-300 hover:bg-sprout-50"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                {msg.role === "assistant" &&
                  msg.toolTraces &&
                  msg.toolTraces.length > 0 && (
                    <div className="mb-1.5 flex w-full flex-col gap-1">
                      {msg.toolTraces.map((trace) => (
                        <div
                          key={trace.id}
                          className="rounded-xl border border-surface-border bg-white/90 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="flex items-center gap-1.5">
                            {trace.ok ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sprout-600" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                            )}
                            <span className="font-mono font-semibold text-ink-900">
                              {trace.tool}
                            </span>
                            <span className="truncate text-ink-500">
                              — {trace.summary}
                            </span>
                          </div>
                          <ToolResultCards
                            trace={trace}
                            onQuickPrompt={(t) => void sendMessage(t)}
                            onAddDish={(id) => void handleCardAddDish(id)}
                            onConfirmPreview={(cid, hv) =>
                              void handleConfirmPreview(cid, hv)
                            }
                            onCancelOrder={(oid) => void handleCancelOrder(oid)}
                            onCloseChat={() => setIsOpen(false)}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "whitespace-pre-wrap rounded-tr-sm bg-sprout-600 text-white"
                      : "rounded-tl-sm border border-surface-border bg-white text-ink-900 shadow-xs"
                  }`}
                >
                  {msg.role === "user" ? (
                    msg.content
                  ) : (
                    <SafeMarkdown
                      content={
                        compactRedundantMenuText(msg.content, msg.toolTraces).text
                      }
                    />
                  )}
                  {msg.role === "assistant" && speechOutputSupported && (
                    <div className="mt-1.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => speakText(msg.content, msg.id)}
                        aria-label={
                          speakingMsgId === msg.id
                            ? "Stop speaking"
                            : "Listen to response"
                        }
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-ink-400 hover:bg-surface-canvas hover:text-sprout-700"
                      >
                        {speakingMsgId === msg.id ? (
                          <>
                            <VolumeX className="h-3 w-3 text-rose-600" />
                            Stop
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3 w-3" />
                            Listen
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {msg.role === "assistant" &&
                  msg.followUps &&
                  msg.followUps.length > 0 && (
                    <div className="mt-1.5 flex max-w-[92%] flex-wrap gap-1.5">
                      {msg.followUps.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          disabled={streaming}
                          onClick={() => void sendMessage(chip)}
                          className="rounded-full border border-sprout-200 bg-white px-2.5 py-1 text-[11px] font-medium text-sprout-800 transition hover:border-sprout-400 hover:bg-sprout-50 disabled:opacity-50"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  )}
              </div>
            ))}

            {streaming && (
              <div className="flex flex-col items-start gap-1.5">
                {streamingTraces.map((trace) => (
                  <div
                    key={trace.id}
                    className="w-full rounded-xl border border-surface-border bg-white px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center gap-1.5">
                      {trace.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sprout-600" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                      )}
                      <span className="font-mono font-semibold text-ink-900">
                        {trace.tool}
                      </span>
                      <span className="truncate text-ink-500">
                        — {trace.summary}
                      </span>
                    </div>
                    <ToolResultCards
                      trace={trace}
                      onQuickPrompt={(t) => void sendMessage(t)}
                      onAddDish={(id) => void handleCardAddDish(id)}
                      onConfirmPreview={(cid, hv) =>
                        void handleConfirmPreview(cid, hv)
                      }
                      onCancelOrder={(oid) => void handleCancelOrder(oid)}
                      onCloseChat={() => setIsOpen(false)}
                    />
                  </div>
                ))}

                {activeTool && (
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-sky-dome-200 bg-sky-dome-50 px-3 py-1.5 text-[11px] font-medium text-sky-dome-600">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <Wrench className="h-3 w-3" />
                    <span>Running {activeTool}...</span>
                  </div>
                )}

                {streamingReply && (
                  <div className="max-w-[90%] rounded-2xl rounded-tl-sm border border-surface-border bg-white px-3.5 py-2.5 text-xs leading-relaxed text-ink-900 shadow-xs">
                    <SafeMarkdown
                      isStreaming
                      content={
                        compactRedundantMenuText(streamingReply, streamingTraces)
                          .text
                      }
                    />
                  </div>
                )}
              </div>
            )}

            {chatError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {chatError}
              </div>
            )}
          </div>

          {/* Input Bar with Continuous Voice Composer */}
          <form
            onSubmit={handleSubmit}
            className="border-t border-surface-border bg-white p-3"
          >
            {isListening && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-sprout-200 bg-sprout-50/70 px-2.5 py-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <div
                    className="flex h-4 items-center gap-0.5"
                    aria-label="Microphone listening"
                  >
                    {[0, 1, 2, 3, 4].map((idx) => {
                      const baseH = 6 + Math.round(audioLevel * 8);
                      return (
                        <span
                          key={idx}
                          className="w-0.5 rounded-full bg-sprout-600 animate-voice-listen"
                          style={{
                            height: `${Math.min(14, baseH)}px`,
                            animationDelay: `${idx * 140}ms`,
                          }}
                        />
                      );
                    })}
                  </div>
                  <span className="truncate text-[11px] font-medium text-sprout-900">
                    {interimText
                      ? `Hearing: "${interimText}"`
                      : "Listening (edit anytime, click send when ready)"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => stopVoiceRecording()}
                  className="shrink-0 rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50"
                >
                  Stop
                </button>
              </div>
            )}

            {transcribingBg && (
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-sky-dome-600">
                <Loader2 className="h-3 w-3 animate-spin" />
                Transcribing background audio...
              </p>
            )}

            {bgFallbackNote && (
              <p className="mb-1.5 text-[11px] text-ink-500">
                {bgFallbackNote}
              </p>
            )}

            <div className="flex items-end gap-1.5 rounded-xl border border-surface-border bg-surface-canvas px-2.5 py-2 focus-within:border-sprout-500 focus-within:bg-white">
              <button
                type="button"
                disabled={streaming}
                onClick={() => void toggleListening()}
                aria-label={isListening ? "Stop voice input" : "Start voice input"}
                title={
                  speechInputSupported
                    ? isListening
                      ? "Stop recording"
                      : "Speak (English / Hinglish)"
                    : "Voice input unsupported in this browser"
                }
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                  isListening
                    ? "bg-rose-100 text-rose-600"
                    : "text-ink-500 hover:bg-white hover:text-sprout-700"
                }`}
              >
                {isListening ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                disabled={streaming}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleInputKeyDown}
                aria-label="Ask Sprout"
                placeholder={
                  user
                    ? "Ask Sprout (English or Hinglish)..."
                    : "Ask Sprout to explore restaurants or sign in..."
                }
                style={{ maxHeight: `${MAX_SPROUT_TEXTAREA_HEIGHT}px` }}
                className="min-h-[28px] min-w-0 flex-1 resize-none overflow-y-hidden break-words bg-transparent py-1 text-xs leading-5 text-ink-950 outline-none placeholder:text-ink-400 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={
                  streaming || (!inputText.trim() && !interimText.trim())
                }
                aria-label="Send message"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sprout-600 text-white transition hover:bg-sprout-700 disabled:bg-slate-200 disabled:text-slate-400"
              >
                {streaming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Single Floating Launcher */}
      <div className="group relative">
        <span
          role="tooltip"
          className="pointer-events-none absolute top-1/2 right-full mr-3 hidden -translate-y-1/2 whitespace-nowrap rounded-xl border border-surface-border bg-ink-950 px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-md transition group-hover:opacity-100 group-focus-within:opacity-100 sm:block"
        >
          Chat with Sprout
        </span>

        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-label="Chat with Sprout"
          aria-expanded={isOpen}
          title="Chat with Sprout"
          className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-sky-dome-50 shadow-elevated ring-2 ring-sprout-500/35 transition duration-200 hover:-translate-y-0.5 hover:scale-105 hover:ring-sprout-500/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
        >
          <img
            src={sproutMascot}
            alt="Sprout assistant launcher"
            className="h-full w-full object-cover object-top"
          />
        </button>
      </div>
    </div>
  );
}
