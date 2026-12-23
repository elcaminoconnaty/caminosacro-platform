"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { NAV, enSeccion } from "./nav";

export function Sidebar() {
  const path = usePathname();
  return (
    <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-border bg-bg-card md:sticky md:top-0 md:h-screen">
      <div className="px-6 py-6 border-b border-border">
        <Link href="/inicio" className="block">
          <span className="font-display text-2xl text-bosque leading-tight">Camino Sacro</span>
          <span className="block text-xs text-muted mt-0.5">Plataforma Comercial</span>
        </Link>
      </div>
      <nav aria-label="Navegación principal" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = enSeccion(path, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-md text-sm transition",
                active
                  ? "bg-bosque text-white"
                  : "text-fg hover:bg-taupe/40",
              )}
            >
              <Icon size={16} className={active ? "" : "text-muted"} />
              <span className="flex-1">{label}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
