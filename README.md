# iTPRENEUR AI Career & Placement Assistant (RAG + Admin Panel)

A full-stack **GenAI + RAG Chatbot** built with **FastAPI**, **Google Gemini**, **SQLAlchemy (SQLite / MySQL)**, **Tailwind CSS**, and **Docker**.

## Key Features
- **Personalized RAG Chatbot**: Answers student & recruiter questions using iTPRENEUR's uploaded knowledge base rather than generic AI guesses.
- **Admin & RAG Training Panel** (`/static/index.html` -> *Admin & RAG Panel* tab):
  - Upload `.txt`, `.md`, `.json`, `.csv`, or `.pdf` files to train the chatbot live (**File Handling**).
  - Add manual FAQ / service text directly from the UI.
  - View, update, and delete captured leads (**SQL CRUD**).
  - Inspect recent chat logs and RAG chunk counts without opening the database.
- **Auto-Generated Swagger API Docs**: Visit `/docs`.
- **Docker & Render Ready**: Includes `Dockerfile` and `render.yaml`.

## Run Locally
```powershell
.\venv\Scripts\uvicorn.exe app.main:app --reload
```
Then open `http://127.0.0.1:8000` in your browser.
