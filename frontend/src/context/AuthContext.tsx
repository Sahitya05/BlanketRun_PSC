import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi } from '../api/endpoints';
import { normalizeApiError, setOnUnauthorizedHandler, tokenStorage } from '../api/client';
import type { User } from '../types/api';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  loginWithPassword: (email: string, password: string) => Promise<User>;
  loginWithDemo: (userId: string) => Promise<User>;
  registerAccount: (payload: { name: string; email: string; password: string }) => Promise<string>;
  confirmAccount: (payload: { email: string; code: string }) => Promise<string>;
  resendConfirmationCode: (email: string) => Promise<string>;
  requestPasswordReset: (email: string) => Promise<string>;
  confirmPasswordReset: (payload: { email: string; code: string; new_password: string }) => Promise<string>;
  refreshProfile: () => Promise<User | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);

  const handleUnauthorized = useCallback(() => {
    tokenStorage.clear();
    setUser(null);
    setSessionExpired(true);
  }, []);

  useEffect(() => {
    setOnUnauthorizedHandler(handleUnauthorized);
    return () => setOnUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  const refreshProfile = useCallback(async (): Promise<User | null> => {
    const token = tokenStorage.getAccessToken();
    if (!token) {
      setUser(null);
      return null;
    }
    try {
      // Authoritative role and scope ALWAYS come from GET /me, never from storage.
      const profile = await authApi.getMe();
      setUser(profile);
      setSessionExpired(false);
      return profile;
    } catch {
      tokenStorage.clear();
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!tokenStorage.getAccessToken()) {
        if (active) setLoading(false);
        return;
      }
      await refreshProfile();
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [refreshProfile]);

  const loginWithPassword = useCallback(async (email: string, password: string): Promise<User> => {
    const tokens = await authApi.login({ email, password });
    tokenStorage.setTokens(tokens.access_token, tokens.refresh_token);
    try {
      const profile = await authApi.getMe();
      setUser(profile);
      setSessionExpired(false);
      return profile;
    } catch (err) {
      tokenStorage.clear();
      setUser(null);
      throw normalizeApiError(err);
    }
  }, []);

  const loginWithDemo = useCallback(async (userId: string): Promise<User> => {
    const res = await authApi.demoLogin(userId);
    tokenStorage.setTokens(res.access_token, res.refresh_token);
    // Verify profile & role directly from /me rather than trusting cached payloads.
    const profile = await authApi.getMe();
    setUser(profile);
    setSessionExpired(false);
    return profile;
  }, []);

  const registerAccount = useCallback(
    async (payload: { name: string; email: string; password: string }): Promise<string> => {
      const res = await authApi.register(payload);
      return res.message;
    },
    [],
  );

  const confirmAccount = useCallback(
    async (payload: { email: string; code: string }): Promise<string> => {
      const res = await authApi.confirm(payload);
      return res.message;
    },
    [],
  );

  const resendConfirmationCode = useCallback(async (email: string): Promise<string> => {
    const res = await authApi.resendConfirmation(email);
    return res.message;
  }, []);

  const requestPasswordReset = useCallback(async (email: string): Promise<string> => {
    const res = await authApi.forgotPassword(email);
    return res.message;
  }, []);

  const confirmPasswordReset = useCallback(
    async (payload: { email: string; code: string; new_password: string }): Promise<string> => {
      const res = await authApi.resetPassword(payload);
      return res.message;
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      if (tokenStorage.getAccessToken()) {
        await authApi.logout();
      }
    } catch {
      // Best effort: always clear client session even if server sign-out fails
    } finally {
      tokenStorage.clear();
      setUser(null);
      setSessionExpired(false);
    }
  }, []);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        sessionExpired,
        clearSessionExpired,
        loginWithPassword,
        loginWithDemo,
        registerAccount,
        confirmAccount,
        resendConfirmationCode,
        requestPasswordReset,
        confirmPasswordReset,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
