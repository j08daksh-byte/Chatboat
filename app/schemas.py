from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=100)
    message: str = Field(..., min_length=1, max_length=2000)


class MatchedChunkOut(BaseModel):
    source: str
    preview: str


class ChatResponse(BaseModel):
    session_id: str
    reply: str
    sources: List[str] = []
    matched_chunks: List[MatchedChunkOut] = []
    latency_ms: int = 0
    detected_intent: str = "general"


class ChatMessageOut(BaseModel):
    id: int
    session_id: str
    role: str
    message: str
    sources_used: str
    created_at: datetime

    class Config:
        from_attributes = True


class LeadCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    phone: str = Field(..., min_length=5, max_length=30)
    email: Optional[str] = ""
    interested_track: Optional[str] = "Python Developer (AI/ML)"
    notes: Optional[str] = ""


class LeadUpdate(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = None


class LeadOut(BaseModel):
    id: int
    name: str
    phone: str
    email: str
    interested_track: str
    status: str
    notes: str
    created_at: datetime

    class Config:
        from_attributes = True


class KnowledgeTextCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    content: str = Field(..., min_length=10)


class KnowledgeDocOut(BaseModel):
    id: int
    filename: str
    file_type: str
    chunk_count: int
    content_preview: str
    created_at: datetime


class AdminLoginRequest(BaseModel):
    username: str = Field(..., min_length=1)
    password: str = Field(..., min_length=1)


class AdminLoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str
