import { Link } from "react-router";
import { usePageTitle } from "../hooks/usePageTitle";
import "./NotFoundPage.css";

export function NotFoundPage() {
  usePageTitle("Page not found");
  return (
    <main id="main" tabIndex={-1} className="not-found">
      <div className="not-found__card">
        <h1>Page not found</h1>
        <p>This page doesn't exist. Check the address, or go back to the home page.</p>
        <p>
          <Link to="/">Go to the home page</Link>
        </p>
      </div>
    </main>
  );
}
