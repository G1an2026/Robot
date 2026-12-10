"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/cn";

export function PlatformNav({ items }: { items: Array<{ href: string; label: string }> }) {
  const path = usePathname();
  return (
    <nav className="scroll-thin mx-auto flex max-w-7xl gap-1 overflow-x-auto px-3" aria-label="Módulos">
      {items.map((i) => {
        const active = path === i.href || path.startsWith(`${i.href}/`);
        return (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm", active ? "border-mint text-text" : "border-transparent text-muted hover:text-text")}>
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
