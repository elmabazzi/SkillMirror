import type { AnchorHTMLAttributes } from "react";
import { type ButtonStyle, buttonClassName } from "./buttonClassName";
import "./ButtonLink.css";

type ButtonLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & Pick<ButtonStyle, "variant">;

// An in-page link styled as a button, such as "See how it works".
// For links to other screens use react-router's <Link> with buttonClassName().
export function ButtonLink({ className, variant, ...props }: ButtonLinkProps) {
  return (
    <a
      className={buttonClassName({ variant, className: ["button-link", className].filter(Boolean).join(" ") })}
      {...props}
    />
  );
}
