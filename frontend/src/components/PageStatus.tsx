import type { ReactNode } from "react";
import { Spinner } from "./Spinner";
import "./PageStatus.css";

/** A whole-page loading message, announced politely to screen readers. */
export function PageLoading({ children }: { children: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="page-status">
      <p className="page-status__text" role="status">
        <Spinner />
        {children}
      </p>
    </main>
  );
}
