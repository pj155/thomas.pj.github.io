import { useCallback, useEffect, useRef, useState } from 'react';
import { friendlyError, supabase } from '../lib/supabase';
import { sendMessage } from '../lib/messages';

const PAGE = 100;

/** Loads a room's recent history and keeps it live with Supabase Realtime. */
export function useRoomMessages(roomId, selfId) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [live, setLive] = useState(false);
  const roomRef = useRef(roomId);
  roomRef.current = roomId;

  const merge = useCallback((incoming) => {
    setMessages((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      incoming.forEach((m) => byId.set(m.id, m));
      return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
  }, []);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('messages')
      .select('*')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(PAGE);
    if (roomRef.current !== roomId) return;
    if (err) setError(friendlyError(err, 'Could not load this conversation.'));
    else {
      setError(null);
      merge(data);
    }
    setLoading(false);
  }, [roomId, merge]);

  useEffect(() => {
    setMessages([]);
    setLoading(true);
    setError(null);
    setLive(false);
    load();

    const channel = supabase
      .channel(`room:${roomId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` }, (payload) =>
        merge([payload.new]),
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (payload) =>
        setMessages((prev) => prev.filter((m) => m.id !== payload.old.id)),
      )
      .subscribe((state) => {
        const joined = state === 'SUBSCRIBED';
        setLive(joined);
        // Catch up on anything missed while (re)connecting.
        if (joined) load();
      });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomId, load, merge]);

  const send = useCallback(
    async ({ content = '', card = null }) => {
      const row = await sendMessage({ roomId, senderId: selfId, content, card });
      merge([row]); // show immediately; the realtime echo de-duplicates by id
      return row;
    },
    [roomId, selfId, merge],
  );

  const remove = useCallback(async (id) => {
    const { error: err } = await supabase.from('messages').delete().eq('id', id);
    if (err) throw err;
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  return { messages, loading, error, live, send, remove };
}
