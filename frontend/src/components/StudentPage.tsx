import type { ReactNode } from "react";
import "./StudentPage.css";

type StudentPageProps = {
  eyebrow: string;
  title: string;
  lead?: ReactNode;
  /** Optional content at the end of the band (e.g. a short note). */
  bandExtra?: ReactNode;
  children: ReactNode;
};

/**
 * The frame of the student screens: a dark Ink band with the page's eyebrow, title and
 * lead (the same visual language as the sign-in panel: dot grid, glows and the journey
 * line), then the content on Mist. The band stays dark in both colour schemes.
 */
export function StudentPage({ eyebrow, title, lead, bandExtra, children }: StudentPageProps) {
  return (
    <main id="main" tabIndex={-1} className="student-page">
      <header className="student-band">
        <div className="student-band__backdrop" aria-hidden="true" />
        <div className="student-band__inner">
          <p className="student-band__eyebrow">
            <span className="student-band__eyebrow-dot" aria-hidden="true" />
            {eyebrow}
          </p>
          <h1 className="student-band__title">{title}</h1>
          {lead && <p className="student-band__lead">{lead}</p>}
          {bandExtra}
        </div>
      </header>
      <div className="student-page__body">{children}</div>
    </main>
  );
}
