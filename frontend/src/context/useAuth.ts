import { createContext, useContext } from "react";
import type {
  Address,
  LoginPayload,
  RegisterPayload,
  User,
} from "../types/auth";

export interface AuthContextValue {
  user: User | null;
  addresses: Address[];
  token: string | null;
  isLoading: boolean;
  login: (payload: LoginPayload) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  setUser: (user: User) => void;
  setAddresses: (addresses: Address[]) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}
