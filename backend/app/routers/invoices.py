from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Literal

from bson import ObjectId
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import AliasChoices, BaseModel, ConfigDict, Field, field_validator, model_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.auth import require_active_account
from app.core.idempotency import ensure_matching_operation, ensure_same_fingerprint, mutation_fingerprint, replay_response
from app.core.rate_limit import authenticated_rate_limit, ip_rate_limit
from app.db.mongodb import get_database
from app.db.transactions import TransactionNotSupportedError, run_in_transaction

router = APIRouter(dependencies=[Depends(ip_rate_limit), Depends(authenticated_rate_limit)])

InvoiceStatus = Literal["draft", "finalized", "cancelled"]
DocumentType = Literal["tax_invoice", "bill_of_supply", "non_gst_invoice"]


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _get_financial_year(dt: datetime) -> str:
    year = dt.year
    month = dt.month
    start_year = year if month >= 4 else year - 1
    end_year_short = str((start_year + 1) % 100).zfill(2)
    return f"{start_year}-{end_year_short}"


def _serialize_dt(val: Any) -> str | None:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.isoformat()
    return str(val)


def _ensure_indexes(db: Any) -> None:
    db.invoices.create_index([("account_uid", 1), ("created_at", -1)])
    db.invoices.create_index(
        [("account_uid", 1), ("invoice_number", 1)],
        unique=True,
        partialFilterExpression={"invoice_number": {"$type": "string"}},
    )
    db.invoice_mutations.create_index([("account_uid", 1), ("request_id", 1)], unique=True)
    db.invoice_sequences.create_index([("account_uid", 1), ("financial_year", 1)], unique=True)
    db.invoice_audit_logs.create_index([("account_uid", 1), ("invoice_id", 1), ("created_at", 1)])


