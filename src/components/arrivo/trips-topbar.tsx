"use client";

import { Search, Bell, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/components/arrivo/theme-toggle";

interface TopbarProps {
  onNewTrip: () => void;
}

export function Topbar({ onNewTrip }: TopbarProps) {
  return (
    <div className="flex items-center gap-3 px-6 py-4" style={{ borderBottom: "1px solid var(--line)" }}>
      <div
        style={{
          fontFamily: "var(--font-heading-family, ui-sans-serif)",
          fontSize: "var(--fs-16)",
          fontWeight: "var(--fw-semibold)",
          letterSpacing: "-0.01em",
          color: "var(--fg)",
        }}
      >
        Trips
      </div>

      <span className="flex-1" />

      <div className="relative w-[280px] hidden md:block">
        <Search
          size={14}
          strokeWidth={1.5}
          className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
          style={{ color: "var(--fg-3)" }}
        />
        <Input
          placeholder="Search trips, places, docs…"
          className="pl-8"
          style={{ height: 34, fontSize: "var(--fs-13)" }}
        />
      </div>

      <ThemeToggle />

      <Button variant="outline" size="icon-sm" title="Notifications">
        <Bell size={14} strokeWidth={1.5} />
      </Button>
      <Button size="sm" onClick={onNewTrip}>
        <Plus size={14} strokeWidth={1.5} />
        New trip
      </Button>
    </div>
  );
}
