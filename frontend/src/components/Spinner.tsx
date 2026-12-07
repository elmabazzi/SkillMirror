import "./Spinner.css";

// A small decorative spinner. The text next to it says what is happening, so it is
// hidden from screen readers; with reduced motion it stays still.
export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}
