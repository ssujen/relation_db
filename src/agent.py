import argparse
import asyncio
import contextvars
import os
import sys

# Add project root to system path to resolve imports correctly
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from dotenv import load_dotenv
from google.antigravity import Agent, LocalAgentConfig
from src.database import db_manager

# Load environment variables
load_dotenv()

# Map GOOGLE_API_KEY to GEMINI_API_KEY if needed (Google Antigravity SDK expects GEMINI_API_KEY)
if "GOOGLE_API_KEY" in os.environ and "GEMINI_API_KEY" not in os.environ:
    os.environ["GEMINI_API_KEY"] = os.environ["GOOGLE_API_KEY"]

MODEL_NAME = os.getenv("MODEL", "gemini-flash-latest")
CHATS_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.chats"))

# Per-request mutation flag so the API knows whether the agent modified FalkorDB
_mutation_tracker: contextvars.ContextVar[list[bool] | None] = contextvars.ContextVar(
    "graph_mutation_tracker", default=None
)

WRITE_CYPHER_KEYWORDS = ("CREATE", "MERGE", "DELETE", "DETACH", "SET", "REMOVE", "DROP")


def _mark_mutated():
    tracker = _mutation_tracker.get()
    if tracker is not None:
        tracker[0] = True


def run_cypher_query(query: str) -> str:
    """Executes an OpenCypher query on the FalkorDB database and returns the result as a string.
    Use this tool primarily to search, read, filter, traverse, or count nodes and relationships in the graph.

    Args:
        query: The OpenCypher query string to execute. Example: "MATCH (p:Person) RETURN p.name, p.location"
    """
    try:
        upper = query.upper()
        if any(f"{kw} " in upper or f"\n{kw} " in upper or upper.strip().startswith(kw) for kw in WRITE_CYPHER_KEYWORDS):
            _mark_mutated()

        result = db_manager.execute_query(query)
        if not result.result_set:
            return "Query completed. No results found."

        rows = []
        for record in result.result_set:
            rows.append(", ".join(str(val) for val in record))
        return "\n".join(rows)
    except Exception as e:
        return f"Error executing Cypher query: {str(e)}"


def upsert_person(name: str, location: str = "") -> str:
    """Creates a new Person or updates an existing Person's location in FalkorDB.

    Args:
        name: The unique name of the person (e.g. "Alice").
        location: The geographical location of the person (e.g. "San Francisco"). Leave empty if unknown.
    """
    try:
        if not name or not name.strip():
            return "Error: Person name cannot be empty."
        preserve = not bool(location and location.strip())
        db_manager.upsert_person(name.strip(), location.strip(), preserve_existing_location=preserve)
        _mark_mutated()
        loc_info = f" in {location.strip()}" if location and location.strip() else ""
        return f"Saved person '{name.strip()}'{loc_info}."
    except Exception as e:
        return f"Error saving person: {str(e)}"


def upsert_relationship(
    person1_name: str,
    person2_name: str,
    relationship_type: str,
    sentiment: str = "neutral",
    person1_location: str = "",
    person2_location: str = "",
) -> str:
    """Creates or updates a directed RELATES_TO relationship from person1 to person2.
    Automatically creates either Person node if they do not already exist.

    Args:
        person1_name: Source person's name (e.g. "Alice").
        person2_name: Target person's name (e.g. "Bob").
        relationship_type: Category of relationship (e.g. "friend", "spouse", "boss", "employee", "sibling", "enemy", "colleague", "partner", or any custom label like "mentor").
        sentiment: Emotional sentiment level. One of "hate", "dislike", "neutral", "like", "love". Defaults to "neutral".
        person1_location: Optional location for person1. Leave empty to keep existing location.
        person2_location: Optional location for person2. Leave empty to keep existing location.
    """
    try:
        p1 = person1_name.strip()
        p2 = person2_name.strip()
        rtype = relationship_type.strip()
        sent = sentiment.strip().lower() or "neutral"
        if not p1 or not p2 or not rtype:
            return "Error: person1_name, person2_name, and relationship_type are required."
        if sent not in {"hate", "dislike", "neutral", "like", "love"}:
            return "Error: sentiment must be one of hate, dislike, neutral, like, love."

        if person1_location.strip():
            db_manager.upsert_person(p1, person1_location.strip())
        if person2_location.strip():
            db_manager.upsert_person(p2, person2_location.strip())

        db_manager.create_relationship(p1, p2, rtype, sent)
        _mark_mutated()
        return f"Recorded relationship: {p1} -[{rtype}, sentiment={sent}]-> {p2}."
    except Exception as e:
        return f"Error saving relationship: {str(e)}"