def _require_idempotency_key(idempotency_key: str | None) -> str:
    if not idempotency_key or not idempotency_key.strip():
        raise HTTPException(status_code=400, detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key header is required."})
    return idempotency_key.strip()


def _parse_object_id(value: str) -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Invoice not found."})
    return ObjectId(value)


def _tx(db: Any, fn):
    try:
        return run_in_transaction(db, fn)
    except TransactionNotSupportedError as e:
        raise HTTPException(status_code=503, detail={"code": "TRANSACTIONS_UNSUPPORTED", "message": str(e)}) from e


def _load_mutation(db: Any, uid: str, request_id: str, *, session=None) -> dict[str, Any] | None:
    return db.invoice_mutations.find_one({"account_uid": uid, "request_id": request_id}, session=session)


MAX_LINE_ITEMS = 100
MAX_QUANTITY = 10_000_000
MAX_UNIT_RATE = 10_00_00_000
MAX_ITEM_DESCRIPTION_LENGTH = 300
MAX_NOTES_LENGTH = 1000
MAX_TERMS_LENGTH = 1000
MAX_MONETARY_VALUE = 1_000_000_000_000_000

PERMITTED_GST_RATES = {
    0.0, 0.1, 0.25, 1.0, 1.5, 3.0, 5.0, 6.0, 7.5, 12.0, 18.0, 28.0,
}


class InvoiceItemPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    description: str = Field(min_length=1, max_length=MAX_ITEM_DESCRIPTION_LENGTH)
    hsn_sac: str | None = Field(default=None, max_length=20)
    quantity: float = Field(gt=0, le=MAX_QUANTITY)
    unit_rate: float = Field(ge=0, le=MAX_UNIT_RATE)
    discount_percent: float = Field(default=0, ge=0, le=100)
    supply_treatment: Literal["taxable", "exempt", "nil_rated", "non_gst"] = "taxable"
    gst_rate_percent: float = Field(default=0, ge=0, le=28)

    @field_validator("description")
    @classmethod
    def strip_desc(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Description is required.")
        return cleaned

    @field_validator("hsn_sac")
    @classmethod
    def normalize_hsn(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_gst(self):
        if self.gst_rate_percent not in PERMITTED_GST_RATES:
            raise ValueError("GST rate is not permitted.")
        if self.supply_treatment != "taxable" and self.gst_rate_percent != 0:
            raise ValueError("GST rate must be zero for non-taxable supplies.")
        return self


class InvoiceClientSnapshotPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    name: str = Field(min_length=1, max_length=100)
    businessName: str | None = Field(
        default=None,
        max_length=150,
        validation_alias=AliasChoices("businessName", "business_name"),
    )
    phone: str = Field(min_length=1, max_length=20)
    email: str | None = Field(default=None, max_length=254)
    billingAddress: str | None = Field(
        default=None,
        max_length=500,
        validation_alias=AliasChoices("billingAddress", "billing_address"),
    )
    gstin: str | None = Field(default=None, max_length=15)

    @field_validator("name", "phone")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Client snapshot name and phone are required.")
        return cleaned

    @field_validator("businessName", "email", "billingAddress", "gstin")
    @classmethod
    def normalize_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class InvoiceSupplierSnapshotPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    name: str | None = Field(default=None, max_length=120)
    businessName: str | None = Field(default=None, max_length=160)
    gstin: str | None = Field(default=None, max_length=15)
    address: str | None = Field(default=None, max_length=500)
    stateCode: str = Field(min_length=2, max_length=2)
    # Bounded legacy supplier fields accepted for backwards compatibility.
    supplierType: str | None = Field(default=None, max_length=40)
    pan: str | None = Field(default=None, max_length=20)
    stateName: str | None = Field(default=None, max_length=100)
    billingAddress: str | None = Field(default=None, max_length=500)
    email: str | None = Field(default=None, max_length=254)
    phone: str | None = Field(default=None, max_length=20)
    logoUri: str | None = Field(default=None, max_length=1000)

    @field_validator("stateCode")
    @classmethod
    def validate_state_code(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) != 2 or not cleaned.isdigit():
            raise ValueError("Supplier state code must be a 2-digit code.")
        return cleaned

    @field_validator(
        "name",
        "businessName",
        "gstin",
        "address",
        "supplierType",
        "pan",
        "stateName",
        "billingAddress",
        "email",
        "phone",
        "logoUri",
    )
    @classmethod
    def normalize_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class InvoiceTaxSummaryPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    taxableTotal: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    totalCgst: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    totalSgst: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    totalIgst: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    totalTax: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    grandTotal: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)


class InvoiceComputedItemPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    id: str | None = Field(default=None, max_length=64)
    description: str | None = Field(default=None, max_length=MAX_ITEM_DESCRIPTION_LENGTH)
    hsnSac: str | None = Field(default=None, max_length=20)
    quantity: float | None = Field(default=None, ge=0, le=MAX_QUANTITY)
    unitRate: float | None = Field(default=None, ge=0, le=MAX_UNIT_RATE)
    discountPercent: float | None = Field(default=None, ge=0, le=100)
    supplyTreatment: Literal["taxable", "exempt", "nil_rated", "non_gst"] | None = None
    gstRatePercent: float | None = Field(default=None, ge=0, le=28)
    taxableValue: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    taxAmount: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    cgst: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    sgst: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    igst: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)
    lineTotal: float | None = Field(default=None, ge=0, le=MAX_MONETARY_VALUE)


class InvoicePayload(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    document_type: DocumentType = "tax_invoice"
    client_id: str | None = Field(default=None, max_length=64)
    client_snapshot: InvoiceClientSnapshotPayload | None = None
    supplier_snapshot: InvoiceSupplierSnapshotPayload
    place_of_supply: str = Field(min_length=2, max_length=2)
    is_inter_state: bool | None = None
    items: list[InvoiceItemPayload] = Field(min_length=1, max_length=MAX_LINE_ITEMS)
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)
    terms: str | None = Field(default=None, max_length=MAX_TERMS_LENGTH)
    source_quotation_id: str | None = Field(default=None, max_length=64)
    tax_summary: InvoiceTaxSummaryPayload | None = None
    computed_items: list[InvoiceComputedItemPayload] | None = Field(
        default=None, max_length=MAX_LINE_ITEMS
    )

    @field_validator("client_id", "source_quotation_id")
    @classmethod
    def normalize_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("place_of_supply")
    @classmethod
    def strip_place(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) != 2 or not cleaned.isdigit():
            raise ValueError("Place of supply must be a 2-digit code.")
        return cleaned

    @field_validator("notes", "terms")
    @classmethod
    def normalize_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class CreateInvoiceDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    invoice: InvoicePayload


class UpdateInvoiceDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)
    invoice: InvoicePayload


class FinalizeInvoiceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)
    registration_status: Literal["regular", "composition", "unregistered"] | None = None


class CancelInvoiceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)


def _round2(value: float) -> float:
    # Match the frontend's Math.round(value * 100) / 100 semantics for
    # nonnegative monetary values, including binary-float half-cent edges.
    scaled = value * 100
    if scaled >= 0:
        return math.floor(scaled + 0.5) / 100
    return math.ceil(scaled - 0.5) / 100


def _financial_error(message: str) -> HTTPException:
    return HTTPException(
        status_code=422,
        detail={"code": "INVALID_FINANCIAL_DATA", "message": message},
    )


def _amounts_match(provided: float | None, computed: float) -> bool:
    return provided is None or abs(float(provided) - float(computed)) <= 0.009


def _compute_and_validate_invoice_financials(
    payload: InvoicePayload, *, now_ms: int
) -> tuple[bool, list[dict[str, Any]], dict[str, float]]:
    is_inter_state = (
        payload.supplier_snapshot.stateCode != payload.place_of_supply
    )
    if (
        payload.is_inter_state is not None
        and payload.is_inter_state != is_inter_state
    ):
        raise _financial_error(
            "is_inter_state does not match supplier state and place of supply."
        )

    computed_items: list[dict[str, Any]] = []
    for index, item in enumerate(payload.items):
        taxable_value = _round2(
            item.quantity
            * item.unit_rate
            * (1 - item.discount_percent / 100)
        )
        if item.supply_treatment == "taxable":
            tax_amount = _round2(taxable_value * item.gst_rate_percent / 100)
            if is_inter_state:
                cgst = 0.0
                sgst = 0.0
                igst = tax_amount
            else:
                cgst = _round2(tax_amount / 2)
                sgst = _round2(tax_amount - cgst)
                igst = 0.0
        else:
            tax_amount = 0.0
            cgst = 0.0
            sgst = 0.0
            igst = 0.0
        line_total = _round2(taxable_value + tax_amount)
        computed_items.append(
            {
                "id": f"{now_ms}-{index}",
                "description": item.description,
                "hsnSac": item.hsn_sac,
                "quantity": item.quantity,
                "unitRate": item.unit_rate,
                "discountPercent": item.discount_percent,
                "supplyTreatment": item.supply_treatment,
                "gstRatePercent": item.gst_rate_percent,
                "taxableValue": taxable_value,
                "taxAmount": tax_amount,
                "cgst": cgst,
                "sgst": sgst,
                "igst": igst,
                "lineTotal": line_total,
            }
        )

    taxable_total = _round2(sum(i["taxableValue"] for i in computed_items))
    total_cgst = _round2(sum(i["cgst"] for i in computed_items))
    total_sgst = _round2(sum(i["sgst"] for i in computed_items))
    total_igst = _round2(sum(i["igst"] for i in computed_items))
    total_tax = _round2(total_cgst + total_sgst + total_igst)
    grand_total = _round2(taxable_total + total_tax)
    tax_summary = {
        "taxableTotal": taxable_total,
        "totalCgst": total_cgst,
        "totalSgst": total_sgst,
        "totalIgst": total_igst,
        "totalTax": total_tax,
        "grandTotal": grand_total,
    }

    if payload.tax_summary is not None:
        for field, computed_value in tax_summary.items():
            if not _amounts_match(getattr(payload.tax_summary, field), computed_value):
                raise _financial_error(
                    f"Provided tax_summary.{field} does not match server-calculated totals."
                )

    if payload.computed_items is not None:
        if len(payload.computed_items) != len(computed_items):
            raise _financial_error(
                "computed_items must match the number of line items."
            )
        for provided, computed in zip(payload.computed_items, computed_items):
            if provided.description is not None and provided.description.strip() != computed["description"]:
                raise _financial_error("computed_items description does not match line item.")
            if provided.hsnSac is not None and (provided.hsnSac.strip() or None) != computed["hsnSac"]:
                raise _financial_error("computed_items HSN/SAC does not match line item.")
            if provided.supplyTreatment is not None and provided.supplyTreatment != computed["supplyTreatment"]:
                raise _financial_error("computed_items supply treatment does not match line item.")
            for field in (
                "quantity",
                "unitRate",
                "discountPercent",
                "gstRatePercent",
                "taxableValue",
                "taxAmount",
                "cgst",
                "sgst",
                "igst",
                "lineTotal",
            ):
                if not _amounts_match(getattr(provided, field), computed[field]):
                    raise _financial_error(
                        f"Provided computed_items.{field} does not match server-calculated values."
                    )

    return is_inter_state, computed_items, tax_summary


