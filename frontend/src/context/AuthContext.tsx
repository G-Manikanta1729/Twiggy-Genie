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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredToken()));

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
    const activeToken = getStoredToken();
    if (!activeToken) {
      clearSession();
      return;
    }
    const profile = await authApi.getMe();
    setUser(profile.user);
    setAddresses(profile.addresses);
  }, [clearSession]);

  useEffect(() => {
    if (!token) return;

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

  const login = useCallback(async (payload: LoginPayload) => {
    const result = await authApi.login(payload);
    setStoredToken(result.token);
    setToken(result.token);
    setUser(result.user);
    setIsLoading(false);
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
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await authApi.logout();
      }
    } catch {
      // Clear local session regardless of network/token state
    } finally {
      clearSession();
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
