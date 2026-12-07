import type { ReactNode } from "react";
import { Link } from "react-router";
import { BrandPicture } from "./BrandPicture";
import "./AuthShell.css";

type AuthShellProps = {
  /** "sign-up" or "sign-in": each page gives the brand panel its own visual. */
  variant: "sign-up" | "sign-in";
  /** Short line above the tagline, in the eyebrow pill style of the landing page. */
  eyebrow: string;
  /** The large line in the brand panel. `taglineAccent` gets the gradient. */
  tagline: string;
  taglineAccent?: string;
  /** The page's visual (shown on wide screens). */
  visual?: ReactNode;
  /** Shown under the visual on wide screens (e.g. the terms summary). */
  stageFooter?: ReactNode;
  /** The form panel. */
  title: string;
  lead: ReactNode;
  children: ReactNode;
  /** "New to SkillMirror? Create an account" and similar. */
  footer: ReactNode;
};

/**
 * "The Mirror": the layout of the sign-in and sign-up pages.
 * Wide screens: a full-height Ink brand panel on the left and the Mist form panel on
 * the right, divided by the journey gradient (the logo's mirror line).
 * Phones: a compact Ink band with the logo and tagline, then the form.
 * The brand panel has no headings, so the page's only h1 is the form title.
 */
export function AuthShell({
  variant,
  eyebrow,
  tagline,
  taglineAccent,
  visual,
  stageFooter,
  title,
  lead,
  children,
  footer,
}: AuthShellProps) {
  return (
    <main id="main" tabIndex={-1} className={`auth-shell auth-shell--${variant}`}>
      <div className="auth-stage">
        <div className="auth-stage__backdrop" aria-hidden="true" />
        <Link to="/" className="auth-stage__home">
          {/* Full logo, dark-background version (brand book §4), at the 240 px minimum. */}
          <BrandPicture asset="logo" width={240} alt="SkillMirror home" background="dark" />
        </Link>

        <div className="auth-stage__body">
          <p className="auth-stage__eyebrow">
            <span className="auth-stage__eyebrow-dot" aria-hidden="true" />
            {eyebrow}
          </p>
          <p className="auth-stage__tagline">
            {tagline}
            {taglineAccent && (
              <>
                {" "}
                <span className="auth-stage__tagline-accent">{taglineAccent}</span>
              </>
            )}
          </p>
          {visual && <div className="auth-stage__visual">{visual}</div>}
          {stageFooter && <div className="auth-stage__footer">{stageFooter}</div>}
        </div>
      </div>

      <div className="auth-panel">
        <div className="auth-panel__inner">
          <header className="auth-panel__header">
            <span className="auth-panel__accent" aria-hidden="true" />
            <h1>{title}</h1>
            <p className="auth-panel__lead">{lead}</p>
          </header>
          {children}
          <p className="auth-panel__switch">{footer}</p>
        </div>
      </div>
    </main>
  );
}
