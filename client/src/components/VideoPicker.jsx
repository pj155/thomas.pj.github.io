import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { safeMediaUrl, videoCard } from '../lib/messages';
import { friendlyError } from '../lib/supabase';
import { Modal } from './Modal';
import { ErrorNote, Spinner } from './ui';

/** Pick a finished video from the journal to post into the current room. */
export function VideoPicker({ onClose, onSubmit, onOpenStudio }) {
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(null);

  useEffect(() => {
    api
      .listGenerations()
      .then((list) => setVideos(list.filter((g) => g.status === 'completed' && safeMediaUrl(g.video_url))))
      .catch((err) => setError(err.message));
  }, []);

  async function share(gen) {
    setSending(gen.id);
    setError(null);
    try {
      await onSubmit(videoCard(gen));
      onClose();
    } catch (err) {
      setError(friendlyError(err, 'Could not share the video.'));
      setSending(null);
    }
  }

  return (
    <Modal title="Share a video from your journal" onClose={onClose}>
      <ErrorNote className="mb-3">{error}</ErrorNote>
      {!videos && !error && (
        <p className="flex items-center gap-2 text-sm text-muted"><Spinner /> Loading your journal…</p>
      )}
      {videos?.length === 0 && (
        <div className="space-y-3 text-sm text-muted">
          <p>Your journal has no finished videos yet.</p>
          <button type="button" className="btn-primary" onClick={onOpenStudio}>Open the Studio</button>
        </div>
      )}
      <ul className="grid grid-cols-2 gap-3">
        {videos?.map((g) => (
          <li key={g.id}>
            <button
              type="button"
              onClick={() => share(g)}
              disabled={!!sending}
              className="group block w-full overflow-hidden rounded-lg border border-line text-left hover:border-accent"
            >
              <video src={g.video_url} muted playsInline preload="metadata" className="aspect-video w-full bg-black object-cover" />
              <span className="flex items-center gap-1 p-2 text-xs">
                {sending === g.id && <Spinner size={12} />}
                <span className="line-clamp-2">{g.prompt}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
