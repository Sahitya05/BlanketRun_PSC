import {
  apiClient,
  tokenStorage,
  normalizeApiError,
  ApiError,
  setOnUnauthorizedHandler,
} from "../api/client";

export {
  tokenStorage,
  normalizeApiError,
  ApiError,
  setOnUnauthorizedHandler,
};

export const api = apiClient;

export function getAccessToken(): string | null {
  return tokenStorage.getAccessToken();
}

export function setTokens(access: string, refresh: string): void {
  tokenStorage.setTokens(access, refresh);
}

export function clearTokens(): void {
  tokenStorage.clear();
}