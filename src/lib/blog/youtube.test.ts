import { describe, expect, it } from "vitest";
import { splitBlogContent, youtubeIdFromUrl } from "./youtube";

describe("youtube embeds in blog", () => {
  it("reads youtu.be share links with tracking params", () => {
    expect(youtubeIdFromUrl("https://youtu.be/l-lXZFG6PIo?is=bCGEN2TjcGXCrfN7")).toBe("l-lXZFG6PIo");
  });
  it("rejects non-youtube hosts", () => {
    expect(youtubeIdFromUrl("https://evil.com/watch?v=l-lXZFG6PIo")).toBeNull();
  });
  it("only embeds links alone on their line", () => {
    const s = splitBlogContent("intro\nhttps://youtu.be/l-lXZFG6PIo\nvoir https://youtu.be/l-lXZFG6PIo");
    expect(s.map((x) => x.type)).toEqual(["text", "youtube", "text"]);
  });
});
