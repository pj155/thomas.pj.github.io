/** Links for sharing the invitation (the guest's own ?to= name is never included). */
import { coupleTitle, weddingConfig } from "@/config/wedding.config";

export function shareMessage(): string {
  return `${coupleTitle()} are getting married! Schedule, directions, live chat and photos:`;
}

export interface ShareTargets {
  whatsapp: string;
  x: string;
  facebook: string;
  /** Opens the Messenger app's "send to" screen (phones only; there is no web equivalent without an app ID). */
  messengerApp: string;
}

export function shareTargets(url: string, message = shareMessage()): ShareTargets {
  const q = encodeURIComponent;
  const tag = weddingConfig.couple.hashtag.replace(/^#/, "").trim();
  return {
    whatsapp: `https://wa.me/?text=${q(`${message} ${url}`)}`,
    x: `https://x.com/intent/tweet?text=${q(message)}&url=${q(url)}${tag ? `&hashtags=${q(tag)}` : ""}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${q(url)}`,
    messengerApp: `fb-messenger://share/?link=${q(url)}`,
  };
}