def _validate_invoice_references(
    db: Any, uid: str, payload: InvoicePayload, *, session=None
) -> None:
    if payload.client_id:
        if not ObjectId.is_valid(payload.client_id) or not db.clients.find_one(
            {"_id": ObjectId(payload.client_id), "account_uid": uid},
            {"_id": 1},
            session=session,
        ):
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "INVALID_CLIENT",
                    "message": "Selected client was not found.",
                },
            )
    if payload.source_quotation_id:
        if not ObjectId.is_valid(payload.source_quotation_id) or not db.quotations.find_one(
            {"_id": ObjectId(payload.source_quotation_id), "account_uid": uid},
            {"_id": 1},
            session=session,
        ):
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "INVALID_SOURCE_QUOTATION",
                    "message": "Source quotation was not found.",
                },
            )


_PERMITTED_DOCUMENT_TYPES = {
    "regular": {"tax_invoice", "bill_of_supply"},
    "composition": {"bill_of_supply"},
    "unregistered": {"non_gst_invoice"},
}


def _assert_issuable(db: Any, uid: str, invoice: dict[str, Any], *, session=None) -> None:
    """Server-side copy of the client's issue rules, using the stored profile."""
    profile = db.business_profiles.find_one({"account_uid": uid}, session=session)
    if not profile:
        return
    status = profile.get("registration_status")
    document_type = invoice.get("document_type")
    if document_type not in _PERMITTED_DOCUMENT_TYPES.get(status, set()):
        raise _financial_error("This document type is not permitted for your GST registration status.")
    if status in {"regular", "composition"} and not invoice["supplier_snapshot"].get("gstin"):
        raise _financial_error("A supplier GSTIN is required for this registration status.")
    treatments = {item.get("supplyTreatment") for item in invoice.get("items", [])}
    if status != "regular" and "taxable" in treatments:
        raise _financial_error("Taxable items are not permitted for your GST registration status.")
    if document_type == "tax_invoice" and "non_gst" in treatments:
        raise _financial_error("Non-GST supplies cannot appear on a Tax Invoice.")


def _get_owned(db: Any, uid: str, invoice_id: str, *, session=None) -> dict[str, Any]:
    doc = db.invoices.find_one({"_id": _parse_object_id(invoice_id), "account_uid": uid}, session=session)
    if not doc:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Invoice not found."})
    return doc


