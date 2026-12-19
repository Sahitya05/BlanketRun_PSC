import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api, clearTokens, setTokens } from "./api";
import type { User } from "./types";

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (payload: Record<string, unknown>) => Promise<User>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<User | null>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  async function refreshMe() {
    try {
      const { data } = await api.get<User>("/auth/me");
      setUser(data);
      return data;
    } catch {
      setUser(null);
      return null;
    }
  }

  useEffect(() => {
    refreshMe().finally(() => setLoading(false));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      async login(email, password) {
        const { data } = await api.post("/auth/login", { email, password });
        setTokens(data.access_token, data.refresh_token);
        const me = await api.get<User>("/auth/me");
        setUser(me.data);
        return me.data;
      },
      async register(payload) {
        const { data } = await api.post<User>("/auth/register", payload);
        const login = await api.post("/auth/login", {
          email: payload.email,
          password: payload.password,
        });
        setTokens(login.data.access_token, login.data.refresh_token);
        const me = await api.get<User>("/auth/me");
        setUser(me.data);
        return data;
      },
      async logout() {
        const refresh = localStorage.getItem("blanketrun.refresh");
        try {
          if (refresh) await api.post("/auth/logout", { refresh_token: refresh });
        } finally {
          clearTokens();
          setUser(null);
        }
      },
      refreshMe,
    }),
    [user, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
