import { describe, expect, test } from "vitest";
import { parseBrief } from "./briefParser";

describe("parseBrief", () => {
  test("headings, quotes, paragraphs, lists and nested items", () => {
    const blocks = parseBrief("## Your role\n\nFirst line\nsecond line.\n\n> Quote\n\n1. One\n   - sub\n2. Two\n\n- a\n- b");
    expect(blocks).toEqual([
      { type: "heading", text: "Your role", id: "brief-your-role" },
      { type: "paragraph", text: "First line second line." },
      { type: "quote", text: "Quote" },
      { type: "list", ordered: true, items: [{ text: "One", children: ["sub"] }, { text: "Two", children: [] }] },
      { type: "list", ordered: false, items: [{ text: "a", children: [] }, { text: "b", children: [] }] },
    ]);
  });

  test("Windows line endings and unknown syntax stay plain text", () => {
    expect(parseBrief("### Not ours\r\n<b>x</b>")).toEqual([{ type: "paragraph", text: "### Not ours <b>x</b>" }]);
  });
});
