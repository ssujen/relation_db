import { useEffect, useId, useState } from 'react';
import { ArrowRight, PlusCircle } from 'lucide-react';
import { PRESET_TYPES, SENTIMENTS, type PersonNode, type Sentiment } from '../types';

export interface RelationshipPrefill {
  person1_name?: string;
  person1_location?: string;
  person2_name?: string;
  person2_location?: string;
  type?: string;
  sentiment?: Sentiment;
}

interface IngestFormProps {
  people: PersonNode[];
  offline: boolean;
  prefill?: RelationshipPrefill | null;
  onClearPrefill?: () => void;
  onSubmit: (payload: {
    person1_name: string;
    person1_location: string;
    person2_name: string;
    person2_location: string;
    type: string;
    sentiment: Sentiment;
  }) => Promise<void>;
}

export function IngestForm({
  people,
  offline,
  prefill,
  onClearPrefill,
  onSubmit,
}: IngestFormProps) {
  const [p1Name, setP1Name] = useState('');
  const [p1Loc, setP1Loc] = useState('');
  const [p2Name, setP2Name] = useState('');
  const [p2Loc, setP2Loc] = useState('');
  const [relType, setRelType] = useState('friend');
  const [sentiment, setSentiment] = useState<Sentiment>('neutral');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const headingId = useId();
  const peopleListId = useId();
  const typeListId = useId();

  useEffect(() => {
    if (!prefill) return;
    if (prefill.person1_name !== undefined) setP1Name(prefill.person1_name);
    if (prefill.person1_location !== undefined) setP1Loc(prefill.person1_location);
    if (prefill.person2_name !== undefined) setP2Name(prefill.person2_name);
    if (prefill.person2_location !== undefined) setP2Loc(prefill.person2_location);
    if (prefill.type !== undefined) setRelType(prefill.type);
    if (prefill.sentiment !== undefined) setSentiment(prefill.sentiment);
  }, [prefill]);

  // Auto-fill known location when selecting an existing person
  const handlePersonChange = (
    value: string,
    setName: (v: string) => void,
    setLoc: (v: string) => void,
    currentLoc: string
  ) => {
    setName(value);
    setError(null);
    if (!currentLoc) {
      const match = people.find((p) => p.name.toLowerCase() === value.trim().toLowerCase());
      if (match?.location) setLoc(match.location);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (offline) {
      setError('You are offline. Reconnect to save changes.');
      return;
    }
    if (!p1Name.trim() || !p2Name.trim() || !relType.trim()) {
      setError('Please enter both people names and a relationship type.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        person1_name: p1Name.trim(),
        person1_location: p1Loc.trim(),
        person2_name: p2Name.trim(),
        person2_location: p2Loc.trim(),
        type: relType.trim(),
        sentiment,
      });
      setP1Name('');
      setP1Loc('');
      setP2Name('');
      setP2Loc('');
      setRelType('friend');
      setSentiment('neutral');
      onClearPrefill?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save relationship.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="panel card" aria-labelledby={headingId}>
      <div className="panel-header">
        <div>
          <h2 id={headingId} className="panel-title">
            Add or Update Relationship
          </h2>
          <p className="panel-subtitle">
            Connect two people with a preset or custom relationship label.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="ingest-form" aria-labelledby={headingId} noValidate>
        <datalist id={peopleListId}>
          {people.map((p) => (
            <option key={p.name} value={p.name} />
          ))}
        </datalist>

        <datalist id={typeListId}>
          {PRESET_TYPES.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        <fieldset className="form-fieldset">
          <legend>Person 1 (Source)</legend>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="p1-name">
                Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="p1-name"
                name="person1_name"
                type="text"
                list={peopleListId}
                required
                placeholder="e.g. Alice"
                enterKeyHint="next"
                value={p1Name}
                onChange={(e) => handlePersonChange(e.target.value, setP1Name, setP1Loc, p1Loc)}
              />
            </div>
            <div className="field">
              <label htmlFor="p1-location">Location</label>
              <input
                id="p1-location"
                name="person1_location"
                type="text"
                placeholder="e.g. San Francisco"
                enterKeyHint="next"
                value={p1Loc}
                onChange={(e) => setP1Loc(e.target.value)}
              />
            </div>
          </div>
        </fieldset>

        <fieldset className="form-fieldset">
          <legend>Relationship</legend>
          <div className="field">
            <label htmlFor="rel-type">
              Type (choose preset or type custom) <span aria-hidden="true">*</span>
            </label>
            <input
              id="rel-type"
              name="type"
              type="text"
              list={typeListId}
              required
              placeholder="e.g. friend, mentor, neighbor…"
              enterKeyHint="next"
              value={relType}
              onChange={(e) => {
                setRelType(e.target.value);
                setError(null);
              }}
            />
            <div className="chip-row" aria-label="Quick relationship types">
              {PRESET_TYPES.slice(0, 7).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`chip ${relType.toLowerCase() === preset ? 'chip-active' : ''}`}
                  onClick={() => setRelType(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <fieldset className="sentiment-fieldset">
            <legend>Emotional Sentiment</legend>
            <div className="sentiment-group">
              {SENTIMENTS.map((item) => {
                const inputId = `sentiment-${item.value}`;
                return (
                  <label
                    key={item.value}
                    htmlFor={inputId}
                    className={`sentiment-option sentiment-${item.value} ${
                      sentiment === item.value ? 'is-selected' : ''
                    }`}
                  >
                    <input
                      id={inputId}
                      type="radio"
                      name="sentiment"
                      value={item.value}
                      checked={sentiment === item.value}
                      onChange={() => setSentiment(item.value)}
                      className="visually-hidden"
                    />
                    <span aria-hidden="true" className="sentiment-emoji">
                      {item.emoji}
                    </span>
                    <span>{item.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </fieldset>

        <fieldset className="form-fieldset">
          <legend>Person 2 (Target)</legend>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="p2-name">
                Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="p2-name"
                name="person2_name"
                type="text"
                list={peopleListId}
                required
                placeholder="e.g. Bob"
                enterKeyHint="next"
                value={p2Name}
                onChange={(e) => handlePersonChange(e.target.value, setP2Name, setP2Loc, p2Loc)}
              />
            </div>
            <div className="field">
              <label htmlFor="p2-location">Location</label>
              <input
                id="p2-location"
                name="person2_location"
                type="text"
                placeholder="e.g. Seattle"
                enterKeyHint="done"
                value={p2Loc}
                onChange={(e) => setP2Loc(e.target.value)}
              />
            </div>
          </div>
        </fieldset>

        {p1Name.trim() && p2Name.trim() && relType.trim() && (
          <div className="preview-pill" aria-live="polite">
            <strong>{p1Name.trim()}</strong>
            <ArrowRight size={14} aria-hidden="true" />
            <span className={`badge badge-${sentiment}`}>{relType.trim()}</span>
            <ArrowRight size={14} aria-hidden="true" />
            <strong>{p2Name.trim()}</strong>
          </div>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button
          type="submit"
          className="btn btn-primary btn-block"
          disabled={submitting || offline}
        >
          <PlusCircle size={18} aria-hidden="true" />
          <span>{submitting ? 'Saving…' : 'Save Relationship'}</span>
        </button>
      </form>
    </section>
  );
}
