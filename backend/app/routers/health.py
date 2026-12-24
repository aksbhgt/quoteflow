from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

router = APIRouter()


@router.get("/health")
def health(request: Request):
    services = request.app.state.services
    healthy = all(services.values())

    payload = {
        "status": "ok" if healthy else "degraded",
        "services": services,
    }

    return JSONResponse(
        status_code=200 if healthy else 503,
        content=payload,
    )