def _next_invoice_number(db: Any, uid: str, *, now: datetime, session=None) -> tuple[str, str]:
    fy = _get_financial_year(now)
    doc = db.invoice_sequences.find_one_and_update(
        {"account_uid": uid, "financial_year": fy},
        {"$inc": {"seq": 1}, "$setOnInsert": {"account_uid": uid, "financial_year": fy}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
        session=session,
    )
    seq = int(doc["seq"])
    return fy, f"INV-{fy}-{str(seq).zfill(4)}"


def _doc_to_response(doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(doc["_id"]),
        "invoice_number": doc.get("invoice_number"),
        "financial_year": doc.get("financial_year"),
        "status": doc.get("status", "draft"),
        "document_type": doc["document_type"],
        "supplier_snapshot": doc["supplier_snapshot"],
        "client_id": doc.get("client_id"),
        "client_snapshot": doc.get("client_snapshot"),
        "place_of_supply": doc["place_of_supply"],
        "is_inter_state": doc.get("is_inter_state", False),
        "items": doc.get("items", []),
        "tax_summary": doc.get("tax_summary", {}),
        "notes": doc.get("notes"),
        "terms": doc.get("terms"),
        "source_quotation_id": doc.get("source_quotation_id"),
        "version": doc["version"],
        "created_at": doc["created_at"].isoformat(),
        "updated_at": doc["updated_at"].isoformat(),
        "finalized_at": _serialize_dt(doc.get("finalized_at")),
        "cancelled_at": _serialize_dt(doc.get("cancelled_at")),
    }


def _assert_draft(doc: dict[str, Any]) -> None:
    if doc.get("status") != "draft":
        raise HTTPException(status_code=409, detail={"code": "IMMUTABLE_INVOICE", "message": "Only draft invoices can be edited or deleted."})


def _assert_deletable(doc: dict[str, Any]) -> None:
    status = doc.get("status")
    if status not in {"draft", "cancelled"}:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "IMMUTABLE_INVOICE",
                "message": "Only draft or cancelled invoices can be deleted.",
            },
        )


