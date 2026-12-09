"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UserIcon } from "./icons";
import { useAuth } from "./auth-context";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0] ?? "").slice(0, 2).toUpperCase();
}

export default function UserMenu() {
  const { user, loading, signedOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    signedOut();
    setOpen(false);
    router.push("/");
    router.refresh();
  }

  if (loading) return <span className="avatar user-avatar" aria-label="Loading account"><UserIcon size={17} /></span>;
  if (!user) return <Link href="/login" className="avatar user-avatar" aria-label="Sign in"><UserIcon size={17} /></Link>;
  return (
    <div className="user-menu" ref={ref}>
      <button className="avatar user-avatar" aria-label={`Account menu for ${user.name}`} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {initials(user.name)}
      </button>
      {open && <div className="user-dropdown" role="menu">
        <div className="user-dropdown-info"><strong>{user.name}</strong><span>{user.email}</span></div>
        <button role="menuitem" onClick={() => void signOut()}>Sign out</button>
      </div>}
    </div>
  );
}
