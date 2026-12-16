import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, Edit2, Link2, MapPin, Search, Trash2, Users } from 'lucide-react';
import type { PersonNode, RelationshipEdge } from '../types';

interface DirectoryViewProps {
  nodes: PersonNode[];
  edges: RelationshipEdge[];
  offline: boolean;
  editingPerson: PersonNode | null;
  onStartEditPerson: (person: PersonNode | null) => void;
  onSavePerson: (currentName: string, data: { name: string; location: string }) => Promise<void>;
  onDeletePerson: (person: PersonNode) => void;
  onDeleteEdge: (edge: RelationshipEdge) => void;
  onConnectFrom: (person: PersonNode) => void;
}

export function DirectoryView({
  nodes,
  edges,
  offline,
  editingPerson,
  onStartEditPerson,
  onSavePerson,
  onDeletePerson,
  onDeleteEdge,
  onConnectFrom,
}: DirectoryViewProps) {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<'people' | 'relationships'>('people');
  const [editName, setEditName] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const headingId = useId();
  const editDialogTitleId = useId();
  const editDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = editDialogRef.current;
    if (!dialog) return;
    if (editingPerson) {
      setEditName(editingPerson.name);
      setEditLocation(editingPerson.location);
      setEditError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [editingPerson]);

  const q = query.trim().toLowerCase();

  const filteredPeople = useMemo(() => {
    if (!q) return nodes;
    return nodes.filter(
      (p) =>
        p.name.toLowerCase().includes(q) || (p.location || '').toLowerCase().includes(q)
    );
  }, [nodes, q]);

  const filteredEdges = useMemo(() => {
    if (!q) return edges;
    return edges.filter(
      (e) =>
        e.source.toLowerCase().includes(q) ||
        e.target.toLowerCase().includes(q) ||
        e.type.toLowerCase().includes(q) ||
        e.sentiment.toLowerCase().includes(q)
    );
  }, [edges, q]);

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPerson) return;
    if (!editName.trim()) {
      setEditError('Name cannot be empty.');
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      await onSavePerson(editingPerson.name, {
        name: editName.trim(),
        location: editLocation.trim(),
      });
      onStartEditPerson(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update person.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel card directory-panel" aria-labelledby={headingId}>
      <div className="panel-header">
        <div>
          <h2 id={headingId} className="panel-title">
            Directory
          </h2>
          <p className="panel-subtitle">
            Browse, search, edit, or delete individual people and connections.
          </p>
        </div>
      </div>

      <search className="search-bar">
        <label htmlFor="directory-search" className="visually-hidden">
          Search people, locations, or relationships
        </label>
        <Search size={18} className="search-icon" aria-hidden="true" />
        <input
          id="directory-search"
          type="search"
          placeholder="Search name, city, type, or sentiment…"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </search>

      <div className="segmented-control" role="tablist" aria-label="Directory views">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'people'}
          className={`segment-btn ${section === 'people' ? 'is-active' : ''}`}
          onClick={() => setSection('people')}
        >
          <Users size={16} aria-hidden="true" />
          <span>People ({filteredPeople.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'relationships'}
          className={`segment-btn ${section === 'relationships' ? 'is-active' : ''}`}
          onClick={() => setSection('relationships')}
        >
          <Link2 size={16} aria-hidden="true" />
          <span>Relationships ({filteredEdges.length})</span>
        </button>
      </div>

      {section === 'people' ? (
        filteredPeople.length === 0 ? (
          <div className="empty-state">
            <p>{q ? 'No people match your search.' : 'No people recorded yet.'}</p>
          </div>
        ) : (
          <ul className="entity-list" role="list">
            {filteredPeople.map((person) => (
              <li key={person.name} className="entity-row">
                <div className="entity-main">
                  <div className="avatar" aria-hidden="true">
                    {person.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="entity-text">
                    <strong>{person.name}</strong>
                    <span className="muted inline-meta">
                      <MapPin size={13} aria-hidden="true" />
                      {person.location || 'No location'} · {person.connections}{' '}
                      {person.connections === 1 ? 'link' : 'links'}
                    </span>
                  </div>
                </div>
                <div className="entity-actions">
                  <button
                    type="button"
                    className="btn-icon"
                    disabled={offline}
                    aria-label={`Add relationship from ${person.name}`}
                    onClick={() => onConnectFrom(person)}
                  >
                    <Link2 size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    disabled={offline}
                    aria-label={`Edit ${person.name}`}
                    onClick={() => onStartEditPerson(person)}
                  >
                    <Edit2 size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn-icon btn-icon-danger"
                    disabled={offline}
                    aria-label={`Delete ${person.name}`}
                    onClick={() => onDeletePerson(person)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : filteredEdges.length === 0 ? (
        <div className="empty-state">
          <p>{q ? 'No relationships match your search.' : 'No relationships recorded yet.'}</p>
        </div>
      ) : (
        <ul className="entity-list" role="list">
          {filteredEdges.map((edge) => (
            <li key={`${edge.source}->${edge.target}`} className="entity-row">
              <div className="entity-main">
                <div className="entity-text">
                  <div className="edge-title">
                    <strong>{edge.source}</strong>
                    <ArrowRight size={14} aria-hidden="true" />
                    <strong>{edge.target}</strong>
                  </div>
                  <div className="inline-meta">
                    <span className={`badge badge-${edge.sentiment}`}>{edge.type}</span>
                    <span className="muted">{edge.sentiment}</span>
                  </div>
                </div>
              </div>
              <div className="entity-actions">
                <button
                  type="button"
                  className="btn-icon btn-icon-danger"
                  disabled={offline}
                  aria-label={`Delete relationship from ${edge.source} to ${edge.target}`}
                  onClick={() => onDeleteEdge(edge)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Edit Person Modal */}
      <dialog
        ref={editDialogRef}
        className="modal-dialog"
        aria-labelledby={editDialogTitleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!saving) onStartEditPerson(null);
        }}
      >
        <form className="modal-body" onSubmit={handleEditSubmit}>
          <h1 id={editDialogTitleId} className="modal-title">
            Edit Person
          </h1>
          <div className="field">
            <label htmlFor="edit-person-name">
              Name <span aria-hidden="true">*</span>
            </label>
            <input
              id="edit-person-name"
              type="text"
              required
              autoFocus
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="edit-person-location">Location</label>
            <input
              id="edit-person-location"
              type="text"
              value={editLocation}
              onChange={(e) => setEditLocation(e.target.value)}
            />
          </div>
          {editError && (
            <p className="form-error" role="alert">
              {editError}
            </p>
          )}
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={saving}
              onClick={() => onStartEditPerson(null)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
