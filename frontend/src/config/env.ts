export const env = {
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001').replace(/\/+$/, ''),
  // Demo sign-in is strictly restricted to non-production builds and disabled when VITE_DEMO_MODE=false.
  demoModeAllowed: !import.meta.env.PROD && import.meta.env.VITE_DEMO_MODE !== 'false',
};
