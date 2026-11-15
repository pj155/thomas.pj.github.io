import { useState } from 'react';
import { CARD_TYPES } from '../lib/rooms';
import { friendlyError } from '../lib/supabase';
import { Modal } from './Modal';
import { ErrorNote, Spinner } from './ui';

/** Form for a structured Cultural Knowledge Card. */
export function CardComposer({ onClose, onSubmit, defaultOrigin = '' }) {
  const [type, setType] = useState('recipe');
  const [title, setTitle] = useState('');
  const [origin, setOrigin] = useState(defaultOrigin);
  const [detail, setDetail] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const spec = CARD_TYPES[type];

  async function submit(e) {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      setError('Give the card a title and fill in the main section.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        type,
        title: title.trim(),
        origin: origin.trim() || null,
        detail: detail.trim() || null,
        body: body.trim(),
      });
      onClose();
    } catch (err) {
      setError(friendlyError(err, 'Could not share the card.'));
      setBusy(false);
    }
  }

  return (
    <Modal title="Share a knowledge card" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div role="radiogroup" aria-label="Card type" className="flex flex-wrap gap-2">
          {Object.entries(CARD_TYPES).map(([id, t]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={type === id}
              onClick={() => setType(id)}
              className={`chip ${type === id ? 'chip-on' : ''}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div>
          <label className="label" htmlFor="card-title">{spec.titleHint}</label>
          <input id="card-title" className="field" maxLength={200} required value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="card-origin">Where it comes from</label>
          <input id="card-origin" className="field" maxLength={80} placeholder="Region, people or language" value={origin} onChange={(e) => setOrigin(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="card-detail">{spec.detailLabel}</label>
          <textarea id="card-detail" className="field" rows={3} maxLength={1500} placeholder={spec.detailHint} value={detail} onChange={(e) => setDetail(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="card-body">{spec.bodyLabel}</label>
          <textarea id="card-body" className="field" rows={5} maxLength={4000} required value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy && <Spinner />} Share card
          </button>
        </div>
      </form>
    </Modal>
  );
}
