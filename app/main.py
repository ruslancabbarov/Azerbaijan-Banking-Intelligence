"""app/main.py: FastAPI (API + sayt)."""
import datetime as dt
import json
import os
import sys
import uuid
from pathlib import Path
from typing import Any, Dict, Optional

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

load_dotenv()

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))

from assess import assess  # noqa: E402
from auth import current_user, require_worker, router as auth_router  # noqa: E402
from rag_engine import DOCS_DIR, ask_rag, load_all_chunks  # noqa: E402

app = FastAPI(title="Azerbaijan Banking Intelligence (demo)")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)

LOGS = ROOT / "logs"
LOGS.mkdir(exist_ok=True)
STATIC = HERE / "static"
STATIC.mkdir(exist_ok=True)
SAMPLES = json.loads((HERE / "samples.json").read_text(encoding="utf-8"))
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "")


@app.on_event("startup")
def startup_event():
    load_all_chunks(force_rebuild=False)


class Applicant(BaseModel):
    loan_amnt: float = Field(gt=0)
    annual_inc: float = Field(gt=0)
    dti: float = Field(ge=0, le=100)
    home_ownership: str
    verification_status: str
    purpose: str
    earliest_cr_line: str
    application_date: str
    emp_length: Optional[float] = Field(default=None, ge=0, le=10)
    related_party: bool = False


class AssessRequest(BaseModel):
    applicant: Applicant
    bureau: Dict[str, Optional[float]] = {}


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    role: str = "worker"
    lang: str = "az"
    customer_context: Optional[Dict[str, Any]] = None


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/samples")
def samples(user=Depends(current_user)):
    return SAMPLES


@app.post("/api/assess")
def api_assess(req: AssessRequest, user=Depends(current_user)):
    raw = {**req.bureau, **req.applicant.model_dump()}
    try:
        result = assess(raw)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    rid = uuid.uuid4().hex[:12]
    result["request_id"] = rid
    entry = {
        "request_id": rid,
        "user_id": user.id,
        "user_email": user.email,
        "time": dt.datetime.now(dt.timezone.utc).isoformat(),
        "input": raw,
        "output": result,
    }
    with open(LOGS / "audit.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False, default=str) + "\n")
    return result


_CUSTOMERS = None


@app.get("/api/customers")
def customers(user=Depends(require_worker)):
    """Müştəri bazası: yalnız samples.json (audit logları açılmır)."""
    global _CUSTOMERS
    if _CUSTOMERS is None:
        rows = []
        for i, s in enumerate(SAMPLES):
            a, b = s["applicant"], s.get("bureau", {})
            r = assess({**b, **a})
            rows.append({
                "id": f"SMP-{i + 1:02d}",
                "source": s.get("label", "Nümunə"),
                **{
                    k: a.get(k)
                    for k in (
                        "loan_amnt",
                        "annual_inc",
                        "dti",
                        "emp_length",
                        "home_ownership",
                        "verification_status",
                        "purpose",
                        "earliest_cr_line",
                        "application_date",
                        "related_party",
                    )
                },
                "bureau": b,
                "pd": r["pd"],
                "zone": r["zone_final"],
            })
        _CUSTOMERS = rows
    return _CUSTOMERS


@app.get("/api/rag/sources")
def rag_sources(user=Depends(current_user)):
    return {"sources": load_all_chunks()[1]}


@app.post("/api/rag/upload")
async def rag_upload(file: UploadFile = File(...), x_admin_token: str = Header(default="")):
    if not ADMIN_TOKEN or x_admin_token != ADMIN_TOKEN:
        raise HTTPException(status_code=403, detail="İcazə yoxdur (admin token).")
    name = Path(file.filename or "").name
    if Path(name).suffix.lower() not in {".pdf", ".json", ".txt", ".md", ".yaml", ".yml"}:
        raise HTTPException(status_code=400, detail="Yalnız PDF, JSON, TXT, MD və YAML.")
    content = await file.read()
    if len(content) > 5_000_000:
        raise HTTPException(status_code=413, detail="Fayl 5 MB-dan böyükdür.")
    (DOCS_DIR / name).write_bytes(content)
    sources = load_all_chunks(force_rebuild=True)[1]
    return {"status": "ok", "filename": name, "sources": sources}


@app.post("/api/chat")
def api_chat(req: ChatRequest, user=Depends(current_user)):
    return ask_rag(
        req.question,
        role=user.role,
        lang=req.lang,
        customer_context=req.customer_context,
    )


app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def home():
    idx = STATIC / "index.html"
    return FileResponse(idx) if idx.exists() else {"status": "API işləyir", "docs": "/docs"}