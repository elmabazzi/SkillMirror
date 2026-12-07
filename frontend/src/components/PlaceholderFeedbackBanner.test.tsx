import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { PlaceholderFeedbackBanner } from "./PlaceholderFeedbackBanner";

// The API's `placeholder` flag on feedback (development-only placeholder evaluator).

const LABEL = "PLACEHOLDER — development evaluation, not real AI feedback.";

describe("PlaceholderFeedbackBanner", () => {
  test("placeholder feedback: a clearly labelled note with the API's label", () => {
    render(<PlaceholderFeedbackBanner feedback={{ placeholder: true, placeholderLabel: LABEL }} />);
    const note = screen.getByRole("note", { name: "Placeholder feedback" });
    expect(note).toHaveTextContent(LABEL);
    expect(note).toHaveTextContent("says nothing about your work");
  });

  test("real AI-assisted feedback: nothing is shown", () => {
    const { container } = render(<PlaceholderFeedbackBanner feedback={{ placeholder: false, placeholderLabel: null }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
