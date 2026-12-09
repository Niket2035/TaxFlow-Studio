"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpDownIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  PlusIcon,
  SearchIcon,
  ShieldCheckIcon,
  TrashIcon,
} from "./icons";
import UserMenu from "./user-menu";
import { useAuth } from "./auth-context";

type Client = {
  id: string;
  name: string;
  pan: string;
  dob: string;
  email: string;
  mobile: string;
};

type ClientForm = Omit<Client, "id"> & { password: string };
type SortField = "name" | "pan";
type SortDir = "asc" | "desc";

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const emptyForm: ClientForm = {
  name: "",
  pan: "",
  dob: "",
  email: "",
  mobile: "",
  password: "",
};

export default function ClientManager() {
  const { user, loading: authLoading } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);
  const [query, setQuery] = useState("");
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [form, setForm] = useState<ClientForm>(emptyForm);
  const [editing, setEditing] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadClients() {
    const response = await fetch("/api/clients");
    if (!response.ok) throw new Error("Unable to load your clients.");
    setClients(await response.json());
  }

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    fetch("/api/clients")
      .then((response) => {
        if (!response.ok) throw new Error("Unable to load clients.");
        return response.json();
      })
      .then((data: Client[]) => {
        if (active) setClients(data);
      })
      .catch(() => {
        if (active) setError("Clients could not be loaded. Please refresh.");
      });
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  useEffect(() => {
    if (!authLoading && !user) setClients([]);
  }, [authLoading, user]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!showForm && !deleteTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        setShowForm(false);
        setDeleteTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showForm, deleteTarget, busy]);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    const list = clients.filter(
      (client) =>
        client.name.toLowerCase().includes(search) ||
        client.pan.toLowerCase().includes(search) ||
        client.email.toLowerCase().includes(search),
    );
    return [...list].sort((a, b) => {
      const cmp = a[sortField].localeCompare(b[sortField]);
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [clients, query, sortField, sortDir]);

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  function openAddForm() {
    setEditing(null);
    setForm(emptyForm);
    setShowPassword(false);
    setError("");
    setShowForm(true);
  }

  function openEditForm(client: Client) {
    setEditing(client.id);
    setForm({
      name: client.name,
      pan: client.pan,
      dob: client.dob,
      email: client.email,
      mobile: client.mobile,
      password: "",
    });
    setShowPassword(false);
    setError("");
    setShowForm(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        editing ? `/api/clients/${editing}` : "/api/clients",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Client could not be saved.");
      await loadClients();
      setShowForm(false);
      setNotice(editing ? "Client details updated." : "Client added to your workspace.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Client could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemoveClient() {
    if (!deleteTarget) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/clients/${deleteTarget.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Client could not be removed.");
      await loadClients();
      setNotice(`${deleteTarget.name} was removed from your client list.`);
      setDeleteTarget(null);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Client could not be removed.");
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  }

  async function copyPan(client: Client) {
    try {
      await navigator.clipboard.writeText(client.pan);
      setCopiedId(client.id);
      setTimeout(() => {
        setCopiedId((current) => (current === client.id ? null : current));
      }, 1500);
    } catch {
      // Clipboard unavailable
    }
  }

  function downloadSample() {
    const csv = "Name,PAN,DOB / DOI,Email,Mobile,Portal password\r\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "taxflow-client-template.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const panTrimmed = form.pan.trim().toUpperCase();
  const panIsValid = PAN_REGEX.test(panTrimmed);

  return (
    <div className="app-shell credential-page">
      <header className="topbar">
        <div className="topbar-left">
          <Link className="back-button" href="/it-suite" aria-label="Back to IT Suite">
            <ArrowLeftIcon size={17} />
          </Link>
          <Link className="brand compact-brand" href="/">
            <span className="brand-mark">T</span>
            <span>Client manager</span>
            <span className="version-chip">TaxFlow Studio</span>
          </Link>
        </div>
        <div className="topbar-actions">
          <UserMenu />
        </div>
      </header>

      <div className="breadcrumb-bar">
        <Link href="/">Home</Link>
        <span className="crumb-slash">/</span>
        <strong>Clients &amp; credentials</strong>
        <span className="breadcrumb-note">A secure home for your client details</span>
      </div>

      <main className="credential-main">
        <div className="workspace-title">
          <div>
            <span className="eyebrow">CLIENT DIRECTORY</span>
            <h1>Clients &amp; credentials</h1>
            <p>Manage the client details used across your IT Suite workspaces.</p>
          </div>
          <button className="button button-primary" onClick={openAddForm} disabled={!user || authLoading}>
            <PlusIcon size={15} /> Add client
          </button>
        </div>

        {!authLoading && !user && <div className="auth-required" role="status"><strong>Please sign in first.</strong><span>Sign in to add clients, view your client list, and run automation.</span><Link className="button button-primary button-small" href="/login?next=%2Fclients">Sign in</Link></div>}

        <div className="credential-summary">
          <div className="summary-icon">
            <ShieldCheckIcon size={20} />
          </div>
          <div>
            <strong>{clients.length} {clients.length === 1 ? "client" : "clients"} in your workspace</strong>
            <p>Portal passwords are encrypted before they are saved to your local database.</p>
          </div>
          <Link className="summary-link" href="/it-suite">
            Back to IT Suite <ArrowRightIcon size={14} />
          </Link>
        </div>

        {(error || notice) && (
          <div className={error ? "notice-banner error-banner" : "notice-banner"} role="status">
            <span>{error || notice}</span>
            <button onClick={() => { setError(""); setNotice(""); }} aria-label="Dismiss">
              <CloseIcon size={15} />
            </button>
          </div>
        )}

        <section className="panel directory-panel">
          <div className="directory-toolbar">
            <label className="search-field directory-search">
              <SearchIcon size={15} />
              <input
                aria-label="Search clients"
                placeholder="Search by name, PAN, or email"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                >
                  <CloseIcon size={11} />
                </button>
              )}
            </label>
            <span className="record-count">
              {filtered.length} {filtered.length === 1 ? "record" : "records"}
            </span>
            <button className="button button-secondary button-small" onClick={downloadSample}>
              <DownloadIcon size={14} /> Download sample
            </button>
          </div>

          <div className="table-scroll">
            <table className="client-table">
              <thead>
                <tr>
                  <th>
                    <button
                      type="button"
                      className="th-sort-btn"
                      onClick={() => toggleSort("name")}
                    >
                      CLIENT <ArrowUpDownIcon size={12} />
                    </button>
                  </th>
                  <th>
                    <button
                      type="button"
                      className="th-sort-btn"
                      onClick={() => toggleSort("pan")}
                    >
                      PAN <ArrowUpDownIcon size={12} />
                    </button>
                  </th>
                  <th>DOB / DOI</th>
                  <th>EMAIL</th>
                  <th>MOBILE</th>
                  <th>PORTAL PASSWORD</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((client) => (
                  <tr key={client.id}>
                    <td>
                      <div className="table-client">
                        <span className="table-avatar">{client.name.charAt(0).toUpperCase()}</span>
                        <strong>{client.name}</strong>
                      </div>
                    </td>
                    <td>
                      <div className="pan-cell">
                        <span className="pan-value">{client.pan}</span>
                        <button
                          type="button"
                          className={`copy-pan-btn ${copiedId === client.id ? "copied" : ""}`}
                          onClick={() => void copyPan(client)}
                          title={copiedId === client.id ? "Copied PAN" : "Copy PAN"}
                          aria-label={`Copy PAN for ${client.name}`}
                        >
                          {copiedId === client.id ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                        </button>
                      </div>
                    </td>
                    <td>{client.dob || <span className="table-muted">—</span>}</td>
                    <td>{client.email || <span className="table-muted">—</span>}</td>
                    <td>{client.mobile || <span className="table-muted">—</span>}</td>
                    <td><span className="masked-password" aria-label="Password stored securely">••••••••</span></td>
                    <td>
                      <div className="table-actions">
                        <button onClick={() => openEditForm(client)} aria-label={`Edit ${client.name}`} title="Edit client">
                          <EditIcon size={15} />
                        </button>
                        <button
                          className="delete-btn"
                          onClick={() => setDeleteTarget(client)}
                          aria-label={`Delete ${client.name}`}
                          title="Delete client"
                        >
                          <TrashIcon size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7}>
                      <div className="table-empty">
                        <strong>{clients.length ? "No clients found" : "Your directory is ready"}</strong>
                        <p>{clients.length ? "Try another search term or clear the filter." : "Add a client to use the IT Suite tools."}</p>
                        {!clients.length && (
                          <button className="text-button" onClick={openAddForm}>
                            Add your first client <ArrowRightIcon size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="directory-footnote">
            <span><ShieldCheckIcon size={13} /></span>
            Credentials are encrypted at rest in your local SQLite database.
          </div>
        </section>
      </main>
      <footer className="page-footer">© 2026 TaxFlow Studio · Your client data stays on this device.</footer>

      {showForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setShowForm(false);
          }}
        >
          <form className="client-modal" onSubmit={(event) => void submit(event)} role="dialog" aria-modal="true">
            <div className="modal-header">
              <div>
                <span className="eyebrow">{editing ? "CLIENT DETAILS" : "NEW CLIENT"}</span>
                <h2>{editing ? "Update client" : "Add a client"}</h2>
              </div>
              <button type="button" className="modal-close" onClick={() => setShowForm(false)} aria-label="Close">
                <CloseIcon size={16} />
              </button>
            </div>
            <p className="modal-description">Client details are shared across your income tax workspaces.</p>
            <div className="form-grid">
              <label className="form-field form-span">
                <span><span>CLIENT NAME <i>*</i></span></span>
                <input
                  required
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  placeholder="e.g. Niket Nannavare"
                />
              </label>
              <label className="form-field">
                <span>
                  <span>PAN <i>*</i></span>
                  {panTrimmed.length > 0 && (
                    <span className={`pan-hint ${panIsValid ? "valid" : "invalid"}`}>
                      {panIsValid ? "Valid PAN" : "Format: ABCDE1234F"}
                    </span>
                  )}
                </span>
                <input
                  required
                  maxLength={10}
                  value={form.pan}
                  onChange={(event) => setForm({ ...form, pan: event.target.value.toUpperCase() })}
                  placeholder="ABCDE1234F"
                />
              </label>
              <label className="form-field">
                <span><span>DOB / DOI</span></span>
                <input
                  type="date"
                  value={form.dob}
                  onChange={(event) => setForm({ ...form, dob: event.target.value })}
                />
              </label>
              <label className="form-field">
                <span><span>EMAIL</span></span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(event) => setForm({ ...form, email: event.target.value })}
                  placeholder="name@example.com"
                />
              </label>
              <label className="form-field">
                <span><span>MOBILE</span></span>
                <input
                  type="tel"
                  value={form.mobile}
                  onChange={(event) => setForm({ ...form, mobile: event.target.value })}
                  placeholder="+91 98765 43210"
                />
              </label>
              <label className="form-field form-span">
                <span><span>INCOME TAX PORTAL PASSWORD {!editing && <i>*</i>}</span></span>
                <div className="input-with-action">
                  <input
                    type={showPassword ? "text" : "password"}
                    required={!editing}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(event) => setForm({ ...form, password: event.target.value })}
                    placeholder={editing ? "Leave blank to keep the current password" : "Enter portal password"}
                  />
                  <button
                    type="button"
                    className="input-action-btn"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    title={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOffIcon size={15} /> : <EyeIcon size={15} />}
                  </button>
                </div>
              </label>
            </div>
            {error && <p className="form-error">{error}</p>}
            <div className="form-security-note">
              <span><ShieldCheckIcon size={13} /></span>
              Password encrypted before it is stored.
            </div>
            <div className="modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setShowForm(false)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={busy}>
                {busy ? "Saving…" : editing ? "Save changes" : "Add client"}
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setDeleteTarget(null);
          }}
        >
          <div className="client-modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-client-title">
            <div className="modal-header">
              <div>
                <span className="eyebrow">CONFIRM REMOVAL</span>
                <h2 id="delete-client-title">Remove client?</h2>
              </div>
              <button type="button" className="modal-close" onClick={() => setDeleteTarget(null)} aria-label="Close" disabled={busy}>
                <CloseIcon size={16} />
              </button>
            </div>
            <p className="modal-description">
              Are you sure you want to remove <strong>{deleteTarget.name}</strong> ({deleteTarget.pan}) from TaxFlow Studio? This cannot be undone.
            </p>
            <div className="modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setDeleteTarget(null)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="button button-danger" onClick={() => void confirmRemoveClient()} disabled={busy}>
                {busy ? "Removing…" : "Remove client"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
