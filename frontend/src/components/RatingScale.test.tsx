import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test } from "vitest";
import { RatingScale } from "./RatingScale";

const labels = ["Just starting", "Some practice", "Comfortable", "Confident"] as const;

function Harness({ initial = null, error }: { initial?: number | null; error?: string }) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <RatingScale
      id="rating-7"
      subject="CSS layout"
      questionPrefix="How would you rate yourself in"
      labels={labels}
      value={value}
      onChange={setValue}
      error={error}
    />
  );
}

describe("RatingScale", () => {
  test("a labelled group of four radios, each named with its number and label", () => {
    render(<Harness />);
    const group = screen.getByRole("group", { name: "How would you rate yourself in CSS layout?" });
    const radios = screen.getAllByRole("radio");
    expect(group).toContainElement(radios[0]);
    expect(radios.map((r) => r.getAttribute("id"))).toEqual(["rating-7-1", "rating-7-2", "rating-7-3", "rating-7-4"]);
    expect(screen.getByRole("radio", { name: "1: Just starting" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "4: Confident" })).toBeInTheDocument();
    expect(screen.getByText("Not rated yet")).toBeInTheDocument();
  });

  test("clicking and arrow keys change the choice", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("radio", { name: "2: Some practice" }));
    expect(screen.getByRole("radio", { name: "2: Some practice" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "2: Some practice" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "3: Comfortable" })).toBeChecked();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("radio", { name: "1: Just starting" })).toBeChecked();
  });

  test("the choice is shown in text and with a check, not only by colour", () => {
    const { container } = render(<Harness initial={3} />);
    const status = container.querySelector(".rating__status");
    expect(status).toHaveTextContent("Comfortable");
    expect(status?.querySelector("svg")).not.toBeNull();
    // Only the chosen step carries the check and the selected class; lower steps are filled.
    expect(container.querySelectorAll(".rating__check")).toHaveLength(1);
    expect(container.querySelectorAll(".rating__option--filled")).toHaveLength(3);
    expect(container.querySelector(".rating__option--selected")).toHaveTextContent("Comfortable");
  });

  test("an error is linked to the group and marks the radios invalid", () => {
    render(<Harness error="Choose a rating for CSS layout." />);
    expect(screen.getByRole("group")).toHaveAccessibleDescription("Error: Choose a rating for CSS layout.");
    for (const radio of screen.getAllByRole("radio")) expect(radio).toHaveAttribute("aria-invalid", "true");
  });
});
