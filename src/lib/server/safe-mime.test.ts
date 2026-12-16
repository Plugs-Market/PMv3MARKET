import { describe, expect, it } from "vitest";
import { baseMime, safeStoredMime } from "./safe-mime";

describe("safeStoredMime", () => {
  it("garde les types sûrs", () => {
    expect(safeStoredMime("photo", "image/png")).toBe("image/png");
    expect(safeStoredMime("video", "video/quicktime")).toBe("video/quicktime");
    expect(safeStoredMime("voice", "audio/webm;codecs=opus")).toBe("audio/webm");
    expect(safeStoredMime("document", "application/pdf")).toBe("application/pdf");
  });
  it("neutralise les types actifs", () => {
    expect(safeStoredMime("photo", "image/svg+xml")).toBe("image/jpeg");
    expect(safeStoredMime("document", "image/svg+xml")).toBe("application/octet-stream");
    expect(safeStoredMime("document", "text/html")).toBe("application/octet-stream");
    expect(safeStoredMime("document", "application/xhtml+xml")).toBe("application/octet-stream");
    expect(safeStoredMime("video", "text/html")).toBe("video/mp4");
    expect(safeStoredMime("document", undefined)).toBe("application/octet-stream");
  });
  it("baseMime retire les paramètres", () => {
    expect(baseMime(" Audio/OGG ; codecs=opus")).toBe("audio/ogg");
  });
});
