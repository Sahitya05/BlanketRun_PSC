# BlanketRun Frontend

React + TypeScript + Vite + Tailwind CSS web application for **BlanketRun** (*Smart Winter Donation & Delivery Network*), integrated with the Phases 1–4 Python backend API.

## Prerequisites

- **Node.js** 20+ (tested with Node 24.16.0 / npm 11.13.0)
- **BlanketRun Backend** running locally (see root [README.md](../README.md)) or deployed behind API Gateway

## Installation

```powershell
cd frontend
npm install
```

## Environment Configuration

Copy `.env.example` to `.env` if you need to override the backend API URL:

```env
VITE_API_BASE_URL=http://localhost:3001
```

- `VITE_API_BASE_URL`: Base URL of the BlanketRun REST API (defaults to `http://localhost:3001`, which matches the backend's default `CORS_ALLOWED_ORIGINS=http://localhost:5173`).
- Never place Cognito client secrets, AWS access keys, or private credentials in `VITE_*` variables.

## Development Server

1. Start the backend local API server in one terminal:
   ```powershell
   cd backend
   .\.venv\Scripts\Activate.ps1
   python scripts\run_local_api.py --seed
   ```
2. Start the Vite dev server in a second terminal:
   ```powershell
   cd frontend
   npm run dev
   ```
3. Open `http://localhost:5173`.

## Build, Lint & Test Commands

```powershell
# TypeScript check + production bundle (outputs to frontend/dist/)
npm run build

# ESLint checks
npm run lint

# Vitest + React Testing Library suite
npm run test
```

## API Integration

All HTTP calls go through `src/api/client.ts` (Axios) and `src/api/endpoints.ts`:

- **Bearer token handling:** Automatically attaches `Authorization: Bearer <access_token>` on authenticated requests.
- **Centralized error handling:** Normalizes backend `{ error: { code, message, details }, request_id }` payloads into `ApiError` instances (handling 401, 403, 404, 409, 422, timeouts, and network errors).
- **15s request timeout** configured on the Axios instance.
- **Session expiry:** On `401`, attempts single-flight token refresh via `POST /auth/refresh` when a refresh token is present; otherwise clears the session and redirects to `/login`.
- **Idempotency:** Volunteer reservation claims (`POST /reservations`) generate and send an `Idempotency-Key` header and disable duplicate form submissions while in flight.

## Authentication Flow

- **Cognito mode (production / configured pool):**
  - `POST /auth/register` → `POST /auth/confirm` → `POST /auth/login` → `GET /me`
  - Logout calls `POST /auth/logout` and clears client tokens.
- **Local demo mode (`DEMO_MODE=true`):**
  - `/login` probes `GET /auth/demo-users` and renders one-click sign-in buttons for seeded fictional users (`POST /auth/demo-login`). When `DEMO_MODE` is off, `GET /auth/demo-users` returns `404` and the demo panel stays hidden.
- **Authoritative RBAC:** User roles (`NGO_ADMIN`, `CENTRE_MANAGER`, `SHELTER_MANAGER`, `VOLUNTEER`) are never trusted from `localStorage`/`sessionStorage`; `AuthContext` always verifies the authenticated user's profile and scope from `GET /me`.

## Role Experiences & Pages

- **Public:** Landing (`/`), Login (`/login`), Register (`/register`), Email Confirmation (`/confirm-email`), Unauthorized (`/unauthorized`), Not Found (`*`).
- **All signed-in users:** Role Dashboard (`/dashboard`), Shelters & Centres (`/shelters`), Shelter Requests (`/requests`), Reservations (`/reservations`), Deliveries (`/deliveries`, `/deliveries/:id`), Profile (`/profile`).
- **NGO Admin (`NGO_ADMIN`):** Analytics (`/analytics` with `all | real | seed` filters), User Management (`/users`), Audit Logs (`/audit-logs`), Request Approvals, Reservation Expiry Sweep.
- **Centre Manager (`CENTRE_MANAGER`):** Donation Inventory (`/donations`, `/donations/new`, `/donations/:id`), Stock Adjustments, Inspection Outcomes, Smart Matching (`/matching`).
- **Shelter Manager (`SHELTER_MANAGER`):** Create & Edit Shelter Requests (`/requests/new`), Smart Matching (`/matching`), Delivery Receipt Confirmation (`/deliveries/:id`).
- **Volunteer (`VOLUNTEER`):** Pickup Opportunities (`/opportunities`) with backend score breakdowns, Atomic Claims, Delivery Stage Updates (`pickup` → `transit` → `deliver`).
