import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import APP_NAME, API_PREFIX
from app.core.firebase import initialize_firebase
from app.db.mongodb import connect_mongodb, close_mongodb
from app.routers.account import router as account_router
from app.routers.clients import router as clients_router
from app.routers.health import router as health_router
from app.routers.invoices import router as invoices_router
from app.routers.quotations import router as quotations_router

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("quoteflow")


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.services = {
        "mongodb": False,
        "firebase": False,
    }

    try:
        connect_mongodb()
        app.state.services["mongodb"] = True
        logger.info("MongoDB connection successful")
    except Exception:
        logger.exception("MongoDB connection failed")

    try:
        initialize_firebase()
        app.state.services["firebase"] = True
        logger.info("Firebase Admin initialization successful")
    except Exception:
        logger.exception("Firebase initialization failed")

    yield

    close_mongodb()


app = FastAPI(
    title=APP_NAME,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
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
