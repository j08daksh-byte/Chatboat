import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import List
from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from app.auth import AdminAuthService, require_admin
from app.config import settings
from app.database import Base, SessionLocal, engine, get_db
from app.llm_service import GeminiLLMService
from app.models import ChatMessage, KnowledgeChunk, KnowledgeDocument, Lead
from app.rag_service import RAGKnowledgeBase
from app.schemas import (
    AdminLoginRequest,
    AdminLoginResponse,
    ChatMessageOut,
    ChatRequest,
    ChatResponse,
    KnowledgeDocOut,
    KnowledgeTextCreate,
    LeadCreate,
    LeadOut,
    LeadUpdate,
    MatchedChunkOut,
)

rag_kb = RAGKnowledgeBase()
llm_service = GeminiLLMService()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize database tables and seed default iTPRENEUR knowledge on startup."""
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        rag_kb.ensure_default_knowledge(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    description="Personalized RAG Chatbot + Admin Knowledge Trainer + Lead CRM API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
STATIC_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", include_in_schema=False)
def serve_home():
    index_file = STATIC_DIR / "index.html"
    if not index_file.exists():
        return {"message": "Frontend not built yet. Visit /docs for API."}
    return FileResponse(str(index_file))


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "gemini_configured": bool(settings.GEMINI_API_KEY),
    }


# ---------------------------------------------------------------------------
# CHATBOT ENDPOINTS (RAG + Gemini + SQL History)
# ---------------------------------------------------------------------------


def _detect_intent(message: str) -> str:
    """Lightweight keyword intent classifier to drive dynamic UI contextual panels."""
    msg = message.lower()
    if any(k in msg for k in ("apply", "enroll", "join", "callback", "contact", "call", "counsel", "register")):
        return "counseling_lead"
    if any(k in msg for k in ("ctc", "stipend", "salary", "package", "selection", "interview", "drive", "pune")):
        return "placement_drive"
    if any(k in msg for k in ("course", "python", "java", "ai", "ml", "skill", "track", "syllabus", "fastapi")):
        return "career_track"
    return "general"


@app.post("/api/chat", response_model=ChatResponse)
def chat_with_bot(payload: ChatRequest, db: Session = Depends(get_db)):
    started = time.perf_counter()
    try:
        # 1. Retrieve relevant company chunks (RAG)
        rag_results = rag_kb.retrieve_relevant_chunks(db, payload.message, top_k=4)
        sources = sorted({filename for filename, _ in rag_results})
        matched_chunks = [
            MatchedChunkOut(source=fn, preview=txt[:260] + ("..." if len(txt) > 260 else ""))
            for fn, txt in rag_results
        ]

        # 2. Fetch recent conversation history for context
        history_rows = (
            db.query(ChatMessage)
            .filter(ChatMessage.session_id == payload.session_id)
            .order_by(ChatMessage.id.asc())
            .all()
        )
        chat_history = [(row.role, row.message) for row in history_rows]

        # 3. Generate personalized AI reply
        reply_text = llm_service.generate_reply(
            user_message=payload.message,
            rag_chunks=rag_results,
            chat_history=chat_history,
        )

        # 4. Save both user message and bot reply to SQL
        db.add(ChatMessage(session_id=payload.session_id, role="user", message=payload.message))
        db.add(
            ChatMessage(
                session_id=payload.session_id,
                role="assistant",
                message=reply_text,
                sources_used=", ".join(sources),
            )
        )
        db.commit()

        elapsed_ms = int((time.perf_counter() - started) * 1000)
        return ChatResponse(
            session_id=payload.session_id,
            reply=reply_text,
            sources=sources,
            matched_chunks=matched_chunks,
            latency_ms=elapsed_ms,
            detected_intent=_detect_intent(payload.message),
        )
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Chat processing failed: {exc}") from exc


@app.get("/api/chats/{session_id}", response_model=List[ChatMessageOut])
def get_chat_history(session_id: str, db: Session = Depends(get_db)):
    return (
        db.query(ChatMessage)
        .filter(ChatMessage.session_id == session_id)
        .order_by(ChatMessage.id.asc())
        .all()
    )


@app.delete("/api/chats/{session_id}")
def clear_chat_history(session_id: str, db: Session = Depends(get_db)):
    deleted = db.query(ChatMessage).filter(ChatMessage.session_id == session_id).delete()
    db.commit()
    return {"deleted_messages": deleted}


# ---------------------------------------------------------------------------
# LEADS CRUD ENDPOINTS (SQL Create, Read, Update, Delete)
# ---------------------------------------------------------------------------


@app.post("/api/leads", response_model=LeadOut, status_code=201)
def create_lead(payload: LeadCreate, db: Session = Depends(get_db)):
    lead = Lead(
        name=payload.name.strip(),
        phone=payload.phone.strip(),
        email=(payload.email or "").strip(),
        interested_track=(payload.interested_track or "Python Developer (AI/ML)").strip(),
        notes=(payload.notes or "").strip(),
    )
    db.add(lead)
    db.commit()
    db.refresh(lead)
    return lead


@app.get("/api/leads", response_model=List[LeadOut])
def list_leads(_: str = Depends(require_admin), db: Session = Depends(get_db)):
    return db.query(Lead).order_by(Lead.id.desc()).all()


@app.patch("/api/leads/{lead_id}", response_model=LeadOut)
def update_lead(
    lead_id: int,
    payload: LeadUpdate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")

    if payload.status is not None:
        lead.status = payload.status
    if payload.notes is not None:
        lead.notes = payload.notes

    db.commit()
    db.refresh(lead)
    return lead


@app.delete("/api/leads/{lead_id}")
def delete_lead(
    lead_id: int,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    db.delete(lead)
    db.commit()
    return {"deleted_id": lead_id}


# ---------------------------------------------------------------------------
# ADMIN AUTHENTICATION & PROTECTED ADMIN PANEL ENDPOINTS
# ---------------------------------------------------------------------------


@app.post("/api/admin/login", response_model=AdminLoginResponse)
def admin_login(payload: AdminLoginRequest):
    if not AdminAuthService.verify_credentials(payload.username, payload.password):
        raise HTTPException(status_code=401, detail="Invalid admin username or password.")
    token = AdminAuthService.create_token(payload.username.strip())
    return AdminLoginResponse(access_token=token, username=payload.username.strip())


@app.get("/api/admin/verify")
def admin_verify(admin_user: str = Depends(require_admin)):
    return {"authenticated": True, "username": admin_user}


@app.get("/api/admin/stats")
def get_admin_stats(_: str = Depends(require_admin), db: Session = Depends(get_db)):
    return {
        "total_documents": db.query(KnowledgeDocument).count(),
        "total_chunks": db.query(KnowledgeChunk).count(),
        "total_leads": db.query(Lead).count(),
        "total_messages": db.query(ChatMessage).count(),
        "database_engine": "MySQL" if "mysql" in settings.DATABASE_URL.lower() else "SQLite",
    }


@app.get("/api/admin/chats", response_model=List[ChatMessageOut])
def get_all_chats_for_admin(
    limit: int = 50,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return db.query(ChatMessage).order_by(ChatMessage.id.desc()).limit(limit).all()


@app.get("/api/admin/knowledge", response_model=List[KnowledgeDocOut])
def list_knowledge_docs(_: str = Depends(require_admin), db: Session = Depends(get_db)):
    docs = db.query(KnowledgeDocument).order_by(KnowledgeDocument.id.desc()).all()
    return [
        KnowledgeDocOut(
            id=doc.id,
            filename=doc.filename,
            file_type=doc.file_type,
            chunk_count=doc.chunk_count,
            content_preview=doc.content[:220] + ("..." if len(doc.content) > 220 else ""),
            created_at=doc.created_at,
        )
        for doc in docs
    ]


@app.get("/api/admin/knowledge/{doc_id}")
def get_knowledge_doc_detail(
    doc_id: int,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    doc = db.query(KnowledgeDocument).filter(KnowledgeDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Knowledge document not found")
    return {
        "id": doc.id,
        "filename": doc.filename,
        "file_type": doc.file_type,
        "chunk_count": doc.chunk_count,
        "content": doc.content,
        "created_at": doc.created_at,
    }


@app.post("/api/admin/knowledge/upload", response_model=KnowledgeDocOut, status_code=201)
async def upload_knowledge_file(
    file: UploadFile = File(...),
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")

    # Save physical copy to uploads/ folder (demonstrates File Handling)
    safe_name = Path(file.filename).name
    dest_path = settings.UPLOAD_DIR / safe_name
    dest_path.write_bytes(raw_bytes)

    try:
        extracted_text = rag_kb.extract_text_from_bytes(safe_name, raw_bytes)
        ext = Path(safe_name).suffix.lower().lstrip(".") or "txt"
        doc = rag_kb.ingest_document(
            db=db, filename=safe_name, file_type=ext, content=extracted_text
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return KnowledgeDocOut(
        id=doc.id,
        filename=doc.filename,
        file_type=doc.file_type,
        chunk_count=doc.chunk_count,
        content_preview=doc.content[:220] + ("..." if len(doc.content) > 220 else ""),
        created_at=doc.created_at,
    )


@app.post("/api/admin/knowledge/text", response_model=KnowledgeDocOut, status_code=201)
def add_knowledge_text(
    payload: KnowledgeTextCreate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    filename = payload.title.strip()
    if not filename.endswith(".txt"):
        filename = f"{filename}.txt"
    try:
        doc = rag_kb.ingest_document(
            db=db, filename=filename, file_type="manual", content=payload.content.strip()
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return KnowledgeDocOut(
        id=doc.id,
        filename=doc.filename,
        file_type=doc.file_type,
        chunk_count=doc.chunk_count,
        content_preview=doc.content[:220] + ("..." if len(doc.content) > 220 else ""),
        created_at=doc.created_at,
    )


@app.delete("/api/admin/knowledge/{doc_id}")
def delete_knowledge_doc(
    doc_id: int,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    doc = db.query(KnowledgeDocument).filter(KnowledgeDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Knowledge document not found")
    db.delete(doc)
    db.commit()
    return {"deleted_id": doc_id}
