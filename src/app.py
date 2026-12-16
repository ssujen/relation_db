import os
import sys
from pathlib import Path
from typing import Literal

# Add project root to system path to resolve imports correctly
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from src.agent import CHATS_DIR, chat_with_agent
from src.database import db_manager

load_dotenv()

SentimentType = Literal["hate", "dislike", "neutral", "like", "love"]

PRESET_RELATIONSHIP_TYPES = [
    "friend",
    "spouse",
    "boss",
    "employee",
    "sibling",
    "enemy",
    "colleague",
    "partner",
    "other",
]

PROJECT_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"


class PersonIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    location: str = Field(default="", max_length=160)

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Name cannot be blank.")
        return cleaned

    @field_validator("location")
    @classmethod
    def strip_location(cls, v: str) -> str:
        return v.strip()


class PersonUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    location: str | None = Field(default=None, max_length=160)

    @field_validator("name")
    @classmethod
    def strip_optional_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Name cannot be blank.")
        return cleaned


class RelationshipIn(BaseModel):
    person1_name: str = Field(..., min_length=1, max_length=120)
    person1_location: str = Field(default="", max_length=160)
    person2_name: str = Field(..., min_length=1, max_length=120)
    person2_location: str = Field(default="", max_length=160)
    type: str = Field(..., min_length=1, max_length=64)
    sentiment: SentimentType = "neutral"

    @field_validator("person1_name", "person2_name", "type")
    @classmethod
    def strip_required(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank.")
        return cleaned

    @field_validator("person1_location", "person2_location")
    @classmethod
    def strip_optional(cls, v: str) -> str:
        return v.strip()


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    conversation_id: str | None = None

    @field_validator("message")
    @classmethod
    def strip_message(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Message cannot be blank.")
        return cleaned


class ChatResetRequest(BaseModel):
    conversation_id: str | None = None


app = FastAPI(
    title="RelationDB — Graph-Relational AI Dashboard",
    version="2.0.0",
)


def _db_error(exc: Exception) -> HTTPException:
    return HTTPException(status_code=503, detail=f"Database error: {str(exc)}")


@app.get("/api/health")
async def health():
    try:
        stats = await run_in_threadpool(db_manager.get_stats)
        return {"status": "ok", "database": "connected", "stats": stats}
    except Exception as exc:
        return JSONResponse(
            status_code=503,
            content={"status": "degraded", "database": "disconnected", "error": str(exc)},
        )


@app.get("/api/meta")
async def metadata():
    return {
        "relationship_types": PRESET_RELATIONSHIP_TYPES,
        "sentiments": ["hate", "dislike", "neutral", "like", "love"],
    }


@app.get("/api/graph")
async def get_graph():
    try:
        return await run_in_threadpool(db_manager.get_graph_snapshot)
    except Exception as exc:
        raise _db_error(exc)


@app.post("/api/people", status_code=201)
async def create_or_update_person(payload: PersonIn):
    try:
        await run_in_threadpool(db_manager.upsert_person, payload.name, payload.location)
        return {"name": payload.name, "location": payload.location}
    except Exception as exc:
        raise _db_error(exc)


@app.put("/api/people/{name}")
async def update_person(name: str, payload: PersonUpdate):
    try:
        updated = await run_in_threadpool(
            db_manager.update_person,
            name,
            payload.name,
            payload.location,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except Exception as exc:
        raise _db_error(exc)

    if updated is None:
        raise HTTPException(status_code=404, detail=f"Person '{name}' not found.")
    return updated


@app.delete("/api/people/{name}")
async def delete_person(name: str):
    try:
        deleted = await run_in_threadpool(db_manager.delete_person, name)
    except Exception as exc:
        raise _db_error(exc)

    if not deleted:
        raise HTTPException(status_code=404, detail=f"Person '{name}' not found.")
    return {"deleted": True, "name": name}


@app.post("/api/relationships", status_code=201)
async def create_or_update_relationship(payload: RelationshipIn):
    try:
        if payload.person1_location:
            await run_in_threadpool(db_manager.upsert_person, payload.person1_name, payload.person1_location)
        else:
            await run_in_threadpool(
                db_manager.upsert_person, payload.person1_name, "", True
            )

        if payload.person2_location:
            await run_in_threadpool(db_manager.upsert_person, payload.person2_name, payload.person2_location)
        else:
            await run_in_threadpool(
                db_manager.upsert_person, payload.person2_name, "", True
            )

        await run_in_threadpool(
            db_manager.create_relationship,
            payload.person1_name,
            payload.person2_name,
            payload.type,
            payload.sentiment,
        )
        return {
            "source": payload.person1_name,
            "target": payload.person2_name,
            "type": payload.type,
            "sentiment": payload.sentiment,
        }
    except Exception as exc:
        raise _db_error(exc)


@app.delete("/api/relationships")
async def delete_relationship(
    source: str = Query(..., min_length=1),
    target: str = Query(..., min_length=1),
):
    try:
        deleted = await run_in_threadpool(db_manager.delete_relationship, source, target)
    except Exception as exc:
        raise _db_error(exc)

    if not deleted:
        raise HTTPException(
            status_code=404,
            detail=f"Relationship from '{source}' to '{target}' not found.",
        )
    return {"deleted": True, "source": source, "target": target}


@app.delete("/api/graph")
async def clear_graph():
    try:
        await run_in_threadpool(db_manager.clear_graph)
        return {"cleared": True}
    except Exception as exc:
        raise _db_error(exc)


@app.post("/api/chat")
async def chat(payload: ChatRequest):
    try:
        result = await chat_with_agent(
            payload.message,
            conversation_id=payload.conversation_id,
            save_dir=CHATS_DIR,
        )
        return result
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"AI Agent error: {str(exc)}")


@app.post("/api/chat/reset")
async def reset_chat(payload: ChatResetRequest | None = None):
    if payload and payload.conversation_id:
        # Remove persisted chat trajectory file if safe path inside CHATS_DIR
        safe_name = os.path.basename(payload.conversation_id)
        for candidate in (safe_name, f"traj-{safe_name}"):
            full_path = os.path.join(CHATS_DIR, candidate)
            if os.path.isfile(full_path):
                try:
                    os.remove(full_path)
                except OSError:
                    pass
    return {"reset": True}


# --- Static PWA Hosting ---
if (FRONTEND_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")
if (FRONTEND_DIST / "icons").is_dir():
    app.mount("/icons", StaticFiles(directory=FRONTEND_DIST / "icons"), name="icons")


@app.get("/manifest.webmanifest")
async def manifest():
    path = FRONTEND_DIST / "manifest.webmanifest"
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Web manifest not built yet.")
    return FileResponse(
        path,
        media_type="application/manifest+json",
        headers={"Cache-Control": "no-cache"},
    )


@app.get("/sw.js")
async def service_worker():
    path = FRONTEND_DIST / "sw.js"
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Service worker not built yet.")
    return FileResponse(
        path,
        media_type="application/javascript",
        headers={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"},
    )


@app.get("/{full_path:path}")
async def spa_fallback(full_path: str):
    if full_path.startswith("api/") or full_path == "api":
        raise HTTPException(status_code=404, detail="API endpoint not found.")

    if FRONTEND_DIST.is_dir():
        candidate = (FRONTEND_DIST / full_path).resolve()
        if (
            full_path
            and candidate.is_file()
            and str(candidate).startswith(str(FRONTEND_DIST.resolve()))
        ):
            return FileResponse(candidate)

        index_file = FRONTEND_DIST / "index.html"
        if index_file.is_file():
            return FileResponse(index_file, headers={"Cache-Control": "no-cache"})

    return JSONResponse(
        status_code=200,
        content={
            "message": "RelationDB API is running. Build frontend/ to serve the PWA.",
        },
    )
