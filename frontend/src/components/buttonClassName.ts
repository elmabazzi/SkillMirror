import "./Button.css";

export type ButtonStyle = {
  variant?: "primary" | "secondary";
  size?: "medium" | "small";
  block?: boolean;
  className?: string;
};

/** Class names for <Button>, and for links that should look like buttons. */
export function buttonClassName({ variant = "primary", size = "medium", block = false, className }: ButtonStyle): string {
  return [
    "button",
    variant === "secondary" && "button--secondary",
    size === "small" && "button--small",
    block && "button--block",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}
