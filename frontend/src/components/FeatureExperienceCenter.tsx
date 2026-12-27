import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Film,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import {
  FEATURE_SHOWCASE_CATEGORIES,
  FEATURE_SHOWCASE_ITEMS,
  type FeatureShowcaseItem,
  type ShowcaseCategoryId,
} from "../data/featureShowcase";

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function FeatureExperienceCenter() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [selectedId, setSelectedId] = useState<string>(
    FEATURE_SHOWCASE_ITEMS[0].id,
  );
  const [expandedCategories, setExpandedCategories] = useState<
    Record<ShowcaseCategoryId, boolean>
  >({
    discover: true,
    ordering: true,
    ai: true,
    group: true,
    insights: true,
  });

  const [videoLoading, setVideoLoading] = useState(true);
  const [videoError, setVideoError] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(() =>
    prefersReducedMotion(),
  );
  // Start muted on initial load so audio never plays unexpectedly before user interaction
  const [isMuted, setIsMuted] = useState(true);
  const [volume, setVolume] = useState(0.9);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const selectedFeature: FeatureShowcaseItem = useMemo(
    () =>
      FEATURE_SHOWCASE_ITEMS.find((item) => item.id === selectedId) ??
      FEATURE_SHOWCASE_ITEMS[0],
    [selectedId],
  );

  const groupedCategories = useMemo(
    () =>
      FEATURE_SHOWCASE_CATEGORIES.map((cat) => ({
        ...cat,
        items: FEATURE_SHOWCASE_ITEMS.filter((item) => item.categoryId === cat.id),
      })).filter((cat) => cat.items.length > 0),
    [],
  );

  const syncAudioToVideo = useCallback(
    (shouldPlay: boolean) => {
      const videoEl = videoRef.current;
      const audioEl = audioRef.current;
      if (!videoEl || !audioEl || audioError) return;

      audioEl.muted = isMuted;
      audioEl.volume = volume;

      const targetTime = videoEl.currentTime;
      if (
        Number.isFinite(audioEl.duration) &&
        targetTime >= audioEl.duration
      ) {
        audioEl.pause();
        return;
      }

      if (Math.abs(audioEl.currentTime - targetTime) > 0.25) {
        audioEl.currentTime = targetTime;
      }

      if (shouldPlay && !isMuted) {
        const p = audioEl.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => {
            // Browser blocked unmuted audio autoplay; keep video playing and allow user click
          });
        }
      } else if (!shouldPlay) {
        audioEl.pause();
      }
    },
    [audioError, isMuted, volume],
  );

  // Apply mute/volume changes immediately to active audio element
  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;
    audioEl.muted = isMuted;
    audioEl.volume = volume;
  }, [isMuted, volume]);

  // Autoplay selected video (muted initially; unmuted after user interacts)
  useEffect(() => {
    const el = videoRef.current;
    if (!el || selectedFeature.recordingStatus !== "recorded") {
      return;
    }

    if (prefersReducedMotion()) {
      return;
    }

    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        setAutoplayBlocked(true);
      });
    }
  }, [selectedFeature]);

  // Stop video & narration when navigating away / unmounting
  useEffect(() => {
    const v = videoRef.current;
    const a = audioRef.current;
    return () => {
      v?.pause();
      a?.pause();
    };
  }, [selectedFeature.id]);

  function toggleCategory(catId: ShowcaseCategoryId) {
    setExpandedCategories((prev) => ({
      ...prev,
      [catId]: !prev[catId],
    }));
  }

  function handleSelectFeature(item: FeatureShowcaseItem) {
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    setVideoLoading(item.recordingStatus === "recorded");
    setVideoError(false);
    setAudioError(false);
    setAutoplayBlocked(prefersReducedMotion());
    // Clicking a feature is an explicit user gesture: unmute narration so it plays in sync
    setIsMuted(false);
    setSelectedId(item.id);
    setExpandedCategories((prev) => ({
      ...prev,
      [item.categoryId]: true,
    }));
  }

  function handleManualPlay() {
    const el = videoRef.current;
    if (!el) return;
    setIsMuted(false);
    el.play()
      .then(() => {
        setAutoplayBlocked(false);
        const audioEl = audioRef.current;
        if (audioEl && !audioError) {
          audioEl.muted = false;
          audioEl.volume = volume;
          audioEl.currentTime = el.currentTime;
          audioEl.play().catch(() => {});
        }
      })
      .catch(() => setAutoplayBlocked(true));
  }

  function handleReplay() {
    const el = videoRef.current;
    const audioEl = audioRef.current;
    if (!el) return;
    setIsMuted(false);
    el.currentTime = 0;
    if (audioEl && !audioError) {
      audioEl.currentTime = 0;
      audioEl.muted = false;
      audioEl.volume = volume;
    }
    el.play()
      .then(() => {
        setAutoplayBlocked(false);
        audioEl?.play().catch(() => {});
      })
      .catch(() => setAutoplayBlocked(true));
  }

  function handleToggleMute() {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    const videoEl = videoRef.current;
    const audioEl = audioRef.current;
    if (!audioEl || audioError) return;
    audioEl.muted = nextMuted;
    if (!nextMuted && videoEl && !videoEl.paused) {
      audioEl.currentTime = videoEl.currentTime;
      audioEl.play().catch(() => {});
    } else if (nextMuted) {
      audioEl.pause();
    }
  }

  function handleTryFeature() {
    videoRef.current?.pause();
    audioRef.current?.pause();
    if (selectedFeature.requiresAuth && !user) {
      navigate("/login", { state: { from: selectedFeature.route } });
      return;
    }
    navigate(selectedFeature.route);
  }

  return (
    <section
      aria-labelledby="feature-experience-heading"
      className="mt-10 rounded-3xl border border-surface-border bg-white/95 p-5 shadow-card sm:p-8"
    >
      {/* Section Header */}
      <div className="max-w-2xl">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-sprout-50 px-3 py-1 text-xs font-semibold text-sprout-700 ring-1 ring-sprout-200">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Interactive Product Showcase</span>
        </div>
        <h2
          id="feature-experience-heading"
          className="mt-3 font-display text-2xl font-extrabold tracking-tight text-ink-950 sm:text-3xl"
        >
          Explore Twiggy Genie in Action
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-500 sm:text-base">
          Discover how Twiggy Genie makes everyday food decisions smarter,
          safer, and more social.
        </p>
      </div>

      {/* Main Two-Panel Showcase */}
      <div className="mt-7 grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left Panel: Category & Feature Selector */}
        <nav
          aria-label="Feature categories"
          className="lg:col-span-4 lg:max-h-[540px] lg:overflow-y-auto lg:pr-1"
        >
          <div className="space-y-2.5">
            {groupedCategories.map((category) => {
              const isExpanded = expandedCategories[category.id];
              return (
                <div
                  key={category.id}
                  className="rounded-2xl border border-surface-border bg-surface-canvas/60"
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleCategory(category.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-2xl px-4 py-3 text-left text-xs font-bold uppercase tracking-wide text-ink-700 transition hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
                  >
                    <span>{category.label}</span>
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-ink-400" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" />
                    )}
                  </button>

                  {isExpanded && (
                    <div className="space-y-1 px-2.5 pb-2.5">
                      {category.items.map((item) => {
                        const isSelected = item.id === selectedFeature.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => handleSelectFeature(item)}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600 ${
                              isSelected
                                ? "bg-sprout-600 font-semibold text-white shadow-xs"
                                : "font-medium text-ink-700 hover:bg-white hover:text-ink-950"
                            }`}
                          >
                            <span className="line-clamp-1">{item.title}</span>
                            {isSelected && (
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-white"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        {/* Right Panel: Video Player + Synchronized Narration + Details + CTA */}
        <div className="lg:col-span-8">
          <div className="overflow-hidden rounded-2xl border border-surface-border bg-ink-950 shadow-card">
            <div className="relative aspect-video w-full bg-ink-950">
              {selectedFeature.recordingStatus === "recorded" && !videoError ? (
                <>
                  <video
                    key={selectedFeature.id}
                    ref={videoRef}
                    src={selectedFeature.video}
                    poster={selectedFeature.poster}
                    controls
                    muted
                    playsInline
                    preload="metadata"
                    aria-label={`${selectedFeature.title} demonstration video`}
                    onLoadedData={() => setVideoLoading(false)}
                    onCanPlay={() => setVideoLoading(false)}
                    onPlay={() => syncAudioToVideo(true)}
                    onPause={() => syncAudioToVideo(false)}
                    onSeeked={() =>
                      syncAudioToVideo(!videoRef.current?.paused)
                    }
                    onTimeUpdate={() => {
                      const v = videoRef.current;
                      const a = audioRef.current;
                      if (
                        v &&
                        a &&
                        !v.paused &&
                        !a.paused &&
                        Math.abs(a.currentTime - v.currentTime) > 0.35
                      ) {
                        a.currentTime = v.currentTime;
                      }
                    }}
                    onEnded={() => audioRef.current?.pause()}
                    onError={() => {
                      setVideoLoading(false);
                      setVideoError(true);
                      audioRef.current?.pause();
                    }}
                    className="h-full w-full object-contain"
                  />

                  <audio
                    key={`audio-${selectedFeature.id}`}
                    ref={audioRef}
                    src={selectedFeature.audio}
                    preload="metadata"
                    onError={() => setAudioError(true)}
                  />

                  {videoLoading && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-ink-950/35">
                      <span className="inline-flex items-center gap-2 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-ink-900 shadow-sm">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-sprout-600" />
                        Loading demo…
                      </span>
                    </div>
                  )}

                  {autoplayBlocked && !videoLoading && (
                    <button
                      type="button"
                      onClick={handleManualPlay}
                      aria-label={`Play ${selectedFeature.title} video with narration`}
                      className="absolute inset-0 flex items-center justify-center bg-ink-950/25 transition hover:bg-ink-950/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-400"
                    >
                      <span className="inline-flex items-center gap-2 rounded-full bg-sprout-600 px-5 py-2.5 text-sm font-semibold text-white shadow-elevated">
                        <Play className="h-4 w-4 fill-current" />
                        Play with Narration
                      </span>
                    </button>
                  )}
                </>
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-ink-200">
                  <Film className="h-8 w-8 text-ink-400" aria-hidden="true" />
                  <p className="text-sm font-semibold text-white">
                    Demo video is currently unavailable
                  </p>
                  <p className="max-w-md text-xs text-ink-400">
                    You can still open and explore {selectedFeature.title}{" "}
                    directly in Twiggy Genie below.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Feature Description & Audio/Navigation Controls */}
          <div className="mt-4 flex flex-col gap-4 rounded-2xl border border-surface-border bg-surface-canvas/70 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg font-bold text-ink-950">
                {selectedFeature.title}
              </h3>
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-500">
                {selectedFeature.description}
              </p>
            </div>

            <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:min-w-[248px]">
              {selectedFeature.recordingStatus === "recorded" && !videoError && (
                <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  {!audioError && (
                    <div className="inline-flex h-9 flex-1 items-center justify-between gap-2 rounded-xl border border-surface-border bg-white px-2.5 sm:flex-none">
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        aria-label={
                          isMuted ? "Unmute narration" : "Mute narration"
                        }
                        title={isMuted ? "Unmute narration" : "Mute narration"}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-700 transition hover:text-sprout-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
                      >
                        {isMuted ? (
                          <VolumeX className="h-4 w-4 text-ink-400" />
                        ) : (
                          <Volume2 className="h-4 w-4 text-sprout-600" />
                        )}
                        <span>{isMuted ? "Muted" : "Narration"}</span>
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={isMuted ? 0 : volume}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          setVolume(next);
                          if (next > 0 && isMuted) {
                            setIsMuted(false);
                            const videoEl = videoRef.current;
                            const audioEl = audioRef.current;
                            if (audioEl && videoEl && !videoEl.paused) {
                              audioEl.currentTime = videoEl.currentTime;
                              audioEl.play().catch(() => {});
                            }
                          } else if (next === 0) {
                            setIsMuted(true);
                            audioRef.current?.pause();
                          }
                        }}
                        aria-label="Narration volume"
                        className="h-1.5 w-14 cursor-pointer accent-sprout-600"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleReplay}
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-surface-border bg-white px-3 text-xs font-semibold text-ink-700 transition hover:border-sprout-300 hover:text-ink-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Replay
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleTryFeature}
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-sprout-600 px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-sprout-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
              >
                <span>
                  {selectedFeature.requiresAuth && !user
                    ? "Sign in to Try"
                    : "Try This Feature"}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
