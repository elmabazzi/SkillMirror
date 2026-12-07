import type { ReactNode } from "react";
import { parseBrief } from "../flow/briefParser";
import "./BriefContent.css";

// Renders a task brief written in a small Markdown subset (backend/src/content/*):
//   ## heading · > quote · - item · 1. item (with "   - " sub-items) · paragraphs
//   inline: **bold** and `code`
// Everything becomes React elements: no innerHTML, no raw HTML and no links, so the
// text can never inject markup. Anything else is shown as plain text.

/** **bold** and `code`, as React elements. */
function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*([^*]+)\*\*|`([^`]+)`)/g;
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    if (match[2] !== undefined) parts.push(<strong key={key++}>{match[2]}</strong>);
    else parts.push(<code key={key++}>{match[3]}</code>);
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function BriefContent({ source }: { source: string }) {
  const blocks = parseBrief(source);
  return (
    <div className="brief">
      {blocks.map((block, i) => {
        switch (block.type) {
          case "heading":
            return (
              <h2 key={i} id={block.id} className="brief__heading" tabIndex={-1}>
                {block.text}
              </h2>
            );
          case "quote":
            return (
              <blockquote key={i} className="brief__quote">
                <p>{renderInline(block.text)}</p>
              </blockquote>
            );
          case "list": {
            const List = block.ordered ? "ol" : "ul";
            return (
              <List key={i} className="brief__list">
                {block.items.map((item, j) => (
                  <li key={j}>
                    {renderInline(item.text)}
                    {item.children.length > 0 && (
                      <ul className="brief__list">
                        {item.children.map((child, k) => (
                          <li key={k}>{renderInline(child)}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </List>
            );
          }
          default:
            return <p key={i}>{renderInline(block.text)}</p>;
        }
      })}
    </div>
  );
}
