import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { roleLabels } from "../api/auth";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { BrandPicture } from "./BrandPicture";
import { Button } from "./Button";
import { buttonClassName } from "./buttonClassName";
import "./SiteHeader.css";

type SiteHeaderProps = {
  /** On the landing page the header sits on top of the hero. */
  overlay?: boolean;
};

export function SiteHeader({ overlay = false }: SiteHeaderProps) {
  return (
    <header className={overlay ? "site-header site-header--overlay" : "site-header"}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="site-header__inner">
        {/* Full logo in the website header (brand book §4), at the 240 px minimum width. */}
        <Link to="/" className="site-header__home">
          <BrandPicture asset="logo" width={240} alt="SkillMirror home" />
        </Link>
        <AccountArea />
      </div>
    </header>
  );
}

/** Sign in / Create account, or the signed-in account and Sign out. */
function AccountArea() {
  const { state, signOut } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // Nothing until the session check answers, so the links don't flicker.
  if (state.status === "loading") return null;

  if (state.status === "signed-in") {
    const { email, role } = state.user;

    async function handleSignOut() {
      setBusy(true);
      setError(undefined);
      try {
        await signOut();
        navigate("/", { state: { notice: "You've signed out." } });
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Couldn't sign out. Please try again.");
      } finally {
        setBusy(false);
      }
    }

    return (
      <div className="account">
        {/* Navigation only: the API decides what each role may see. */}
        {role === "student" ? (
          <Link to="/dashboard" className="account__link">
            Dashboard
          </Link>
        ) : (
          <Link to="/test-mode" className="account__link">
            Test mode
          </Link>
        )}
        <p className="account__who">
          <span className="visually-hidden">Signed in as </span>
          <span className="account__email" title={email}>
            {email}
          </span>
          <span className="account__role">{roleLabels[role]}</span>
        </p>
        <Button variant="secondary" size="small" busy={busy} busyLabel="Signing out…" onClick={handleSignOut}>
          Sign out
        </Button>
        {error && (
          <p className="account__error" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  // Signed out (or the session could not be checked). The sign-in and sign-up pages
  // have no site header (see SiteLayout); they link to each other themselves.
  return (
    <nav className="account" aria-label="Account">
      <Link to="/sign-in" className="account__link">
        Sign in
      </Link>
      <Link to="/sign-up" className={buttonClassName({ size: "small" })}>
        Create account
      </Link>
    </nav>
  );
}
