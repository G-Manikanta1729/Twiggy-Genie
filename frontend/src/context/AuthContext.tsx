import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  authApi,
  getStoredToken,
  setStoredToken,
  setUnauthorizedHandler,
} from "../lib/api";
import type {
  Address,
  LoginPayload,
  RegisterPayload,
  User,
} from "../types/auth";
import { AuthContext, type AuthContextValue } from "./useAuth";

const AUTH_CHANNEL_NAME = "twiggy_genie_auth";

type AuthBroadcastMessage =
  | { type: "AUTH_LOGIN"; token: string }
  | { type: "AUTH_LOGOUT" };

function broadcastAuth(message: AuthBroadcastMessage): void {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
      ch.postMessage(message);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const clearSession = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setAddresses([]);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  const refreshProfile = useCallback(async () => {
    const profile = await authApi.getMe();
    setUser(profile.user);
    setAddresses(profile.addresses);
  }, []);

  // Restore session on mount (supports both HttpOnly cookie and stored token)
  useEffect(() => {
    let cancelled = false;

    authApi
      .getMe()
      .then((profile) => {
        if (!cancelled) {
          setUser(profile.user);
          setAddresses(profile.addresses);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearSession();
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, clearSession]);

  // Cross-tab synchronization via BroadcastChannel + localStorage storage events
  useEffect(() => {
    let channel: BroadcastChannel | null = null;

    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent<AuthBroadcastMessage>) => {
        if (event.data?.type === "AUTH_LOGOUT") {
          clearSession();
        } else if (event.data?.type === "AUTH_LOGIN") {
          setStoredToken(event.data.token);
          setToken(event.data.token);
        }
      };
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === "twiggy_genie_token") {
        if (!event.newValue) {
          clearSession();
        } else {
          setToken(event.newValue);
        }
      }
    };

    const onFocus = () => {
      if (getStoredToken()) {
        authApi
          .getMe()
          .then((profile) => {
            setUser(profile.user);
            setAddresses(profile.addresses);
          })
          .catch(() => {
            clearSession();
          });
      }
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onFocus);

    return () => {
      channel?.close();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onFocus);
    };
  }, [clearSession]);

  const login = useCallback(async (payload: LoginPayload) => {
    const result = await authApi.login(payload);
    setStoredToken(result.token);
    setToken(result.token);
    setUser(result.user);
    setIsLoading(false);
    broadcastAuth({ type: "AUTH_LOGIN", token: result.token });
    const profile = await authApi.getMe();
    setAddresses(profile.addresses);
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    const result = await authApi.register(payload);
    setStoredToken(result.token);
    setToken(result.token);
    setUser(result.user);
    setAddresses([]);
    setIsLoading(false);
    broadcastAuth({ type: "AUTH_LOGIN", token: result.token });
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear local session regardless of network/token state
    } finally {
      clearSession();
      broadcastAuth({ type: "AUTH_LOGOUT" });
    }
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      addresses,
      token,
      isLoading,
      login,
      register,
      logout,
      refreshProfile,
      setUser,
      setAddresses,
    }),
    [
      user,
      addresses,
      token,
      isLoading,
      login,
      register,
      logout,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
