"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

type Client = { id: string; name: string; pan: string };
type Status = "pending" | "running" | "done" | "failed" | "stopped";
type Log = {
  time: string;
  level: "info" | "success" | "warn" | "error";
  message: string;
};

const MAX = 20;
const today = new Date();
const LATEST_AY_START =
  today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
const YEARS = Array.from({ length: 8 }, (_, i) => {
  const y = LATEST_AY_START - i;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
});

export default function Page() {
  const [tab, setTab] = useState<"26as" | "ais">("26as");
  const [clients, setClients] = useState<Client[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [ay, setAy] = useState(YEARS[0]);
  const [showBrowser, setShowBrowser] = useState(true);
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<Log[]>([]);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [showAdd, setShowAdd] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const logEnd = useRef<HTMLDivElement>(null);

  const loadClients = () =>
    fetch("/api/clients")
      .then((r) => r.json())
      .then(setClients);
  useEffect(() => {
    loadClients();
  }, []);
  useEffect(() => {
    logEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) || c.pan.toLowerCase().includes(q),
    );
  }, [clients, query]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX) next.add(id);
      return next;
    });

  const allSelected =
    filtered.length > 0 && filtered.every((c) => selected.has(c.id));
  const selectAll = () =>
    setSelected(
      allSelected
        ? new Set()
        : new Set(filtered.slice(0, MAX).map((c) => c.id)),
    );

  const removeClient = async (id: string) => {
    if (!confirm("Remove this client?")) return;
    await fetch(`/api/clients/${id}`, { method: "DELETE" });
    setSelected((s) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    });
    loadClients();
  };

  async function start() {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setLogs([]);
    setStatuses({});
    try {
      const res = await fetch("/api/26as/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientIds: [...selected],
          assessmentYear: ay,
          headless: !showBrowser,
        }),
        signal: ctrl.signal,
      });
      if (!res.body) throw new Error("No response stream");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const p of parts) {
          if (!p.startsWith("data: ")) continue;
          const ev = JSON.parse(p.slice(6));
          if (ev.type === "log") setLogs((l) => [...l, ev.log]);
          else if (ev.type === "status")
            setStatuses((s) => ({ ...s, [ev.id]: ev.status }));
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        setLogs((l) => [
          ...l,
          {
            time: "[00:00:00]",
            level: "error",
            message: "[26AS] Connection interrupted. Please try again.",
          },
        ]);
    } finally {
      setRunning(false);
    }
  }

  const stop = () => abortRef.current?.abort();
  const openFolder = () => fetch("/api/open-folder", { method: "POST" });

  return (
    <div className="app">
      <header className="hdr">
        <Link href="/" className="icon-btn" aria-label="Back">
          ←
        </Link>
        <div className="grow">
          <h1>
            26AS &amp; AIS Downloader <span className="chip">v0.1.0</span>
          </h1>
          <p>
            Automates fetching Form 26AS, AIS, and TIS PDFs for multiple PANs
            across selected assessment years.
          </p>
        </div>
        <button className="btn outline" onClick={() => setShowAdd(true)}>
          + Add Clients
        </button>
        <div className="avatar">N</div>
      </header>

      <main className="grid">
        {/* Clients */}
        <section className="card">
          <div className="tabs">
            <button
              className={tab === "26as" ? "tab on" : "tab"}
              onClick={() => setTab("26as")}
            >
              26AS
            </button>
            <button
              className={tab === "ais" ? "tab on" : "tab"}
              onClick={() => setTab("ais")}
            >
              AIS &amp; TIS
            </button>
          </div>
          <div className="row between label">
            <span>
              CLIENTS ({selected.size}/{MAX} MAX)
            </span>
            <button className="link" onClick={selectAll}>
              {allSelected ? "Clear" : "Select All"}
            </button>
          </div>
          <input
            className="input"
            placeholder="Search clients..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="list">
            {filtered.length === 0 && (
              <p className="empty">No clients yet. Click “Add Clients”.</p>
            )}
            {filtered.map((c) => (
              <label
                key={c.id}
                className={selected.has(c.id) ? "client on" : "client"}
              >
                <div className="grow">
                  <div className="cname">{c.name}</div>
                  <div className="pan">{c.pan}</div>
                </div>
                {statuses[c.id] && (
                  <span className={`badge ${statuses[c.id]}`}>
                    {statuses[c.id]}
                  </span>
                )}
                <button
                  type="button"
                  className="x"
                  title="Remove"
                  onClick={(e) => {
                    e.preventDefault();
                    removeClient(c.id);
                  }}
                >
                  ×
                </button>
                <input
                  type="checkbox"
                  checked={selected.has(c.id)}
                  onChange={() => toggle(c.id)}
                  disabled={running}
                />
              </label>
            ))}
          </div>
        </section>

        {/* Settings */}
        <section className="card col">
          <div className="card-h">SETTINGS</div>
          <div className="card-b grow">
            {tab === "ais" ? (
              <p className="empty">AIS &amp; TIS download comes next.</p>
            ) : (
              <>
                <div className="label">ASSESSMENT YEAR</div>
                <select
                  className="input"
                  value={ay}
                  onChange={(e) => setAy(e.target.value)}
                  disabled={running}
                >
                  {YEARS.map((y) => (
                    <option key={y}>{y}</option>
                  ))}
                </select>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={showBrowser}
                    onChange={(e) => setShowBrowser(e.target.checked)}
                    disabled={running}
                  />
                  Show browser window (recommended: the portal may ask for a
                  CAPTCHA)
                </label>
              </>
            )}
          </div>
          <div className="card-f">
            {running ? (
              <button className="btn danger block" onClick={stop}>
                Stop
              </button>
            ) : (
              <button
                className="btn primary block"
                disabled={tab !== "26as" || selected.size === 0}
                onClick={start}
              >
                Start{selected.size ? ` (${selected.size})` : ""}
              </button>
            )}
            <button className="btn amber block" onClick={openFolder}>
              📁 Open Output Folder
            </button>
          </div>
        </section>

        {/* Logs */}
        <section className="card col">
          <div className="card-h row between">
            <span>
              <i className={running ? "dot run" : "dot"} />{" "}
              {running ? "RUNNING" : "READY"}{" "}
              <b className="sep">Execution Logs</b>
            </span>
            <button className="link muted" onClick={() => setLogs([])}>
              Clear
            </button>
          </div>
          <div className="logs grow">
            {logs.length === 0 ? (
              <div className="wait">
                <div className="term">&gt;_</div>Waiting to run...
              </div>
            ) : (
              logs.map((l, i) => {
                const body = l.message.replace(/^\[26AS\]\s*/, "");
                return (
                  <div key={i} className={`log ${l.level}`}>
                    <span className="t">{l.time}</span>
                    <span className="scope">[26AS]</span>
                    <span className="message">{body}</span>
                  </div>
                );
              })
            )}
            <div ref={logEnd} />
          </div>
        </section>
      </main>

      <footer className="ftr">© 2026 Automation Suite</footer>
      {showAdd && (
        <AddClientModal
          onClose={() => setShowAdd(false)}
          onAdded={loadClients}
        />
      )}
    </div>
  );
}

function AddClientModal({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: () => void;
}) {
  const [name, setName] = useState("");
  const [pan, setPan] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, pan, password }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json()).error ?? "Failed");
    onAdded();
    onClose();
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Add Client</h2>
        <div className="label">NAME</div>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="label">PAN</div>
        <input
          className="input"
          maxLength={10}
          value={pan}
          onChange={(e) => setPan(e.target.value.toUpperCase())}
          placeholder="ABCDE1234F"
        />
        <div className="label">PORTAL PASSWORD</div>
        <input
          className="input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p className="err">{error}</p>}
        <div className="row end gap">
          <button className="btn outline" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy} onClick={submit}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
