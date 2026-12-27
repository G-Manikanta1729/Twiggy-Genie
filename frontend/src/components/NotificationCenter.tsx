import { Bell, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { notificationsApi, type NotificationItem } from "../lib/api";
import {
  initNotificationAudioUnlock,
  playNotificationChime,
} from "../utils/notificationSound";

export const TOAST_DURATION_MS = 30_000;

interface ToastEntry {
  notification: NotificationItem;
  timerId: number;
}

export function NotificationCenter() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState<ToastEntry[]>([]);

  const notifRef = useRef<HTMLDivElement | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedUserRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.notification.id !== id));
  }, []);

  const clearAllToasts = useCallback(() => {
    for (const timer of timersRef.current.values()) {
      window.clearTimeout(timer);
    }
    timersRef.current.clear();
    setToasts([]);
  }, []);

  const loadNotifications = useCallback(async () => {
    if (!user || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await notificationsApi.list();
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);

      // Initial load for this user: record all existing IDs silently (no sound, no popup)
      if (initializedUserRef.current !== user.id) {
        initializedUserRef.current = user.id;
        seenIdsRef.current = new Set(res.notifications.map((n) => n.id));
        return;
      }

      // Subsequent polls: detect genuinely new unseen notifications
      const newlyArrived: NotificationItem[] = [];
      for (const n of res.notifications) {
        if (!seenIdsRef.current.has(n.id)) {
          seenIdsRef.current.add(n.id);
          newlyArrived.push(n);
        }
      }

      if (newlyArrived.length > 0) {
        playNotificationChime();
        setToasts((prev) => {
          const existingIds = new Set(prev.map((t) => t.notification.id));
          const additions: ToastEntry[] = [];
          for (const item of newlyArrived) {
            if (existingIds.has(item.id)) continue;
            const timerId = window.setTimeout(() => {
              timersRef.current.delete(item.id);
              setToasts((curr) =>
                curr.filter((t) => t.notification.id !== item.id),
              );
            }, TOAST_DURATION_MS);
            timersRef.current.set(item.id, timerId);
            additions.push({ notification: item, timerId });
          }
          return [...additions, ...prev];
        });
      }
    } catch {
      // Silent background poll fallback
    } finally {
      inFlightRef.current = false;
    }
  }, [user]);

  useEffect(() => {
    initNotificationAudioUnlock();
  }, []);

  useEffect(() => {
    if (!user) {
      const t = window.setTimeout(() => {
        initializedUserRef.current = null;
        seenIdsRef.current.clear();
        setNotifications([]);
        setUnreadCount(0);
        setNotifOpen(false);
        clearAllToasts();
      }, 0);
      return () => window.clearTimeout(t);
    }

    const t = window.setTimeout(() => {
      void loadNotifications();
    }, 0);
    const interval = window.setInterval(() => {
      void loadNotifications();
    }, 15000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
    };
  }, [user, loadNotifications, clearAllToasts]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (!notifOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onEsc);
    };
  }, [notifOpen]);

  if (!user) return null;

  function handleNotificationClick(n: NotificationItem, isFromToast: boolean) {
    if (isFromToast) {
      dismissToast(n.id);
    } else if (!n.isRead) {
      void notificationsApi.markRead(n.id).then(() => loadNotifications());
    }
    setNotifOpen(false);
    if (n.orderId) {
      navigate("/orders");
    } else if (n.restaurantId) {
      navigate(`/restaurants/${n.restaurantId}`);
    } else {
      setNotifOpen(true);
    }
  }

  return (
    <>
      <div ref={notifRef} className="relative">
        <button
          type="button"
          onClick={() => {
            setNotifOpen((v) => !v);
            if (!notifOpen) void loadNotifications();
          }}
          aria-label="Notifications"
          aria-expanded={notifOpen}
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-surface-border bg-white text-ink-700 transition hover:border-sprout-300 hover:text-sprout-700"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
              {unreadCount}
            </span>
          )}
        </button>

        {notifOpen && (
          <div
            role="dialog"
            aria-label="Notifications"
            className="absolute right-0 mt-2 w-80 origin-top-right rounded-2xl border border-surface-border bg-white p-3 shadow-elevated"
          >
            <div className="flex items-center justify-between border-b border-surface-border pb-2">
              <span className="font-display text-sm font-bold text-ink-950">
                Notifications
              </span>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await notificationsApi.markAllRead();
                    await loadNotifications();
                  }}
                  className="text-[11px] font-semibold text-sprout-700 hover:underline"
                >
                  Mark all read
                </button>
              )}
            </div>
            <div className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
              {notifications.length === 0 ? (
                <p className="py-6 text-center text-xs text-ink-500">
                  No notifications yet.
                </p>
              ) : (
                notifications.slice(0, 12).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleNotificationClick(n, false)}
                    className={`w-full rounded-xl p-2.5 text-left text-xs transition ${
                      n.isRead
                        ? "bg-surface-canvas/50 text-ink-600 hover:bg-surface-canvas"
                        : "bg-sprout-50/70 text-ink-950 ring-1 ring-sprout-200 hover:bg-sprout-50"
                    }`}
                  >
                    <p className="font-bold">{n.title}</p>
                    <p className="mt-0.5 text-[11px]">{n.message}</p>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Top-Right Temporary 30-Second Notification Popups */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-label="New notifications"
          className="pointer-events-none fixed top-16 right-3 z-50 flex w-[calc(100vw-1.5rem)] max-w-sm flex-col gap-2 sm:right-5"
        >
          {toasts.map(({ notification }) => (
            <div
              key={notification.id}
              role="status"
              className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-sprout-200 bg-white/95 p-3.5 shadow-elevated backdrop-blur-md transition-all"
            >
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sprout-100 text-sprout-700">
                <Bell className="h-4 w-4" />
              </span>
              <button
                type="button"
                onClick={() => handleNotificationClick(notification, true)}
                className="min-w-0 flex-1 text-left"
              >
                <p className="truncate font-display text-xs font-bold text-ink-950">
                  {notification.title}
                </p>
                <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-600">
                  {notification.message}
                </p>
              </button>
              <button
                type="button"
                onClick={() => dismissToast(notification.id)}
                aria-label={`Dismiss ${notification.title}`}
                className="shrink-0 rounded-lg p-1 text-ink-400 transition hover:bg-surface-canvas hover:text-ink-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
