import React from "react";

export type ButtonVariant =
  "primary" | "secondary" | "danger" | "danger-solid" | "amber" | "dark-outline" | "link";

export type ButtonSize = "default" | "lg" | "table";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "default",
    fullWidth = false,
    className = "",
    type = "button",
    ...rest
  },
  ref,
) {
  const classes = [
    "tb-btn",
    `tb-btn--${variant}`,
    size === "lg" ? "tb-btn--lg" : "",
    size === "table" ? "tb-btn--table" : "",
    fullWidth ? "tb-btn--full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return <button ref={ref} type={type} className={classes} {...rest} />;
});
