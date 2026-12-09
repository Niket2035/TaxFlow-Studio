"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  FolderOpenIcon,
  InfoIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  ShieldCheckIcon,
  TerminalIcon,
  UsersIcon,
} from "./icons";
import UserMenu from "./user-menu";
import { useAuth } from "./auth-context";
import ClientActionLink from "./client-action-link";

type ModuleKind = "26as" | "challan";
type Client = { id: string; name: string; pan: string };
type Status = "pending" | "running" | "done" | "failed" | "stopped";
type LogLevel = "info" | "success" | "warn" | "error";
type LogFilter = "all" | "success" | "warn" | "error";
type Log = {
  time: string;
  level: LogLevel;
  message: string;
};

const MAX_CLIENTS = 20;
const currentYear = new Date().getFullYear();
const assessmentYearStart =
  new Date().getMonth() >= 3 ? currentYear : currentYear - 1;
const YEARS = Array.from({ length: 8 }, (_, index) => {
  const year = assessmentYearStart - index;
  return `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
});

export default function DownloaderWorkspace({ kind }: { kind: ModuleKind }) {
  const { user, loading: authLoading } = useAuth();
  const isChallan = kind === "challan";
  const title = isChallan ? "Challan Downloader" : "26AS & AIS Downloader";
  const [tab, setTab] = useState<"26as" | "ais">("26as");
  const [clients, setClients] = useState<Client[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assessmentYear, setAssessmentYear] = useState(YEARS[0]);
  const [showBrowser, setShowBrowser] = useState(true);
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<Log[]>([]);
  const [logFilter, setLogFilter] = useState<LogFilter>("all");
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [stopping, setStopping] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null);
  const [removing, setRemoving] = useState(false);
  const runIdRef = useRef<string | null>(null);
  const logEnd = useRef<HTMLDivElement>(null);

  async function loadClients() {
    try {
      const response = await fetch("/api/clients");
      if (!response.ok) throw new Error("Unable to load clients.");
      setClients(await response.json());
      setLoadError("");
    } catch {
      setLoadError("Clients could not be loaded. Please refresh and try again.");
    }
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
        if (active) setLoadError("Clients could not be loaded. Please refresh and try again.");
      });
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  useEffect(() => {
    if (!authLoading && !user) {
      setClients([]);
      setSelected(new Set());
    }
  }, [authLoading, user]);

  useEffect(() => {
    logEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs, logFilter]);

  useEffect(() => {
    if (!deleteTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !removing) setDeleteTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteTarget, removing]);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    return clients.filter(
      (client) =>
        client.name.toLowerCase().includes(search) ||
        client.pan.toLowerCase().includes(search),
    );
  }, [clients, query]);

  const allSelected =
    filtered.length > 0 && filtered.every((client) => selected.has(client.id));

  const statusEntries = Object.values(statuses);
  const hasProgress = running || statusEntries.length > 0;
  const doneCount = statusEntries.filter((s) => s === "done").length;
  const failedCount = statusEntries.filter((s) => s === "failed").length;
  const stoppedCount = statusEntries.filter((s) => s === "stopped").length;
  const runningCount = statusEntries.filter((s) => s === "running").length;
  const totalForRun = Math.max(selected.size, statusEntries.length, 1);
  const progressPct = Math.min(
    100,
    Math.round(((doneCount + failedCount + stoppedCount) / totalForRun) * 100),
  );

  const visibleLogs = useMemo(() => {
    if (logFilter === "all") return logs;
    return logs.filter((log) => log.level === logFilter);
  }, [logs, logFilter]);

  function toggleClient(id: string) {
    if (!selected.has(id) && selected.size >= MAX_CLIENTS) {
      setLogs((current) => [
        ...current,
        {
          time: timeNow(),
          level: "warn",
          message: `A maximum of ${MAX_CLIENTS} clients can be selected per run.`,
        },
      ]);
      return;
    }
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((previous) => {
      const next = new Set(previous);
      if (allSelected) filtered.forEach((client) => next.delete(client.id));
      else {
        for (const client of filtered) {
          if (next.size === MAX_CLIENTS) break;
          next.add(client.id);
        }
      }
      return next;
    });
  }

  async function confirmRemoveClient() {
    if (!deleteTarget) return;
    setRemoving(true);
    try {
      const response = await fetch(`/api/clients/${deleteTarget.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Unable to remove client.");
      setSelected((previous) => {
        const next = new Set(previous);
        next.delete(deleteTarget.id);
        return next;
      });
      await loadClients();
      setDeleteTarget(null);
    } catch {
      setLogs((current) => [
        ...current,
        { time: timeNow(), level: "error", message: "Client could not be removed." },
      ]);
      setDeleteTarget(null);
    } finally {
      setRemoving(false);
    }
  }

  async function start() {
    if (!user) return;
    if (selected.size === 0) return;
    if (isChallan) {
      setLogs((current) => [
        ...current,
        {
          time: timeNow(),
          level: "warn",
          message:
            "Challan automation is not connected yet. Your client workspace is ready, but no portal task was started.",
        },
      ]);
      return;
    }
    const runId = crypto.randomUUID();
    runIdRef.current = runId;
    setStopping(false);
    setRunning(true);
    setLogs([]);
    setLogFilter("all");
    setStatuses({});
    try {
      const response = await fetch("/api/26as/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientIds: [...selected],
          assessmentYear,
          headless: !showBrowser,
          kind: tab === "ais" ? "ais-tis" : "26as",
          unlockPdfs: true,
          runId,
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error ?? "The download could not be started.");
      }
      if (!response.body) throw new Error("The server returned no execution stream.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const event of events) {
          if (!event.startsWith("data: ")) continue;
          const item = JSON.parse(event.slice(6));
          if (item.type === "log") setLogs((current) => [...current, item.log]);
          else if (item.type === "status") {
            setStatuses((current) => ({ ...current, [item.id]: item.status }));
          }
        }
      }
    } catch (error) {
      if ((error as Error).name !== "AbortError") {
        setLogs((current) => [
          ...current,
          {
            time: timeNow(),
            level: "error",
            message:
              error instanceof Error ? error.message : "The download was interrupted.",
          },
        ]);
      }
    } finally {
      runIdRef.current = null;
      setStopping(false);
      setRunning(false);
    }
  }

  async function stop() {
    const runId = runIdRef.current;
    if (!runId || stopping) return;
    setStopping(true);
    try {
      const response = await fetch("/api/26as/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error ?? "The run could not be stopped.");
      }
    } catch (error) {
      setLogs((current) => [
        ...current,
        {
          time: timeNow(),
          level: "error",
          message: error instanceof Error ? error.message : "The run could not be stopped.",
        },
      ]);
      setStopping(false);
    }
  }

  async function openFolder() {
    try {
      const response = await fetch("/api/open-folder", { method: "POST" });
      if (!response.ok) throw new Error("The output folder could not be opened.");
    } catch (error) {
      setLogs((current) => [
        ...current,
        {
          time: timeNow(),
          level: "error",
          message: error instanceof Error ? error.message : "Unable to open output folder.",
        },
      ]);
    }
  }

  async function copyLogs() {
    if (logs.length === 0) return;
    const text = logs
      .map((l) => `${l.time} [${l.level.toUpperCase()}] ${l.message}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="app-shell workspace-page">
      <header className="topbar">
        <div className="topbar-left">
          <Link className="back-button" href="/it-suite" aria-label="Back to IT Suite">
            <ArrowLeftIcon size={17} />
          </Link>
          <div className="brand compact-brand">
            <span>{title}</span>
            <span className="version-chip">v1.0</span>
          </div>
        </div>
        <div className="topbar-actions">
          <Link className="button button-quiet button-small" href={user ? "/clients" : "/login?next=%2Fclients"}>
            <UsersIcon size={14} /> Manage clients
          </Link>
          <UserMenu />
        </div>
      </header>

      <div className="breadcrumb-bar">
        <Link href="/it-suite">IT Suite</Link>
        <span className="crumb-slash">/</span>
        <strong>{title}</strong>
        <span className="breadcrumb-note">Secure, client-wise downloads</span>
      </div>

      <main className="workspace-main">
        <div className="workspace-title">
          <div>
            <span className="eyebrow">{isChallan ? "TAX PAYMENT RECEIPTS" : "STATEMENT DOWNLOADS"}</span>
            <h1>{title}</h1>
            <p>
              {isChallan
                ? "Organize challan receipts by client and assessment year."
                : "Select clients and an assessment year to prepare your downloads."}
            </p>
          </div>
          <ClientActionLink />
        </div>

        {!authLoading && !user && <div className="auth-required" role="status"><strong>Please sign in first.</strong><span>Sign in to add clients or run automation.</span><Link className="button button-primary button-small" href="/login?next=%2Ftools%2F26as">Sign in</Link></div>}

        <div className="workspace-panels">
          <section className="panel client-panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">CLIENTS</span>
                <h2>Choose who to include</h2>
              </div>
              <span className="count-pill">{selected.size} / {MAX_CLIENTS}</span>
            </div>
            <div className="client-toolbar">
              <button className="text-button" onClick={toggleAll} disabled={filtered.length === 0 || running}>
                {allSelected ? "Clear selection" : "Select all"}
              </button>
              <label className="search-field">
                <SearchIcon size={14} />
                <input
                  aria-label="Search clients"
                  placeholder="Search name or PAN"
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
            </div>
            {loadError && <p className="inline-error">{loadError}</p>}
            <div className="client-grid">
              {filtered.map((client) => (
                <label
                  className={`client-select-card ${selected.has(client.id) ? "selected" : ""}`}
                  key={client.id}
                >
                  <input
                    type="checkbox"
                    checked={selected.has(client.id)}
                    onChange={() => toggleClient(client.id)}
                    disabled={running}
                  />
                  <span className="client-initial">
                    {client.name.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="client-select-copy">
                    <strong>{client.name}</strong>
                    <small>{client.pan}</small>
                  </span>
                  {statuses[client.id] && (
                    <span className={`badge ${statuses[client.id]}`}>
                      {statuses[client.id]}
                    </span>
                  )}
                  <button
                    type="button"
                    className="remove-client"
                    title={`Remove ${client.name}`}
                    onClick={(event) => {
                      event.preventDefault();
                      setDeleteTarget(client);
                    }}
                    disabled={running}
                  >
                    <CloseIcon size={13} />
                  </button>
                </label>
              ))}
              {filtered.length === 0 && (
                <div className="empty-clients">
                  <span className="empty-clients-icon">
                    <UsersIcon size={20} />
                  </span>
                  <strong>{clients.length ? "No matching clients" : "Your client list is empty"}</strong>
                  <p>{clients.length ? "Try a different name or PAN." : "Add a client to begin a download."}</p>
                  {!clients.length && (
                    <Link href="/clients" className="text-button">
                      Add your first client <ArrowRightIcon size={13} />
                    </Link>
                  )}
                </div>
              )}
            </div>
            <div className="panel-footnote">
              <span><ShieldCheckIcon size={13} /></span>
              Client credentials are encrypted and never shown here.
            </div>
          </section>

          <section className="panel settings-panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">DOWNLOAD SETTINGS</span>
                <h2>Set up your run</h2>
              </div>
              <span className="settings-symbol">
                <SettingsIcon size={17} />
              </span>
            </div>
            {!isChallan && (
              <div className="segmented-control" aria-label="Statement type">
                <button
                  type="button"
                  className={tab === "26as" ? "active" : ""}
                  onClick={() => setTab("26as")}
                  disabled={running}
                >
                  26AS
                </button>
                <button
                  type="button"
                  className={tab === "ais" ? "active" : ""}
                  onClick={() => setTab("ais")}
                  disabled={running}
                >
                  AIS &amp; TIS
                </button>
              </div>
            )}
            <label className="field-label" htmlFor="assessment-year">
              ASSESSMENT YEAR
            </label>
            <select
              id="assessment-year"
              className="select-field"
              value={assessmentYear}
              onChange={(event) => setAssessmentYear(event.target.value)}
              disabled={running}
            >
              {YEARS.map((year) => <option key={year}>{year}</option>)}
            </select>

            {!isChallan && (
              <label className="toggle-row">
                <span className="toggle-copy">
                  <strong>Show portal browser</strong>
                  <small>Recommended when the portal requests a CAPTCHA.</small>
                </span>
                <span className="switch-control">
                  <input
                    type="checkbox"
                    checked={showBrowser}
                    onChange={(event) => setShowBrowser(event.target.checked)}
                    disabled={running}
                  />
                  <span className="switch-track" />
                </span>
              </label>
            )}
            {isChallan && (
              <div className="notice-box">
                <span><InfoIcon size={15} /></span>
                <p>Challan portal automation is not connected yet. You can manage clients and configure the workspace here.</p>
              </div>
            )}
            {!isChallan && tab === "ais" && (
              <div className="notice-box">
                <span><InfoIcon size={15} /></span>
                <p>Downloads both AIS and TIS PDFs for the selected assessment year. When a client has a date of birth saved, the PDFs are unlocked automatically.</p>
              </div>
            )}
            <div className="settings-actions">
              <button
                className="button button-primary full-button"
                disabled={!user || running || selected.size === 0}
                onClick={() => void start()}
              >
                {running
                  ? "Downloading…"
                  : `Start ${isChallan ? "challan" : tab === "ais" ? "AIS & TIS" : "download"}${selected.size ? ` · ${selected.size}` : ""}`}
                {!running && <ArrowRightIcon size={15} />}
              </button>
              {running && (
                <button className="button button-danger full-button" onClick={() => void stop()} disabled={stopping}>
                  {stopping ? "Stopping…" : "Stop run"}
                </button>
              )}
              <button className="button button-secondary full-button" onClick={() => void openFolder()}>
                <FolderOpenIcon size={15} /> Open output folder
              </button>
            </div>
          </section>
        </div>

        {hasProgress && (
          <div className="run-progress-wrap" aria-live="polite">
            <div className="run-progress-header">
              <strong>{running ? "Batch run in progress…" : "Batch run finished"}</strong>
              <div className="run-progress-stats">
                {runningCount > 0 && <span className="stat-dot running">{runningCount} running</span>}
                <span className="stat-dot done">{doneCount} done</span>
                {failedCount > 0 && <span className="stat-dot failed">{failedCount} failed</span>}
                {stoppedCount > 0 && <span className="stat-dot stopped">{stoppedCount} stopped</span>}
                <span>{progressPct}%</span>
              </div>
            </div>
            <div className="run-progress-bar">
              <div className="run-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        <section className="panel logs-panel">
          <div className="logs-heading">
            <div className="logs-heading-left">
              <span className={`run-indicator ${running ? "is-running" : ""}`} />
              <strong>{running ? "RUNNING" : "READY"}</strong>
              <span className="logs-divider" />
              <span>Execution logs</span>
            </div>
            <div className="logs-heading-right">
              {logs.length > 0 && (
                <>
                  <div className="logs-filter-pills" role="group" aria-label="Filter logs">
                    <button
                      type="button"
                      className={logFilter === "all" ? "active" : ""}
                      onClick={() => setLogFilter("all")}
                    >
                      All ({logs.length})
                    </button>
                    <button
                      type="button"
                      className={logFilter === "success" ? "active" : ""}
                      onClick={() => setLogFilter("success")}
                    >
                      Success
                    </button>
                    <button
                      type="button"
                      className={logFilter === "warn" ? "active" : ""}
                      onClick={() => setLogFilter("warn")}
                    >
                      Warnings
                    </button>
                    <button
                      type="button"
                      className={logFilter === "error" ? "active" : ""}
                      onClick={() => setLogFilter("error")}
                    >
                      Errors
                    </button>
                  </div>
                  <button type="button" className="logs-action-btn" onClick={() => void copyLogs()}>
                    {copiedLogs ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                    {copiedLogs ? "Copied" : "Copy"}
                  </button>
                </>
              )}
              <button type="button" className="logs-action-btn" onClick={() => setLogs([])}>
                Clear
              </button>
            </div>
          </div>
          <div className="logs-content" aria-live="polite">
            {visibleLogs.length === 0 ? (
              <div className="logs-empty">
                <span className="terminal-mark">
                  <TerminalIcon size={20} />
                </span>
                <strong>{logs.length === 0 ? "Ready when you are" : "No matching logs"}</strong>
                <p>
                  {logs.length === 0
                    ? "Execution updates will appear here after you start a run."
                    : "Switch the log filter above to view other entries."}
                </p>
              </div>
            ) : (
              visibleLogs.map((log, index) => (
                <div className={`log-entry ${log.level}`} key={`${log.time}-${index}`}>
                  <time>{log.time}</time>
                  <span>{isChallan ? "[CHALLAN]" : tab === "ais" ? "[AIS/TIS]" : "[26AS]"}</span>
                  <p>{log.message.replace(/^\[(26AS|AIS\/TIS|CHALLAN)\]\s*/i, "")}</p>
                </div>
              ))
            )}
            <div ref={logEnd} />
          </div>
        </section>
      </main>
      <footer className="page-footer">TaxFlow Studio · Secure client operations</footer>

      {deleteTarget && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !removing) setDeleteTarget(null);
          }}
        >
          <div className="client-modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="workspace-delete-title">
            <div className="modal-header">
              <div>
                <span className="eyebrow">CONFIRM REMOVAL</span>
                <h2 id="workspace-delete-title">Remove client?</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setDeleteTarget(null)}
                aria-label="Close"
                disabled={removing}
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <p className="modal-description">
              Remove <strong>{deleteTarget.name}</strong> ({deleteTarget.pan}) from TaxFlow Studio?
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setDeleteTarget(null)}
                disabled={removing}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button-danger"
                onClick={() => void confirmRemoveClient()}
                disabled={removing}
              >
                {removing ? "Removing…" : "Remove client"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function timeNow() {
  return `[${new Date().toLocaleTimeString("en-GB", { hour12: false })}]`;
}
