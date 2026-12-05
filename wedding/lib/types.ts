import type { EventId } from "@/config/wedding.config";

/** Public shapes: guest_token is never sent to other guests. */
export interface Message {
  id: string;
  client_id: string | null;
  guest_name: string;
  content: string;
  is_pinned: boolean;
  /** Posted by the couple from /admin. */
  is_official: boolean;
  /** UTC ISO with microseconds (kept exact for cursors). */
  created_at: string;
}

export interface Photo {
  id: string;
  client_id: string | null;
  guest_name: string;
  event_id: EventId | null;
  thumb_url: string;
  original_url: string;
  caption: string | null;
  created_at: string;
}

export interface AdminMessage extends Message {
  is_hidden: boolean;
}
export interface AdminPhoto extends Photo {
  is_hidden: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface MessagePage extends Page<Message> {
  /** Present on the first page only. */
  pinned?: Message[];
}

export type UploadKind = "thumb" | "original";

export interface UploadUrlRequest {
  client_id: string;
  guest_token: string;
  files: { kind: UploadKind; type: string; size: number }[];
}

export interface UploadTarget {
  uploadUrl: string;
  publicUrl: string;
  /** Must be sent verbatim with the PUT (they are part of the signature). */
  headers: Record<string, string>;
}

export type UploadUrlResponse = Partial<Record<UploadKind, UploadTarget>>;

export interface ApiError {
  error: string;
  message: string;
}
