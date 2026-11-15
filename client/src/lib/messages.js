import { supabase } from './supabase';

/** Post a message (optionally with a knowledge card or shared video) to a room. */
export async function sendMessage({ roomId, senderId, content = '', card = null }) {
  const { data, error } = await supabase
    .from('messages')
    .insert({ room_id: roomId, sender_id: senderId, content: content.trim(), card_data: card })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export const videoCard = (generation) => ({
  type: 'video',
  title: generation.prompt.slice(0, 120),
  video_url: generation.video_url,
  generation_id: generation.id,
  style_tags: generation.style_tags || [],
});

/** Only ever render https media from shared cards. */
export const safeMediaUrl = (url) => (typeof url === 'string' && /^https:\/\//i.test(url) ? url : null);
