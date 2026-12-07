from typing import List, Tuple
from google import genai
from google.genai import types
from app.config import settings


SYSTEM_INSTRUCTION = """
You are the official AI Career & Placement Assistant for iTPRENEUR (Pune).
Your job is to help students, job seekers, and recruiters with accurate, friendly, and concise answers based ONLY on the provided Company Knowledge Base context and conversation history.

Guidelines:
1. Be warm, professional, and helpful.
2. Answer using the Company Knowledge Base context provided below. If a detail is not in the context, honestly say you don't have that exact detail yet and offer to connect them with an iTPRENEUR counselor.
3. If the user expresses interest in joining a course, applying for a placement drive, or getting a callback, politely ask for their Name, Phone Number, and Preferred Track (or let them use the "Book Callback" button in the chat).
4. Keep answers well-structured with short bullet points where helpful.
""".strip()


class GeminiLLMService:
    """Wrapper around Google Gemini API with structured prompt building and exception handling."""

    def __init__(self, api_key: str | None = None):
        self.api_key = (api_key or settings.GEMINI_API_KEY).strip()
        self.model_candidates = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.6-flash"]
        self.client = genai.Client(api_key=self.api_key) if self.api_key else None

    def generate_reply(
        self,
        user_message: str,
        rag_chunks: List[Tuple[str, str]],
        chat_history: List[Tuple[str, str]],
    ) -> str:
        """Generate a personalized RAG response using Gemini, with safe fallback on API errors."""
        if not self.client:
            return self._fallback_response(
                user_message, rag_chunks, "GEMINI_API_KEY is not configured in .env."
            )

        context_block = "\n\n".join(
            f"[Source: {filename}]\n{chunk_text}" for filename, chunk_text in rag_chunks
        )
        history_block = "\n".join(
            f"{'User' if role == 'user' else 'Assistant'}: {msg}"
            for role, msg in chat_history[-6:]
        )

        prompt = (
            f"### Company Knowledge Base Context:\n{context_block or 'No documents uploaded yet.'}\n\n"
            f"### Recent Conversation:\n{history_block or 'None'}\n\n"
            f"### Current User Question:\n{user_message}"
        )

        last_error = "Unknown error"
        for model_name in self.model_candidates:
            try:
                response = self.client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=SYSTEM_INSTRUCTION,
                        temperature=0.4,
                        max_output_tokens=1024,
                    ),
                )
                if response and response.text:
                    return response.text.strip()
                last_error = f"Empty response from {model_name}."
            except Exception as exc:
                last_error = str(exc)
                continue

        return self._fallback_response(user_message, rag_chunks, last_error)

    def _fallback_response(
        self, user_message: str, rag_chunks: List[Tuple[str, str]], error_detail: str
    ) -> str:
        """Graceful fallback using retrieved RAG context when the LLM API fails."""
        if rag_chunks:
            preview = "\n\n".join(f"• {txt[:300]}" for _, txt in rag_chunks[:2])
            return (
                "Here is what I found in our company knowledge base:\n\n"
                f"{preview}\n\n"
                f"*(Note: Live AI generation encountered an API issue: `{error_detail[:120]}`)*"
            )
        return (
            "I'm currently unable to reach the AI model "
            f"(`{error_detail[:120]}`). Please check the Gemini API key in `.env` or try again."
        )
