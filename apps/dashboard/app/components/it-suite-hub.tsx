"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRightIcon, CheckIcon, DownloadIcon, RupeeIcon } from "./icons";

type ModuleKey = "26as" | "challan";

const MODULES = [
  {
    key: "26as" as const,
    href: "/tools/26as",
    title: "26AS & AIS Downloader",
    status: "Available",
    tone: "teal" as const,
    description:
      "Download Form 26AS, AIS, and TIS statements for selected clients and assessment years.",
    tags: ["Bulk downloads", "Multiple clients", "Assessment years", "PDF reports"],
    checklist: [
      "Up to 20 clients per automated batch run",
      "Real-time execution stream & status tracking",
      "PAN-wise organized output folders",
      "Headless or visible browser mode for CAPTCHA",
    ],
    cta: "Launch 26AS & AIS Downloader",
  },
  {
    key: "challan" as const,
    href: "/tools/challan",
    title: "Challan Downloader",
    status: "Available",
    tone: "amber" as const,
    description:
      "Organize tax payment challans by client and assessment year in one workspace.",
    tags: ["Bulk processing", "Secure downloads", "PAN-wise folders", "PDF receipts"],
    checklist: [
      "Client-wise challan workspace & selection",
      "Assessment year filtering & batch setup",
      "Direct output folder access",
      "Portal automation integration coming soon",
    ],
    cta: "Open Challan Workspace",
  },
];

export default function ITSuiteHub() {
  const [selectedKey, setSelectedKey] = useState<ModuleKey>("26as");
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

  const activeModule = MODULES.find((m) => m.key === selectedKey) ?? MODULES[0];

  return (
    <div className="module-layout">
      <div className="module-list">
        {MODULES.map((mod) => {
          const isSelected = mod.key === selectedKey;
          return (
            <Link
              key={mod.key}
              href={mod.href}
              className={`module-card ${isSelected ? "module-selected" : ""}`}
              onMouseEnter={() => setSelectedKey(mod.key)}
              onFocus={() => setSelectedKey(mod.key)}
            >
              <div
                className={`module-symbol ${
                  mod.tone === "teal" ? "teal-symbol" : "amber-symbol"
                }`}
              >
                {mod.key === "26as" ? <DownloadIcon size={20} /> : <RupeeIcon size={20} />}
              </div>
              <div className="module-copy">
                <div className="module-title-row">
                  <h2>{mod.title}</h2>
                  <span className="status-pill pill-live">
                    <i />
                    {mod.status}
                  </span>
                </div>
                <p>{mod.description}</p>
                <div className="tag-row">
                  {mod.tags.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              </div>
              <span className="module-arrow">
                <ArrowRightIcon size={18} />
              </span>
            </Link>
          );
        })}
      </div>

      <aside className="inspector-card" aria-label="Module inspector">
        <span className="eyebrow">MODULE INSPECTOR</span>
        <div className="inspector-top">
          <div
            className={`inspector-icon ${activeModule.tone === "amber" ? "amber" : ""}`}
          >
            {activeModule.key === "26as" ? (
              <DownloadIcon size={22} />
            ) : (
              <RupeeIcon size={22} />
            )}
          </div>
          <span className="status-pill pill-live">
            <i />
            {activeModule.status}
          </span>
        </div>

        <h2>{activeModule.title}</h2>
        <p>{activeModule.description}</p>

        <div className="overview-list">
          {activeModule.checklist.map((item) => (
            <div className="overview-item" key={item}>
              <span className="overview-check">
                <CheckIcon size={11} />
              </span>
              <span>{item}</span>
            </div>
          ))}
        </div>

        <div className="inspector-meta">
          <span>Shared client vault</span>
          <strong>
            {clientCount === null
              ? "—"
              : `${clientCount} ${clientCount === 1 ? "client" : "clients"}`}
          </strong>
        </div>

        <Link href={activeModule.href} className="button button-primary full-button">
          {activeModule.cta}
          <ArrowRightIcon size={15} />
        </Link>
      </aside>
    </div>
  );
}
