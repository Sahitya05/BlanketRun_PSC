from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.api.analytics import router as analytics_router
from app.api.auth import router as auth_router
from app.api.notifications import router as notifications_router
from app.api.coordination import router as coordination_router
from app.api.profiles import router as profiles_router
from app.api.protected_stubs import centre_router, ngo_router, shelter_router, volunteer_router
from app.config import get_settings
from app.db.session import init_db
from app.rate_limit import limiter


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title="BlanketRun API",
        description="Winter donation and delivery coordination. Starts with an empty database.",
        version="0.1.0",
        lifespan=lifespan,
    )
    application.state.limiter = limiter
    application.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    application.add_middleware(SlowAPIMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.include_router(auth_router, prefix="/api/v1")
    application.include_router(profiles_router, prefix="/api/v1")
    application.include_router(analytics_router, prefix="/api/v1")
    application.include_router(notifications_router, prefix="/api/v1")
    application.include_router(coordination_router, prefix="/api/v1")
    application.include_router(ngo_router, prefix="/api/v1")
    application.include_router(centre_router, prefix="/api/v1")
    application.include_router(shelter_router, prefix="/api/v1")
    application.include_router(volunteer_router, prefix="/api/v1")

    @application.get("/health")
    def health() -> dict:
        return {"status": "ok", "service": "blanketrun"}

    return application


app = create_app()
