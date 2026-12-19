# BlanketRun
**Every Blanket Finds a Home.** ❄️

BlanketRun is a winter donation coordination platform for donation centres, shelters, NGOs and volunteers. Its visual identity uses an ivory/cream canvas, snow-blue accents, navy typography, forest green status cues and warm ember calls to action.

## Current implementation

- React + TypeScript + Vite frontend with responsive winter-themed public pages and separate role layouts.
- FastAPI backend with SQLite persistence, SQLAlchemy models and Alembic schema.
- Registration, login, refresh/logout, email verification, password reset and role-guarded routes.
- Role onboarding/profile storage and database-derived overview counts.
- Donation centre: create, list, edit and archive donation inventory.
- Shelter: create and list requests.
- Matching endpoint ranks real category-compatible inventory using urgency/distance/inventory/request-age weights. Distance is calculated only when both organisations have stored coordinates.
- Reservation endpoint uses a conditional database update to prevent overselling and requires an idempotency key.
- In-app notifications list/read endpoints.
- No seed users or sample application records. The database is empty on first run.

## Windows PowerShell setup

### Backend
```powershell
cd .\backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item ..\.env.example ..\.env
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```
API docs: http://127.0.0.1:8000/docs

### Frontend (new terminal)
```powershell
cd .\frontend
npm install
npm run dev
```
Open http://localhost:5173

### Tests
```powershell
cd .\backend
.\.venv\Scripts\Activate.ps1
pytest -v
```

## First-run notes
- Register using one of the four public roles.
- Complete role onboarding before creating donations or requests.
- If SMTP is not configured, verification/reset links are logged in the backend terminal.
- Never put production secrets in source control.

## Important delivery status
This is an enhanced development build, not yet a production-certified complete system. Volunteer task claiming and full delivery state transitions, donation image upload, comprehensive organisation-level reporting, expanded automated concurrency/security tests, and AWS SAM/DynamoDB production adapters still require implementation and verification. AWS resources are not created or deployed by this project. Review security and deployment configuration before production use.
