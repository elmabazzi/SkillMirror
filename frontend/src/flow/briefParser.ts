// Parses a task brief written in a small Markdown subset (backend/src/content/*) into
// blocks that components/BriefContent renders as React elements (never as HTML):
//   ## heading · > quote · - item · 1. item (with "   - " sub-items) · paragraphs

export type BriefBlock =
  | { type: "heading"; text: string; id: string }
  | { type: "paragraph"; text: string }
  | { type: "quote"; text: string }
  | { type: "list"; ordered: boolean; items: { text: string; children: string[] }[] };

export function slugify(text: string) {
  return (
    "brief-" +
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
  );
}

/** Splits the brief into blocks. Exported for the page's table of contents and for tests. */
export function parseBrief(source: string): BriefBlock[] {
  const blocks: BriefBlock[] = [];
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  let paragraph: string[] = [];

  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  const list = (ordered: boolean) => {
    const last = blocks.at(-1);
    if (last?.type === "list" && last.ordered === ordered) return last;
    const created: BriefBlock = { type: "list", ordered, items: [] };
    blocks.push(created);
    return created;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    let m: RegExpMatchArray | null;
    if (line.trim() === "") {
      flush();
    } else if ((m = line.match(/^##\s+(.*)$/))) {
      flush();
      blocks.push({ type: "heading", text: m[1]!, id: slugify(m[1]!) });
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      flush();
      blocks.push({ type: "quote", text: m[1]! });
    } else if ((m = line.match(/^\s{2,}-\s+(.*)$/))) {
      // A sub-item belongs to the last item of the list just above.
      flush();
      const last = blocks.at(-1);
      if (last?.type === "list" && last.items.length) last.items.at(-1)!.children.push(m[1]!);
      else list(false).items.push({ text: m[1]!, children: [] });
    } else if ((m = line.match(/^-\s+(.*)$/))) {
      flush();
      list(false).items.push({ text: m[1]!, children: [] });
    } else if ((m = line.match(/^\d+\.\s+(.*)$/))) {
      flush();
      list(true).items.push({ text: m[1]!, children: [] });
    } else {
      paragraph.push(line.trim());
    }
  }
  flush();
  return blocks;
}
