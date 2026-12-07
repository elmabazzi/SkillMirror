import { describe, expect, test } from "vitest";
import { starterDownload } from "./starter";

describe("starterDownload", () => {
  test("a local starter ZIP: same-site link, saved under its own name", () => {
    expect(starterDownload("/starters/s2-fix-it-in-production-v2.zip")).toEqual({
      href: "/starters/s2-fix-it-in-production-v2.zip",
      filename: "s2-fix-it-in-production-v2.zip",
    });
  });

  test("outside links, other paths and non-ZIP files are never offered", () => {
    for (const url of [
      "https://example.com/skillmirror-placeholder-starter",
      "//evil.test/starters/x.zip",
      "/starters/../secret.zip",
      "/starters/x.exe",
      "/other/x.zip",
      "javascript:alert(1)",
      "",
    ]) {
      expect(starterDownload(url)).toBeNull();
    }
  });
});
