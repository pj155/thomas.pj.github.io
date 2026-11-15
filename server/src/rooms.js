/** Mirrors `public.can_access_room` in supabase/schema.sql. */
export function canAccessRoom(roomId, userId) {
  if (typeof roomId !== 'string' || !roomId) return false;
  if (!roomId.startsWith('dm:')) return true;
  return roomId.slice(3).split(':').includes(userId);
}
