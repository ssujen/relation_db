import os
import sys
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient
from src.app import app

client = TestClient(app)


def test_metadata_endpoint():
    res = client.get("/api/meta")
    assert res.status_code == 200
    body = res.json()
    assert "friend" in body["relationship_types"]
    assert body["sentiments"] == ["hate", "dislike", "neutral", "like", "love"]


def test_get_graph_endpoint():
    snapshot = {
        "nodes": [{"name": "Alice", "location": "NYC", "connections": 1}],
        "edges": [{"source": "Alice", "target": "Bob", "type": "mentor", "sentiment": "love"}],
        "stats": {"people": 1, "relationships": 1},
    }
    with patch("src.app.db_manager.get_graph_snapshot", return_value=snapshot):
        res = client.get("/api/graph")
        assert res.status_code == 200
        assert res.json() == snapshot


def test_create_custom_relationship_type():
    with (
        patch("src.app.db_manager.upsert_person") as mock_upsert,
        patch("src.app.db_manager.create_relationship") as mock_rel,
    ):
        res = client.post(
            "/api/relationships",
            json={
                "person1_name": "Alice",
                "person1_location": "Seattle",
                "person2_name": "Bob",
                "person2_location": "",
                "type": "running partner",
                "sentiment": "like",
            },
        )
        assert res.status_code == 201
        assert res.json()["type"] == "running partner"
        assert mock_upsert.call_count == 2
        mock_rel.assert_called_once_with("Alice", "Bob", "running partner", "like")


def test_invalid_sentiment_rejected():
    res = client.post(
        "/api/relationships",
        json={
            "person1_name": "Alice",
            "person2_name": "Bob",
            "type": "friend",
            "sentiment": "obsessed",
        },
    )
    assert res.status_code == 422


def test_update_and_delete_person():
    with patch(
        "src.app.db_manager.update_person",
        return_value={"name": "Alice Smith", "location": "Austin"},
    ):
        res = client.put("/api/people/Alice", json={"name": "Alice Smith", "location": "Austin"})
        assert res.status_code == 200
        assert res.json() == {"name": "Alice Smith", "location": "Austin"}

    with patch("src.app.db_manager.delete_person", return_value=True):
        res = client.delete("/api/people/Alice%20Smith")
        assert res.status_code == 200
        assert res.json()["deleted"] is True

    with patch("src.app.db_manager.delete_person", return_value=False):
        res = client.delete("/api/people/Nobody")
        assert res.status_code == 404


def test_delete_relationship():
    with patch("src.app.db_manager.delete_relationship", return_value=True):
        res = client.delete("/api/relationships", params={"source": "Alice", "target": "Bob"})
        assert res.status_code == 200
        assert res.json()["deleted"] is True

    with patch("src.app.db_manager.delete_relationship", return_value=False):
        res = client.delete("/api/relationships", params={"source": "Alice", "target": "Nobody"})
        assert res.status_code == 404


def test_chat_endpoint_returns_mutation_flag():
    fake_result = {
        "reply": "Added Alice as Bob's friend.",
        "conversation_id": "conv-123",
        "graph_mutated": True,
    }
    with patch("src.app.chat_with_agent", new=AsyncMock(return_value=fake_result)):
        res = client.post("/api/chat", json={"message": "Add Alice as Bob's friend"})
        assert res.status_code == 200
        assert res.json() == fake_result


def test_clear_graph_endpoint():
    with patch("src.app.db_manager.clear_graph", return_value=MagicMock()) as mock_clear:
        res = client.delete("/api/graph")
        assert res.status_code == 200
        assert res.json() == {"cleared": True}
        mock_clear.assert_called_once()


def test_pwa_static_assets():
    index_res = client.get("/")
    assert index_res.status_code == 200
    assert "manifest.webmanifest" in index_res.text

    manifest_res = client.get("/manifest.webmanifest")
    assert manifest_res.status_code == 200
    assert "application/manifest+json" in manifest_res.headers["content-type"]
    manifest = manifest_res.json()
    assert manifest["display"] == "standalone"
    assert len(manifest["icons"]) >= 3

    sw_res = client.get("/sw.js")
    assert sw_res.status_code == 200
    assert "javascript" in sw_res.headers["content-type"]

    icon_res = client.get("/icons/icon-192.png")
    assert icon_res.status_code == 200
    assert icon_res.headers["content-type"] == "image/png"

