import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./Icon";
import { NOTICE_DURATIONS, NOTICE_FADE_MS, type NoticeTone } from "./noticeTiming";
import "./Notice.css";


const icons: Record<NoticeTone, IconName> = { success: "check", info: "info", error: "alert" };

type NoticeProps = { message: string; tone?: NoticeTone; onDismiss: () => void };

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * A short message at the bottom of the window ("You're signed in."), read out by screen
 * readers (errors as an alert). It fades out on its own after NOTICE_DURATIONS[tone];
 * the timer pauses while the pointer is over it or focus is inside it, so nobody loses a
 * message they are reading (WCAG 2.2.1). The X closes it at once. Every timer is cleared
 * when it closes, is replaced (the parent gives each message its own key) or unmounts.
 */
export function Notice({ message, tone = "success", onDismiss }: NoticeProps) {
  const [leaving, setLeaving] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  // The latest onDismiss, so a new callback from the parent doesn't restart the timer.
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);

  const close = useCallback(() => {
    if (prefersReducedMotion()) dismissRef.current();
    else setLeaving(true);
  }, []);

  // Auto-dismiss: (re)starts with the full time whenever the notice is no longer paused.
  useEffect(() => {
    if (leaving || paused) return;
    const timer = window.setTimeout(close, NOTICE_DURATIONS[tone]);
    return () => window.clearTimeout(timer);
  }, [tone, leaving, paused, close]);

  // After the fade, remove it.
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => dismissRef.current(), NOTICE_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  return (
    <div className={leaving ? "notice notice--leaving" : "notice"} role={tone === "error" ? "alert" : "status"}>
      <div
        className={`notice__inner notice__inner--${tone}`}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
        }}
      >
        <Icon name={icons[tone]} size={20} className="notice__icon" />
        <p className="notice__message">
          {tone === "error" && (
            <>
              <span className="visually-hidden">Error:</span>{" "}
            </>
          )}
          {message}
        </p>
        <button type="button" className="notice__dismiss" onClick={close} aria-label="Dismiss message">
          <Icon name="cross" size={18} />
        </button>
      </div>
    </div>
  );
}
