import os
import sys

# Add project root to system path to resolve imports correctly
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import pytest
from src.database import db_manager


def _falkordb_available() -> bool:
    try:
        db_manager.get_stats()
        return True
    except Exception:
        return False


@pytest.mark.skipif(not _falkordb_available(), reason="FalkorDB is not running locally")
def test_database_operations():
    # Clear the graph to ensure clean test state
    db_manager.clear_graph()

    # 1. Upsert nodes
    db_manager.upsert_person("Alice", "New York")
    db_manager.upsert_person("Bob", "Los Angeles")

    # Verify nodes exist via custom query
    res_nodes = db_manager.execute_query("MATCH (p:Person) RETURN p.name, p.location")
    nodes = {row[0]: row[1] for row in res_nodes.result_set}

    assert "Alice" in nodes
    assert nodes["Alice"] == "New York"
    assert "Bob" in nodes
    assert nodes["Bob"] == "Los Angeles"

    # 2. Create relationship (including custom type)
    db_manager.create_relationship("Alice", "Bob", "mentor", "love")

    snapshot = db_manager.get_graph_snapshot()
    assert snapshot["stats"] == {"people": 2, "relationships": 1}
    assert snapshot["edges"][0]["type"] == "mentor"
    assert snapshot["edges"][0]["sentiment"] == "love"

    # 3. Update person
    updated = db_manager.update_person("Bob", "Robert", "San Diego")
    assert updated == {"name": "Robert", "location": "San Diego"}

    # 4. Delete relationship
    assert db_manager.delete_relationship("Alice", "Robert") is True
    assert db_manager.delete_relationship("Alice", "Robert") is False

    # 5. Delete person
    assert db_manager.delete_person("Robert") is True
    assert db_manager.delete_person("Robert") is False

    # 6. Clear graph
    db_manager.clear_graph()
    res_empty = db_manager.execute_query("MATCH (n) RETURN count(n)")
    assert res_empty.result_set[0][0] == 0
