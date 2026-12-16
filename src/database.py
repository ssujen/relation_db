import os
from typing import Any
from dotenv import load_dotenv
from falkordb import FalkorDB

# Load environment variables
load_dotenv()

FALKORDB_HOST = os.getenv("FALKORDB_HOST", "localhost")
FALKORDB_PORT = int(os.getenv("FALKORDB_PORT", "6379"))
GRAPH_NAME = os.getenv("GRAPH_NAME", "relationships_graph")


class DatabaseManager:
    def __init__(
        self,
        host: str | None = None,
        port: int | None = None,
        graph_name: str | None = None,
    ):
        self.host = host or FALKORDB_HOST
        self.port = port or FALKORDB_PORT
        self.graph_name = graph_name or GRAPH_NAME
        self._client: FalkorDB | None = None
        self._graph = None

    @property
    def client(self) -> FalkorDB:
        if self._client is None:
            self._client = FalkorDB(host=self.host, port=self.port)
        return self._client

    @property
    def graph(self):
        if self._graph is None:
            self._graph = self.client.select_graph(self.graph_name)
        return self._graph

    def reset_connection(self):
        self._client = None
        self._graph = None

    def upsert_person(self, name: str, location: str = "", preserve_existing_location: bool = False):
        """
        Creates or updates a Person node with name and location.
        name is unique.
        """
        clean_name = name.strip()
        clean_loc = (location or "").strip()

        if preserve_existing_location and not clean_loc:
            query = """
            MERGE (p:Person {name: $name})
            ON CREATE SET p.location = ''
            RETURN p
            """
            return self.graph.query(query, {"name": clean_name})

        query = """
        MERGE (p:Person {name: $name})
        SET p.location = $location
        RETURN p
        """
        params = {"name": clean_name, "location": clean_loc}
        return self.graph.query(query, params)

    def update_person(self, current_name: str, new_name: str | None = None, location: str | None = None) -> dict[str, Any] | None:
        """
        Updates an existing Person node's name and/or location.
        Returns updated person dict or None if not found.
        """
        cur = current_name.strip()
        check = self.graph.query("MATCH (p:Person {name: $name}) RETURN p.name, p.location", {"name": cur})
        if not check.result_set:
            return None

        existing_name, existing_loc = check.result_set[0]
        target_name = new_name.strip() if new_name is not None and new_name.strip() else existing_name
        target_loc = location.strip() if location is not None else (existing_loc or "")

        if target_name != cur:
            conflict = self.graph.query("MATCH (p:Person {name: $name}) RETURN count(p)", {"name": target_name})
            if conflict.result_set and conflict.result_set[0][0] > 0:
                raise ValueError(f"A person named '{target_name}' already exists.")

        query = """
        MATCH (p:Person {name: $current_name})
        SET p.name = $new_name, p.location = $location
        RETURN p.name, p.location
        """
        res = self.graph.query(
            query,
            {"current_name": cur, "new_name": target_name, "location": target_loc},
        )
        row = res.result_set[0]
        return {"name": row[0], "location": row[1] or ""}

    def delete_person(self, name: str) -> bool:
        """
        Deletes a Person node and all attached relationships.
        Returns True if a node was deleted, False otherwise.
        """
        clean_name = name.strip()
        check = self.graph.query("MATCH (p:Person {name: $name}) RETURN count(p)", {"name": clean_name})
        if not check.result_set or check.result_set[0][0] == 0:
            return False

        self.graph.query("MATCH (p:Person {name: $name}) DETACH DELETE p", {"name": clean_name})
        return True

    def create_relationship(self, person1_name: str, person2_name: str, rel_type: str, sentiment: str):
        """
        Creates or updates a directed RELATES_TO edge from person1 to person2
        with type and sentiment properties.
        Assumes both Person nodes already exist or are merged.
        """
        p1 = person1_name.strip()
        p2 = person2_name.strip()
        rtype = rel_type.strip()
        sent = sentiment.strip()

        # Ensure nodes exist without overwriting existing locations
        self.graph.query("MERGE (p:Person {name: $name}) ON CREATE SET p.location = ''", {"name": p1})
        self.graph.query("MERGE (p:Person {name: $name}) ON CREATE SET p.location = ''", {"name": p2})

        query = """
        MATCH (p1:Person {name: $p1_name}), (p2:Person {name: $p2_name})
        MERGE (p1)-[r:RELATES_TO]->(p2)
        SET r.type = $type, r.sentiment = $sentiment
        RETURN r
        """
        params = {
            "p1_name": p1,
            "p2_name": p2,
            "type": rtype,
            "sentiment": sent,
        }
        return self.graph.query(query, params)

    def delete_relationship(self, person1_name: str, person2_name: str) -> bool:
        """
        Deletes the directed RELATES_TO edge from person1 to person2.
        Returns True if an edge was deleted, False otherwise.
        """
        p1 = person1_name.strip()
        p2 = person2_name.strip()
        check = self.graph.query(
            "MATCH (p1:Person {name: $p1})-[r:RELATES_TO]->(p2:Person {name: $p2}) RETURN count(r)",
            {"p1": p1, "p2": p2},
        )
        if not check.result_set or check.result_set[0][0] == 0:
            return False

        self.graph.query(
            "MATCH (p1:Person {name: $p1})-[r:RELATES_TO]->(p2:Person {name: $p2}) DELETE r",
            {"p1": p1, "p2": p2},
        )
        return True

    def get_all_people(self) -> list[dict[str, Any]]:
        """Returns all Person nodes with their location and connection count."""
        query = """
        MATCH (p:Person)
        OPTIONAL MATCH (p)-[r:RELATES_TO]-()
        RETURN p.name, p.location, count(r)
        ORDER BY toLower(p.name)
        """
        res = self.graph.query(query)
        return [
            {
                "name": row[0],
                "location": row[1] or "",
                "connections": int(row[2] or 0),
            }
            for row in (res.result_set or [])
        ]

    def get_all_relationships(self) -> list[dict[str, Any]]:
        """Returns all directed RELATES_TO edges."""
        query = """
        MATCH (p1:Person)-[r:RELATES_TO]->(p2:Person)
        RETURN p1.name, p2.name, r.type, r.sentiment
        ORDER BY toLower(p1.name), toLower(p2.name)
        """
        res = self.graph.query(query)
        return [
            {
                "source": row[0],
                "target": row[1],
                "type": row[2] or "other",
                "sentiment": row[3] or "neutral",
            }
            for row in (res.result_set or [])
        ]

    def get_graph_snapshot(self) -> dict[str, Any]:
        """Returns complete nodes, edges, and summary counts."""
        nodes = self.get_all_people()
        edges = self.get_all_relationships()
        return {
            "nodes": nodes,
            "edges": edges,
            "stats": {
                "people": len(nodes),
                "relationships": len(edges),
            },
        }

    def get_stats(self) -> dict[str, Any]:
        """Returns live node and edge counts."""
        nodes_res = self.graph.query("MATCH (n:Person) RETURN count(n)")
        rels_res = self.graph.query("MATCH ()-[r:RELATES_TO]->() RETURN count(r)")
        return {
            "people": int(nodes_res.result_set[0][0]) if nodes_res.result_set else 0,
            "relationships": int(rels_res.result_set[0][0]) if rels_res.result_set else 0,
        }

    def execute_query(self, query: str, params: dict | None = None):
        """
        Executes a Cypher query against the graph and returns the result.
        """
        return self.graph.query(query, params)

    def clear_graph(self):
        """
        Deletes all nodes and edges from the graph.
        """
        query = "MATCH (n) DETACH DELETE n"
        return self.graph.query(query)


# Global database manager instance
db_manager = DatabaseManager()
