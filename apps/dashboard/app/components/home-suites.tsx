"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowRightIcon,
  BriefcaseIcon,
  CheckIcon,
  CloseIcon,
  FileSpreadsheetIcon,
  LandmarkIcon,
  MailIcon,
  MessageCircleIcon,
  ReceiptIcon,
  UsersIcon,
} from "./icons";

type SuiteItem = {
  id: string;
  name: string;
  description: string;
  state: "Live" | "Coming soon";
  href?: string;
  icon: ReactNode;
  highlights: string[];
};

const SUITES: SuiteItem[] = [
  {
    id: "tally",
    name: "Tally Suite",
    description: "Automate data entry, ledger exports, and financial reports.",
    state: "Coming soon",
    icon: <FileSpreadsheetIcon size={20} />,
    highlights: [
      "Automated voucher & bank statement import",
      "Bulk ledger & trial balance exports",
      "Multi-company Tally Prime sync",
    ],
  },
  {
    id: "gst",
    name: "GST Suite",
    description: "Download, reconcile, and organize GST data with ease.",
    state: "Coming soon",
    icon: <ReceiptIcon size={20} />,
    highlights: [
      "GSTR-2B vs Purchase Register reconciliation",
      "Bulk GSTR-1 & GSTR-3B PDF archiving",
      "Vendor compliance & filing status tracker",
    ],
  },
  {
    id: "it",
    name: "IT Suite",
    description: "Manage 26AS, AIS, challans, and income tax workflows.",
    state: "Live",
    href: "/it-suite",
    icon: <LandmarkIcon size={20} />,
    highlights: [
      "Bulk Form 26AS statement downloads",
      "Challan & payment receipt workspace",
      "Encrypted client credential vault",
    ],
  },
  {
    id: "practice",
    name: "Practice Management",
    description: "Keep clients, tasks, billing, and deadlines in one place.",
    state: "Coming soon",
    icon: <BriefcaseIcon size={20} />,
    highlights: [
      "Statutory due-date calendar & reminders",
      "Team task assignment & review stages",
      "Client-wise invoice & retainer tracking",
    ],
  },
  {
    id: "messaging",
    name: "Bulk Messaging",
    description: "Send timely updates with organized client communication.",
    state: "Coming soon",
    icon: <MailIcon size={20} />,
    highlights: [
      "Templated tax deadline & document requests",
      "Scheduled batch email dispatches",
      "Delivery status & response tracking",
    ],
  },
  {
    id: "whatsapp",
    name: "WhatsApp Suite",
    description: "Streamline client conversations and routine follow-ups.",
    state: "Coming soon",
    icon: <MessageCircleIcon size={20} />,
    highlights: [
      "Automated document & OTP follow-ups",
      "Share 26AS & challan PDFs directly",
      "Client-tagged conversation history",
    ],
  },
];

type FilterTab = "all" | "live" | "upcoming";

export default function HomeSuites() {
  const [filter, setFilter] = useState<FilterTab>("all");
  const [previewSuite, setPreviewSuite] = useState<SuiteItem | null>(null);
  const [clientCount, setClientCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/clients")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data)) setClientCount(data.length);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!previewSuite) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewSuite(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewSuite]);

  const liveCount = SUITES.filter((s) => s.state === "Live").length;
  const upcomingCount = SUITES.length - liveCount;
  const visibleSuites = SUITES.filter((suite) => {
    if (filter === "live") return suite.state === "Live";
    if (filter === "upcoming") return suite.state !== "Live";
    return true;
  });

  return (
    <>
      <div className="home-toolbar">
        <div className="filter-pills" role="tablist" aria-label="Filter suites">
          <button
            role="tab"
            aria-selected={filter === "all"}
            className={`filter-pill ${filter === "all" ? "active" : ""}`}
            onClick={() => setFilter("all")}
          >
            All suites <span>{SUITES.length}</span>
          </button>
          <button
            role="tab"
            aria-selected={filter === "live"}
            className={`filter-pill ${filter === "live" ? "active" : ""}`}
            onClick={() => setFilter("live")}
          >
            Live <span>{liveCount}</span>
          </button>
          <button
            role="tab"
            aria-selected={filter === "upcoming"}
            className={`filter-pill ${filter === "upcoming" ? "active" : ""}`}
            onClick={() => setFilter("upcoming")}
          >
            Upcoming <span>{upcomingCount}</span>
          </button>
        </div>

        <Link href="/clients" className="workspace-meta-pill">
          <i />
          <UsersIcon size={14} />
          <span>
            {clientCount === null
              ? "Local encrypted vault active"
              : `${clientCount} ${clientCount === 1 ? "client" : "clients"} configured`}
          </span>
        </Link>
      </div>

      <section className="suite-grid" aria-label="Available suites">
        {visibleSuites.map((suite) => {
          const isLive = suite.state === "Live";
          return (
            <article
              className={`suite-card ${isLive ? "suite-live" : ""}`}
              key={suite.id}
            >
              <div className="suite-card-top">
                <span className="suite-icon">{suite.icon}</span>
                <span className={`status-pill ${isLive ? "pill-live" : ""}`}>
                  {isLive && <i />}
                  {suite.state}
                </span>
              </div>
              <h2>{suite.name}</h2>
              <p>{suite.description}</p>

              {isLive && (
                <div className="suite-quick-links">
                  <Link href="/tools/26as" className="suite-quick-link">
                    26AS &amp; AIS
                  </Link>
                  <Link href="/tools/challan" className="suite-quick-link">
                    Challan
                  </Link>
                  <Link href="/clients" className="suite-quick-link">
                    Clients
                  </Link>
                </div>
              )}

              {isLive && suite.href ? (
                <Link className="button button-primary suite-action" href={suite.href}>
                  Open suite <ArrowRightIcon size={15} />
                </Link>
              ) : (
                <button
                  type="button"
                  className="button button-disabled suite-action"
                  onClick={() => setPreviewSuite(suite)}
                >
                  Preview roadmap
                </button>
              )}
            </article>
          );
        })}
      </section>

      {previewSuite && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreviewSuite(null);
          }}
        >
          <div className="client-modal confirm-modal" role="dialog" aria-modal="true" aria-labelledby="preview-suite-title">
            <div className="modal-header">
              <div>
                <span className="eyebrow">UPCOMING SUITE</span>
                <h2 id="preview-suite-title">{previewSuite.name}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setPreviewSuite(null)}
                aria-label="Close"
              >
                <CloseIcon size={16} />
              </button>
            </div>
            <p className="modal-description">{previewSuite.description}</p>
            <div className="preview-feature-list">
              {previewSuite.highlights.map((item) => (
                <div className="preview-feature-item" key={item}>
                  <span>
                    <CheckIcon size={12} />
                  </span>
                  {item}
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => setPreviewSuite(null)}
              >
                Close
              </button>
              <Link className="button button-primary" href="/it-suite">
                Explore IT Suite <ArrowRightIcon size={15} />
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
