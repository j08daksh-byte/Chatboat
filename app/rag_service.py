import csv
import io
import json
import re
from pathlib import Path
from typing import List, Tuple
from pypdf import PdfReader
from sqlalchemy.orm import Session
from app.models import KnowledgeChunk, KnowledgeDocument


DEFAULT_COMPANY_INFO = """
Company Name: iTPRENEUR (IT Training & Placement Institute)
Location: Pune, Maharashtra, India
Website & Focus: iTPRENEUR bridges the gap between fresh graduates and MNC IT companies through practical job-oriented training, live projects, mock interviews, and dedicated campus/off-campus placement drives.

Popular Career Tracks & Courses:
1. Python Developer (AI/ML): Covers Python, OOPs, DSA, File Handling, Exception Handling, SQL & MySQL, CRUD Operations, REST API Development (FastAPI & Flask), Machine Learning Algorithms, Deep Learning, GenAI (LLM integration & RAG), and Docker.
2. Python Full-Stack Developer: Python, Django/FastAPI, HTML/CSS/JavaScript, React, MySQL, and Deployment.
3. Java Full-Stack Developer: Core Java, Spring Boot, Microservices, SQL, Angular/React.
4. Data Science & Analytics: Python, Pandas, NumPy, SQL, Power BI, Machine Learning.

Placement & Hiring Details (Sample Campus Drive):
- Employment Type: Internship + Full-Time
- Location: Pune
- Internship Stipend: INR 20,000 - INR 25,000 per month
- Full-Time CTC: INR 4,00,000 - INR 6,00,000 per annum
- Selection Process: Online/Aptitude Screening -> Machine Round (e.g., building a functional API/Chatbot) -> Technical Interview -> HR Round.

Services Offered:
- 100% Placement Assistance with MNC & Service Company drives.
- Resume building, mock technical & HR interviews, and real-world capstone projects.
- Corporate upskilling and campus recruitment drives.
""".strip()


class RAGKnowledgeBase:
    """Handles file parsing, chunking, indexing, and retrieval for company RAG."""

    SUPPORTED_EXTENSIONS = {".txt", ".md", ".json", ".csv", ".pdf"}

    def extract_text_from_bytes(self, filename: str, raw_bytes: bytes) -> str:
        """Extract clean text from uploaded .txt, .md, .json, .csv, or .pdf files."""
        ext = Path(filename).suffix.lower()
        if ext not in self.SUPPORTED_EXTENSIONS:
            raise ValueError(
                f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(self.SUPPORTED_EXTENSIONS))}"
            )

        try:
            if ext in {".txt", ".md"}:
                return raw_bytes.decode("utf-8", errors="ignore").strip()

            if ext == ".json":
                parsed = json.loads(raw_bytes.decode("utf-8", errors="ignore"))
                return json.dumps(parsed, indent=2, ensure_ascii=False)

            if ext == ".csv":
                text_stream = io.StringIO(raw_bytes.decode("utf-8", errors="ignore"))
                reader = csv.reader(text_stream)
                rows = [" | ".join(row) for row in reader if any(cell.strip() for cell in row)]
                return "\n".join(rows)

            if ext == ".pdf":
                pdf_stream = io.BytesIO(raw_bytes)
                reader = PdfReader(pdf_stream)
                pages = [page.extract_text() or "" for page in reader.pages]
                return "\n\n".join(p.strip() for p in pages if p.strip())

        except Exception as exc:
            raise ValueError(f"Failed to parse '{filename}': {exc}") from exc

        return ""

    def chunk_text(self, text: str, chunk_size: int = 500, overlap: int = 80) -> List[str]:
        """Split text into overlapping chunks for accurate RAG retrieval."""
        cleaned = re.sub(r"\n{3,}", "\n\n", text).strip()
        if not cleaned:
            return []

        paragraphs = [p.strip() for p in cleaned.split("\n\n") if p.strip()]
        chunks: List[str] = []
        current = ""

        for para in paragraphs:
            if len(current) + len(para) + 2 <= chunk_size:
                current = f"{current}\n\n{para}".strip() if current else para
            else:
                if current:
                    chunks.append(current)
                if len(para) <= chunk_size:
                    current = para
                else:
                    # Split oversized paragraph by sliding window
                    start = 0
                    while start < len(para):
                        end = start + chunk_size
                        chunks.append(para[start:end].strip())
                        start += max(chunk_size - overlap, 1)
                    current = ""

        if current:
            chunks.append(current)

        return chunks

    def ingest_document(
        self, db: Session, filename: str, file_type: str, content: str
    ) -> KnowledgeDocument:
        """Save a document and its RAG chunks to the database."""
        chunks = self.chunk_text(content)
        if not chunks:
            raise ValueError("The uploaded file/text contains no readable content.")

        doc = KnowledgeDocument(
            filename=filename,
            file_type=file_type,
            content=content,
            chunk_count=len(chunks),
        )
        db.add(doc)
        db.flush()

        for chunk_str in chunks:
            db.add(KnowledgeChunk(document_id=doc.id, chunk_text=chunk_str))

        db.commit()
        db.refresh(doc)
        return doc

    def ensure_default_knowledge(self, db: Session) -> None:
        """Seed default iTPRENEUR knowledge base if no documents exist yet."""
        if db.query(KnowledgeDocument).count() == 0:
            self.ingest_document(
                db=db,
                filename="itpreneur_company_profile.txt",
                file_type="txt",
                content=DEFAULT_COMPANY_INFO,
            )

    def retrieve_relevant_chunks(
        self, db: Session, query: str, top_k: int = 4
    ) -> List[Tuple[str, str]]:
        """Score all chunks against the query and return top_k (filename, chunk_text) pairs."""
        all_chunks = (
            db.query(KnowledgeChunk, KnowledgeDocument.filename)
            .join(KnowledgeDocument, KnowledgeChunk.document_id == KnowledgeDocument.id)
            .all()
        )
        if not all_chunks:
            return []

        query_tokens = set(re.findall(r"[a-z0-9]+", query.lower()))
        stop_words = {
            "the", "is", "are", "a", "an", "in", "on", "at", "to", "for", "of",
            "and", "or", "what", "how", "can", "you", "me", "about", "tell", "do",
            "does", "i", "my", "we", "our", "with", "it", "this", "that",
        }
        keywords = query_tokens - stop_words
        if not keywords:
            keywords = query_tokens

        scored = []
        for chunk_obj, filename in all_chunks:
            chunk_lower = chunk_obj.chunk_text.lower()
            chunk_tokens = set(re.findall(r"[a-z0-9]+", chunk_lower))
            overlap_count = len(keywords & chunk_tokens)
            # Bonus for exact phrase/substring matches
            phrase_bonus = sum(1 for kw in keywords if len(kw) > 2 and kw in chunk_lower)
            score = overlap_count * 2 + phrase_bonus
            scored.append((score, filename, chunk_obj.chunk_text))

        scored.sort(key=lambda item: item[0], reverse=True)
        # Always return at least top_k chunks if available, prioritizing positive scores
        top_results = [(fn, txt) for sc, fn, txt in scored[:top_k] if sc > 0]
        if not top_results:
            top_results = [(fn, txt) for _, fn, txt in scored[:2]]
        return top_results
