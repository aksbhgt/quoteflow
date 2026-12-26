from pymongo import MongoClient
from pymongo.errors import PyMongoError

from app.core.config import MONGODB_DATABASE, MONGODB_URI

client: MongoClient | None = None
database = None


def connect_mongodb() -> None:
    global client, database

    if not MONGODB_URI:
        raise RuntimeError("MONGODB_URI is not configured")

    client = MongoClient(
        MONGODB_URI,
        serverSelectionTimeoutMS=8000,
        connectTimeoutMS=8000,
        appname="QuoteFlow-API",
    )
    client.admin.command("ping")
    database = client[MONGODB_DATABASE]

    # One account and one business profile per Firebase UID.
    database.accounts.create_index("firebase_uid", unique=True)
    database.business_profiles.create_index("account_uid", unique=True)

    # Account lifecycle requests (bootstrap/profile updates/deletion). Idempotency-safe.
    database.account_delete_requests.create_index([("firebase_uid", 1), ("request_id", 1)], unique=True)

    # Clients
    database.clients.create_index([("account_uid", 1), ("created_at", -1)])
    database.client_mutations.create_index([("account_uid", 1), ("request_id", 1)], unique=True)

    # Quotations
    database.quotations.create_index([("account_uid", 1), ("created_at", -1)])
    database.quotations.create_index([("account_uid", 1), ("quotation_number", 1)], unique=True)
    database.quotation_mutations.create_index([("account_uid", 1), ("request_id", 1)], unique=True)
    database.quotation_sequences.create_index([("account_uid", 1), ("year", 1)], unique=True)

    # Invoices (drafts now; numbering reserved for future issuance)
    database.invoices.create_index([("account_uid", 1), ("created_at", -1)])
    database.invoice_mutations.create_index([("account_uid", 1), ("request_id", 1)], unique=True)

    # Shared API rate-limit buckets (MongoDB-backed; TTL cleanup).
    database.rate_limit_buckets.create_index("expires_at", expireAfterSeconds=0)


def close_mongodb() -> None:
    global client, database

    if client is not None:
        client.close()

    client = None
    database = None


def get_database():
    if database is None:
        raise RuntimeError("MongoDB is not connected")
    return database
