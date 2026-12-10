import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

type Variant = "primary" | "outline" | "ghost" | "danger" | "paper";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-mint text-ink-950 hover:brightness-110 border border-mint",
  outline: "border border-line text-text hover:border-mint/70 hover:text-mint bg-transparent",
  ghost: "text-muted hover:text-text bg-transparent border border-transparent",
  danger: "border border-red/60 text-red hover:bg-red/10",
  paper: "border border-paper-ink/25 text-paper-ink hover:bg-paper-ink/5",
};

const BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45";

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button {...props} className={cn(BASE, VARIANTS[variant], className)} />;
}

export function ButtonLink({
  href,
  variant = "primary",
  className,
  children,
  ...rest
}: { href: string; variant?: Variant; className?: string; children: ReactNode; "aria-label"?: string; prefetch?: boolean }) {
  return (
    <Link href={href} className={cn(BASE, VARIANTS[variant], className)} {...rest}>
      {children}
    </Link>
  );
}