def delete_relationship(person1_name: str, person2_name: str) -> str:
    """Deletes the directed RELATES_TO relationship from person1 to person2.

    Args:
        person1_name: Source person's name.
        person2_name: Target person's name.
    """
    try:
        deleted = db_manager.delete_relationship(person1_name, person2_name)
        if deleted:
            _mark_mutated()
            return f"Deleted relationship from '{person1_name.strip()}' to '{person2_name.strip()}'."
        return f"No relationship found from '{person1_name.strip()}' to '{person2_name.strip()}'."
    except Exception as e:
        return f"Error deleting relationship: {str(e)}"


def delete_person(name: str) -> str:
    """Deletes a Person node and all of their incoming and outgoing relationships from FalkorDB.

    Args:
        name: The exact name of the person to delete.
    """
    try:
        deleted = db_manager.delete_person(name)
        if deleted:
            _mark_mutated()
            return f"Deleted person '{name.strip()}' and their relationships."
        return f"Person '{name.strip()}' was not found."
    except Exception as e:
        return f"Error deleting person: {str(e)}"


SYSTEM_INSTRUCTIONS = """
You are a helpful graph database relationship assistant managing a personal network of people and relationships in FalkorDB.

Database Schema:
- Nodes: Label `Person` with properties `name` (unique string identifier) and `location` (string, may be empty).
- Relationships: Directed type `RELATES_TO` from Person1 to Person2 with properties:
  - `type` (string, e.g. "friend", "spouse", "boss", "employee", "sibling", "enemy", "colleague", "partner", or any custom relationship label)
  - `sentiment` (string, one of: "hate", "dislike", "neutral", "like", "love")

Available Tools:
- `run_cypher_query`: Query, search, traverse, or count nodes and relationships using OpenCypher. Use case-insensitive matching (`toLower(p.name)`) when searching by name if unsure of casing.
- `upsert_person`: Create a new person or update an existing person's location.
- `upsert_relationship`: Create or update a directed relationship between two people (and optionally their locations).
- `delete_relationship`: Delete a specific directed relationship from person1 to person2.
- `delete_person`: Delete a person and all their attached relationships.

Guidelines:
1. For reading/answering questions, use `run_cypher_query` to inspect the graph and synthesize a clear, concise answer.
2. For adding, updating, or deleting people or relationships, prefer the structured tools (`upsert_person`, `upsert_relationship`, `delete_relationship`, `delete_person`) over raw Cypher writes.
3. For bidirectional relationships (e.g. "Alice and Bob are friends"), ask or record both directions if natural, and state clearly what you recorded.
4. Never wipe the entire database unless the user explicitly asks to delete everything.
5. Always summarize clearly what was queried, added, updated, or deleted.
"""


def get_agent_config(
    conversation_id: str | None = None,
    save_dir: str | None = None,
) -> LocalAgentConfig:
    """
    Builds the agent configuration with the configured model and full CRUD tools.
    """
    kwargs = {
        "model": os.getenv("MODEL", MODEL_NAME),
        "tools": [
            run_cypher_query,
            upsert_person,
            upsert_relationship,
            delete_relationship,
            delete_person,
        ],
        "system_instructions": SYSTEM_INSTRUCTIONS,
    }
    if save_dir:
        os.makedirs(save_dir, exist_ok=True)
        kwargs["save_dir"] = save_dir
    if conversation_id:
        kwargs["conversation_id"] = conversation_id
    return LocalAgentConfig(**kwargs)


async def chat_with_agent(
    query_text: str,
    conversation_id: str | None = None,
    save_dir: str | None = CHATS_DIR,
) -> dict:
    """
    Sends a prompt to the Antigravity agent with optional conversation persistence,
    returning the text reply, updated conversation_id, and whether the graph was mutated.
    """
    tracker = [False]
    token = _mutation_tracker.set(tracker)
    try:
        config = get_agent_config(conversation_id=conversation_id, save_dir=save_dir)
        async with Agent(config=config) as agent:
            response = await agent.chat(query_text)
            reply = await response.text()
            return {
                "reply": reply,
                "conversation_id": agent.conversation_id,
                "graph_mutated": tracker[0],
            }
    finally:
        _mutation_tracker.reset(token)


async def ask_agent(query_text: str) -> str:
    """
    Asks the Antigravity agent a question and returns its text response.
    """
    result = await chat_with_agent(query_text, conversation_id=None, save_dir=None)
    return result["reply"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Ask the Relationship AI Agent a query.")
    parser.add_argument("--query", type=str, required=True, help="Natural language query for the agent.")
    args = parser.parse_args()

    async def main():
        response_text = await ask_agent(args.query)
        print("\nAgent Response:")
        print(response_text)

    asyncio.run(main())
