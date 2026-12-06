import { describe, expect, it } from "vitest";
import { shareMessage, shareTargets } from "@/lib/share";

const url = "https://mathwessonaday.vercel.app/";

describe("share links", () => {
  const t = shareTargets(url);

  it("WhatsApp: message and link in one text", () => {
    const u = new URL(t.whatsapp);
    expect(u.origin).toBe("https://wa.me");
    expect(u.searchParams.get("text")).toBe(`${shareMessage()} ${url}`);
  });

  it("X: text, link and the couple's hashtag without #", () => {
    const u = new URL(t.x);
    expect(u.origin + u.pathname).toBe("https://x.com/intent/tweet");
    expect(u.searchParams.get("text")).toBe(shareMessage());
    expect(u.searchParams.get("url")).toBe(url);
    expect(u.searchParams.get("hashtags")).toBe("MathewsWedsSona");
  });

  it("Facebook: sharer with the link (the preview comes from the page's Open Graph tags)", () => {
    const u = new URL(t.facebook);
    expect(u.origin + u.pathname).toBe("https://www.facebook.com/sharer/sharer.php");
    expect(u.searchParams.get("u")).toBe(url);
  });

  it("Messenger: app link with the encoded link", () => {
    expect(t.messengerApp).toBe(`fb-messenger://share/?link=${encodeURIComponent(url)}`);
  });

  it("the message names the couple and has no guest name", () => {
    expect(shareMessage()).toContain("Mathews & Sona");
    expect(JSON.stringify(t)).not.toContain("to%3D");
  });

  it("odd characters in a link stay inside their parameter", () => {
    const tricky = "https://example.com/?a=1&b=2#x";
    for (const link of [shareTargets(tricky).whatsapp, shareTargets(tricky).x, shareTargets(tricky).facebook]) {
      const u = new URL(link);
      expect(u.hash).toBe("");
      expect([...u.searchParams.values()].join(" ")).toContain(tricky);
    }
  });
});
