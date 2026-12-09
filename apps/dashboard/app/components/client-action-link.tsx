"use client";

import Link from "next/link";
import { PlusIcon } from "./icons";
import { useAuth } from "./auth-context";

export default function ClientActionLink() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Link className="button button-primary button-small" href={user ? "/clients" : "/login?next=%2Fclients"}>
    <PlusIcon size={14} /> {user ? "Add clients" : "Sign in to add clients"}
  </Link>;
}
