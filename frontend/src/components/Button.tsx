import type { ButtonHTMLAttributes } from "react";
import { type ButtonStyle, buttonClassName } from "./buttonClassName";
import { Spinner } from "./Spinner";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  ButtonStyle & {
    /** A request is in flight: shows a spinner and the busy label, and ignores clicks. */
    busy?: boolean;
    busyLabel?: string;
  };

export function Button({
  variant,
  size,
  block,
  busy = false,
  busyLabel,
  className,
  type = "button",
  onClick,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={buttonClassName({ variant, size, block, className })}
      // aria-disabled instead of disabled: the button keeps keyboard focus while busy.
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) {
          event.preventDefault(); // also stops a second form submission
          return;
        }
        onClick?.(event);
      }}
    >
      {busy ? (
        <>
          <Spinner />
          {busyLabel ?? children}
        </>
      ) : (
        children
      )}
    </button>
  );
}