@router.get("/invoices")
def list_invoices(user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    _ensure_indexes(db)
    docs = list(db.invoices.find({"account_uid": user["uid"]}).sort("created_at", -1))
    return {"items": [_doc_to_response(doc) for doc in docs]}


@router.post("/invoices")
def create_invoice_draft(payload: CreateInvoiceDraftRequest, idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    now_ms = int(_utc_now().timestamp() * 1000)
    is_inter_state, computed_items, tax_summary = _compute_and_validate_invoice_financials(
        payload.invoice, now_ms=now_ms
    )
    fingerprint = mutation_fingerprint(operation="create", payload=payload.invoice.model_dump(mode="json"))
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="create", fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="create", fingerprint=fingerprint)
        _validate_invoice_references(db, uid, payload.invoice, session=session)
        now = _utc_now()
        supplier_snapshot = payload.invoice.supplier_snapshot.model_dump()
        client_snapshot = (
            payload.invoice.client_snapshot.model_dump()
            if payload.invoice.client_snapshot is not None
            else None
        )
        doc = {"account_uid": uid, "invoice_number": None, "financial_year": None, "status": "draft", "document_type": payload.invoice.document_type, "supplier_snapshot": supplier_snapshot, "client_id": payload.invoice.client_id, "client_snapshot": client_snapshot, "place_of_supply": payload.invoice.place_of_supply, "is_inter_state": is_inter_state, "items": computed_items, "tax_summary": tax_summary, "notes": payload.invoice.notes, "terms": payload.invoice.terms, "source_quotation_id": payload.invoice.source_quotation_id, "version": 1, "created_at": now, "updated_at": now, "finalized_at": None, "cancelled_at": None}
        result = db.invoices.insert_one(doc, session=session)
        doc["_id"] = result.inserted_id
        response = _doc_to_response(doc)
        db.invoice_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "create", "fingerprint": fingerprint, "resource_id": str(result.inserted_id), "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="create", fingerprint=fingerprint)


@router.get("/invoices/{invoice_id}")
def get_invoice(invoice_id: str, user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    _ensure_indexes(db)
    return _doc_to_response(_get_owned(db, user["uid"], invoice_id))


@router.put("/invoices/{invoice_id}")
def update_invoice_draft(invoice_id: str, payload: UpdateInvoiceDraftRequest, idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    now_ms = int(_utc_now().timestamp() * 1000)
    is_inter_state, computed_items, tax_summary = _compute_and_validate_invoice_financials(
        payload.invoice, now_ms=now_ms
    )
    fingerprint = mutation_fingerprint(operation="update", resource_id=invoice_id, expected_version=payload.expected_version, payload=payload.invoice.model_dump(mode="json"))
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="update", resource_id=invoice_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="update", resource_id=invoice_id, fingerprint=fingerprint)
        current = _get_owned(db, uid, invoice_id, session=session)
        _assert_draft(current)
        if current["version"] != payload.expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="update", resource_id=invoice_id, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."})
        _validate_invoice_references(db, uid, payload.invoice, session=session)
        now = _utc_now()
        supplier_snapshot = payload.invoice.supplier_snapshot.model_dump()
        client_snapshot = (
            payload.invoice.client_snapshot.model_dump()
            if payload.invoice.client_snapshot is not None
            else None
        )
        updated = db.invoices.find_one_and_update({"_id": current["_id"], "account_uid": uid, "version": payload.expected_version, "status": "draft"}, {"$set": {"document_type": payload.invoice.document_type, "supplier_snapshot": supplier_snapshot, "client_id": payload.invoice.client_id, "client_snapshot": client_snapshot, "place_of_supply": payload.invoice.place_of_supply, "is_inter_state": is_inter_state, "items": computed_items, "tax_summary": tax_summary, "notes": payload.invoice.notes, "terms": payload.invoice.terms, "source_quotation_id": payload.invoice.source_quotation_id, "updated_at": now}, "$inc": {"version": 1}}, return_document=ReturnDocument.AFTER, session=session)
        if not updated:
            latest = _get_owned(db, uid, invoice_id, session=session)
            _assert_draft(latest)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."})
        response = _doc_to_response(updated)
        db.invoice_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "update", "resource_id": invoice_id, "fingerprint": fingerprint, "expected_version": payload.expected_version, "applied_version": response["version"], "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="update", resource_id=invoice_id, fingerprint=fingerprint)


@router.delete("/invoices/{invoice_id}")
def delete_invoice_draft(invoice_id: str, expected_version: int = Query(..., ge=1), idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"), user: dict[str, Any] = Depends(require_active_account), db: Any = Depends(get_database)) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(operation="delete", resource_id=invoice_id, expected_version=expected_version)
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)
        current = db.invoices.find_one({"_id": _parse_object_id(invoice_id), "account_uid": uid}, session=session)
        if not current:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Invoice not found."})
        _assert_deletable(current)
        if current["version"] != expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)
            raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."})
        deleted = db.invoices.delete_one(
            {"_id": current["_id"], "account_uid": uid, "version": expected_version, "status": current["status"]},
            session=session,
        )
        if deleted.deleted_count == 0:
            latest = db.invoices.find_one({"_id": current["_id"], "account_uid": uid}, session=session)
            if latest:
                _assert_deletable(latest)
                raise HTTPException(status_code=409, detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."})
        response = {"deleted": True, "id": invoice_id}
        now = _utc_now()
        if current.get("invoice_number"):
            # Keep a trace of an issued (cancelled) invoice that the user removes.
            db.invoice_audit_logs.insert_one(
                {
                    "account_uid": uid,
                    "invoice_id": invoice_id,
                    "action": "deleted",
                    "invoice_number": current["invoice_number"],
                    "financial_year": current.get("financial_year"),
                    "previous_status": current["status"],
                    "previous_version": expected_version,
                    "record": {k: v for k, v in current.items() if k != "_id"},
                    "request_id": request_id,
                    "actor_uid": uid,
                    "created_at": now,
                },
                session=session,
            )
        db.invoice_mutations.insert_one({"account_uid": uid, "request_id": request_id, "operation": "delete", "resource_id": invoice_id, "expected_version": expected_version, "fingerprint": fingerprint, "response": response, "created_at": now, "updated_at": now}, session=session)
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="delete", resource_id=invoice_id, fingerprint=fingerprint)


@router.post("/invoices/{invoice_id}/finalize")
def finalize_invoice(
    invoice_id: str,
    payload: FinalizeInvoiceRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(
        operation="finalize",
        resource_id=invoice_id,
        expected_version=payload.expected_version,
        payload={"registration_status": payload.registration_status},
    )
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="finalize", resource_id=invoice_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="finalize", resource_id=invoice_id, fingerprint=fingerprint)
        current = _get_owned(db, uid, invoice_id, session=session)
        if current.get("status") != "draft":
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="finalize", resource_id=invoice_id, fingerprint=fingerprint)
            raise HTTPException(
                status_code=409,
                detail={"code": "IMMUTABLE_INVOICE", "message": "Only draft invoices can be finalized."},
            )
        if current["version"] != payload.expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="finalize", resource_id=invoice_id, fingerprint=fingerprint)
            raise HTTPException(
                status_code=409,
                detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."},
            )
        if not current.get("items"):
            raise _financial_error("Cannot finalize an invoice with no line items.")
        _assert_issuable(db, uid, current, session=session)

        now = _utc_now()
        fy, invoice_number = _next_invoice_number(db, uid, now=now, session=session)
        updated = db.invoices.find_one_and_update(
            {"_id": current["_id"], "account_uid": uid, "version": payload.expected_version, "status": "draft"},
            {
                "$set": {
                    "status": "finalized",
                    "invoice_number": invoice_number,
                    "financial_year": fy,
                    "finalized_at": now,
                    "updated_at": now,
                },
                "$inc": {"version": 1},
            },
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if not updated:
            latest = _get_owned(db, uid, invoice_id, session=session)
            if latest.get("status") != "draft":
                raise HTTPException(
                    status_code=409,
                    detail={"code": "IMMUTABLE_INVOICE", "message": "Only draft invoices can be finalized."},
                )
            raise HTTPException(
                status_code=409,
                detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."},
            )

        response = _doc_to_response(updated)
        db.invoice_audit_logs.insert_one(
            {
                "account_uid": uid,
                "invoice_id": invoice_id,
                "action": "finalized",
                "invoice_number": invoice_number,
                "financial_year": fy,
                "previous_status": "draft",
                "new_status": "finalized",
                "previous_version": payload.expected_version,
                "new_version": updated["version"],
                "request_id": request_id,
                "actor_uid": uid,
                "created_at": now,
            },
            session=session,
        )
        db.invoice_mutations.insert_one(
            {
                "account_uid": uid,
                "request_id": request_id,
                "operation": "finalize",
                "resource_id": invoice_id,
                "fingerprint": fingerprint,
                "expected_version": payload.expected_version,
                "applied_version": response["version"],
                "response": response,
                "created_at": now,
                "updated_at": now,
            },
            session=session,
        )
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="finalize", resource_id=invoice_id, fingerprint=fingerprint)


