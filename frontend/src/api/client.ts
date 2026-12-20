import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { env } from '../config/env';
import type { BackendErrorPayload } from '../types/api';

const ACCESS_TOKEN_KEY = 'blanketrun_access_token';
const REFRESH_TOKEN_KEY = 'blanketrun_refresh_token';

// Only tokens are kept in sessionStorage; role and profile are NEVER stored or trusted client-side.
export const tokenStorage = {
  getAccessToken(): string | null {
    try {
      return window.sessionStorage.getItem(ACCESS_TOKEN_KEY);
    } catch {
      return null;
    }
  },
  getRefreshToken(): string | null {
    try {
      return window.sessionStorage.getItem(REFRESH_TOKEN_KEY);
    } catch {
      return null;
    }
  },
  setTokens(accessToken: string, refreshToken?: string | null): void {
    try {
      window.sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
      if (refreshToken) {
        window.sessionStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
      }
    } catch {
      // ignore storage errors in restricted environments
    }
  },
  clear(): void {
    try {
      window.sessionStorage.removeItem(ACCESS_TOKEN_KEY);
      window.sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    } catch {
      // ignore
    }
  },
};

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  requestId?: string;

  constructor(
    message: string,
    status: number,
    code = 'api_error',
    details?: Record<string, unknown>,
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<BackendErrorPayload>;
    if (!axiosErr.response) {
      if (axiosErr.code === 'ECONNABORTED') {
        return new ApiError('The request timed out. Please try again.', 408, 'timeout');
      }
      return new ApiError(
        'Cannot reach the BlanketRun API server. Verify it is running and reachable.',
        0,
        'network_error',
      );
    }
    const { status, data } = axiosErr.response;
    const msg = data?.error?.message || axiosErr.message || 'An unexpected error occurred';
    const code = data?.error?.code || 'api_error';
    return new ApiError(msg, status, code, data?.error?.details, data?.request_id);
  }
  if (error instanceof Error) {
    return new ApiError(error.message, 0, 'unknown_error');
  }
  return new ApiError('An unexpected error occurred', 0, 'unknown_error');
}

type UnauthorizedHandler = () => void;
let onUnauthorizedHandler: UnauthorizedHandler | null = null;

export function setOnUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorizedHandler = handler;
}

export const apiClient = axios.create({
  baseURL: env.apiBaseUrl,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

interface RetryConfig extends InternalAxiosRequestConfig {
  _retried?: boolean;
  _skipAuthRefresh?: boolean;
}

let refreshPromise: Promise<string | null> | null = null;

async function attemptTokenRefresh(): Promise<string | null> {
  const refreshToken = tokenStorage.getRefreshToken();
  if (!refreshToken) return null;

  if (!refreshPromise) {
    refreshPromise = axios
      .post<{ access_token: string; expires_in: number }>(
        `${env.apiBaseUrl}/auth/refresh`,
        { refresh_token: refreshToken },
        { timeout: 15000, headers: { 'Content-Type': 'application/json' } },
      )
      .then((res) => {
        const nextToken = res.data?.access_token;
        if (nextToken) {
          tokenStorage.setTokens(nextToken);
          return nextToken;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
}


apiClient.interceptors.request.use((config) => {
  const url = config.url || "";

  const isPublicAuthCall =
  url.endsWith('/auth/login') ||
  url.endsWith('/auth/register') ||
  url.endsWith('/auth/confirm') ||
  url.endsWith('/auth/resend-confirmation') ||
  url.endsWith('/auth/forgot-password') ||
  url.endsWith('/auth/reset-password') ||
  url.endsWith('/auth/refresh') ||
  url.endsWith('/auth/demo-login');

  if (isPublicAuthCall) {
    delete config.headers.Authorization;
    return config;
  }

  const token = tokenStorage.getAccessToken();

  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});


apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<BackendErrorPayload>) => {
    const config = error.config as RetryConfig | undefined;
    const status = error.response?.status;
    const url = config?.url || '';

    const isPublicAuthCall =
      url.endsWith('/auth/login') ||
      url.endsWith('/auth/register') ||
      url.endsWith('/auth/confirm') ||
      url.endsWith('/auth/refresh') ||
      url.endsWith('/auth/demo-login');

    if (status === 401 && config && !config._retried && !config._skipAuthRefresh && !isPublicAuthCall) {
      const nextToken = await attemptTokenRefresh();
      if (nextToken) {
        config._retried = true;
        config.headers.Authorization = `Bearer ${nextToken}`;
        return apiClient.request(config);
      }
      tokenStorage.clear();
      onUnauthorizedHandler?.();
    }

    return Promise.reject(normalizeApiError(error));
  },
);
