import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import (
    ALLOWED_ORIGINS,
    APP_ENV,
    APP_NAME,
    API_PREFIX,
    MAX_REQUEST_BODY_BYTES,
)
from app.core.request_size import RequestBodySizeLimitMiddleware
from app.core.firebase import initialize_firebase
from app.db.mongodb import connect_mongodb, close_mongodb
from app.routers.account import router as account_router
from app.routers.clients import router as clients_router
from app.routers.health import router as health_router
from app.routers.invoices import router as invoices_router
from app.routers.quotations import router as quotations_router

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("quoteflow")


def _is_production_env() -> bool:
    return APP_ENV.strip().lower() == "production"


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.services = {
        "mongodb": False,
        "firebase": False,
    }

    mongodb_connected = False
    try:
        try:
            connect_mongodb()
            app.state.services["mongodb"] = True
            mongodb_connected = True
            logger.info("MongoDB connection successful")
        except Exception:
            logger.exception("MongoDB connection failed")
            if _is_production_env():
                raise

        try:
            initialize_firebase()
            app.state.services["firebase"] = True
            logger.info("Firebase Admin initialization successful")
        except Exception:
            logger.exception("Firebase initialization failed")
            if _is_production_env():
                raise

        yield
    finally:
        if mongodb_connected:
            close_mongodb()


app = FastAPI(
    title=APP_NAME,
    version="0.1.0",
    lifespan=lifespan,
)

# Add body-size protection before CORS so CORS remains the outermost wrapper
# and rejected responses retain configured CORS headers.
app.add_middleware(
    RequestBodySizeLimitMiddleware,
    max_bytes=MAX_REQUEST_BODY_BYTES,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router, prefix=API_PREFIX)
app.include_router(account_router, prefix=API_PREFIX)
app.include_router(clients_router, prefix=API_PREFIX)
app.include_router(quotations_router, prefix=API_PREFIX)
app.include_router(invoices_router, prefix=API_PREFIX)


@app.get("/")
def root():
    return {"service": "QuoteFlow API", "version": "0.1.0"}