@router.post("/invoices/{invoice_id}/cancel")
def cancel_invoice(
    invoice_id: str,
    payload: CancelInvoiceRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    request_id = _require_idempotency_key(idempotency_key)
    uid = user["uid"]
    _ensure_indexes(db)
    fingerprint = mutation_fingerprint(
        operation="cancel",
        resource_id=invoice_id,
        expected_version=payload.expected_version,
    )
    existing = _load_mutation(db, uid, request_id)
    if existing:
        return replay_response(existing, operation="cancel", resource_id=invoice_id, fingerprint=fingerprint)

    def work(session):
        existing = _load_mutation(db, uid, request_id, session=session)
        if existing:
            return replay_response(existing, operation="cancel", resource_id=invoice_id, fingerprint=fingerprint)
        current = _get_owned(db, uid, invoice_id, session=session)
        if current.get("status") == "cancelled":
            raise HTTPException(
                status_code=409,
                detail={"code": "ALREADY_CANCELLED", "message": "Invoice is already cancelled."},
            )
        if current.get("status") != "finalized":
            raise HTTPException(
                status_code=409,
                detail={"code": "IMMUTABLE_INVOICE", "message": "Only finalized invoices can be cancelled."},
            )
        if current["version"] != payload.expected_version:
            latest = _load_mutation(db, uid, request_id, session=session)
            if latest:
                return replay_response(latest, operation="cancel", resource_id=invoice_id, fingerprint=fingerprint)
            raise HTTPException(
                status_code=409,
                detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."},
            )

        now = _utc_now()
        updated = db.invoices.find_one_and_update(
            {"_id": current["_id"], "account_uid": uid, "version": payload.expected_version, "status": "finalized"},
            {"$set": {"status": "cancelled", "cancelled_at": now, "updated_at": now}, "$inc": {"version": 1}},
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if not updated:
            latest = _get_owned(db, uid, invoice_id, session=session)
            if latest.get("status") == "cancelled":
                raise HTTPException(
                    status_code=409,
                    detail={"code": "ALREADY_CANCELLED", "message": "Invoice is already cancelled."},
                )
            raise HTTPException(
                status_code=409,
                detail={"code": "VERSION_CONFLICT", "message": "The invoice version is stale."},
            )

        response = _doc_to_response(updated)
        db.invoice_audit_logs.insert_one(
            {
                "account_uid": uid,
                "invoice_id": invoice_id,
                "action": "cancelled",
                "invoice_number": updated.get("invoice_number"),
                "financial_year": updated.get("financial_year"),
                "previous_status": "finalized",
                "new_status": "cancelled",
                "previous_version": payload.expected_version,
                "new_version": updated["version"],
                "request_id": request_id,
                "actor_uid": uid,
                "created_at": now,
            },
            session=session,
        )
        db.invoice_mutations.insert_one(
            {
                "account_uid": uid,
                "request_id": request_id,
                "operation": "cancel",
                "resource_id": invoice_id,
                "fingerprint": fingerprint,
                "expected_version": payload.expected_version,
                "applied_version": response["version"],
                "response": response,
                "created_at": now,
                "updated_at": now,
            },
            session=session,
        )
        return response

    try:
        return _tx(db, work)
    except DuplicateKeyError:
        existing = _load_mutation(db, uid, request_id)
        if not existing:
            raise
        return replay_response(existing, operation="cancel", resource_id=invoice_id, fingerprint=fingerprint)


@router.get("/invoices/{invoice_id}/audit")
def get_invoice_audit_logs(
    invoice_id: str,
    user: dict[str, Any] = Depends(require_active_account),
    db: Any = Depends(get_database),
) -> dict[str, Any]:
    _ensure_indexes(db)
    _get_owned(db, user["uid"], invoice_id)
    logs = list(
        db.invoice_audit_logs.find({"account_uid": user["uid"], "invoice_id": invoice_id}).sort("created_at", 1)
    )
    return {
        "items": [
            {
                "id": str(log["_id"]),
                "invoice_id": log["invoice_id"],
                "action": log["action"],
                "invoice_number": log.get("invoice_number"),
                "financial_year": log.get("financial_year"),
                "previous_status": log.get("previous_status"),
                "new_status": log.get("new_status"),
                "previous_version": log.get("previous_version"),
                "new_version": log.get("new_version"),
                "actor_uid": log.get("actor_uid"),
                "created_at": _serialize_dt(log.get("created_at")),
            }
            for log in logs
        ]
    }
