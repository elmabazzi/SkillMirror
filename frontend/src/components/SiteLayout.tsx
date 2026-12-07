import { useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { Notice } from "./Notice";
import type { NoticeTone } from "./noticeTiming";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

const AUTH_PAGES = new Set(["/sign-in", "/sign-up"]);

/** Header, page and footer for every screen. */
export function SiteLayout() {
  const location = useLocation();

  const navigate = useNavigate();

  // A page can pass a one-off message with the navigation:
  // navigate("/", { state: { notice: "You've signed out." } }), optionally with
  // noticeTone: "info" | "error" (default "success"). It belongs to that history entry:
  // other pages don't show it, and once it closes (on its own or with the X) it is
  // removed from the entry, so a reload or Back doesn't bring it back.
  const state = location.state as { notice?: unknown; noticeTone?: unknown } | null;
  const message = state?.notice;
  const tone: NoticeTone = state?.noticeTone === "info" || state?.noticeTone === "error" ? state.noticeTone : "success";
  const [dismissedKey, setDismissedKey] = useState<string>();
  const notice = typeof message === "string" && dismissedKey !== location.key ? message : null;

  function dismissNotice() {
    setDismissedKey(location.key);
    const { notice: _notice, noticeTone: _tone, ...rest } = state ?? {};
    navigate(`${location.pathname}${location.search}${location.hash}`, {
      replace: true,
      state: Object.keys(rest).length > 0 ? rest : null,
      preventScrollReset: true,
    });
  }

  // After moving to another screen, put keyboard and screen-reader focus at the start
  // of the new page's content, as a full page load would. Not on the first load.
  const firstPath = useRef<string | null>(location.pathname);
  useEffect(() => {
    if (location.pathname === firstPath.current) return;
    firstPath.current = null;
    if (location.hash) return; // an in-page link scrolls to its target instead
    window.scrollTo(0, 0);
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [location.pathname, location.hash]);

  return (
    <>
      {/* The sign-in and sign-up pages carry the logo in their own brand panel. */}
      {!AUTH_PAGES.has(location.pathname) && <SiteHeader overlay={location.pathname === "/"} />}
      <Outlet />
      <SiteFooter />
      {notice && <Notice key={location.key} message={notice} tone={tone} onDismiss={dismissNotice} />}
    </>
  );
}
