import Link from "next/link";
import ITSuiteHub from "../components/it-suite-hub";
import { ArrowLeftIcon, PlusIcon } from "../components/icons";

export default function ITSuitePage() {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <Link className="back-button" href="/" aria-label="Back to suites">
            <ArrowLeftIcon size={17} />
          </Link>
          <div className="brand compact-brand">
            <span>IT Suite</span>
            <span className="version-chip">v1.0</span>
          </div>
        </div>
        <div className="topbar-actions">
          <Link className="button button-primary button-small" href="/clients">
            <PlusIcon size={14} /> Add clients
          </Link>
          <span className="avatar">NS</span>
        </div>
      </header>

      <div className="breadcrumb-bar">
        <Link href="/">Suites</Link>
        <span className="crumb-slash">/</span>
        <strong>IT Suite</strong>
        <span className="breadcrumb-note">End-to-end income tax workflows</span>
      </div>

      <main className="suite-main">
        <div className="page-heading">
          <span className="eyebrow">INCOME TAX AUTOMATION</span>
          <h1>Make tax workflows feel effortless.</h1>
          <p>Choose a tool to get started. Your client list is shared across modules.</p>
        </div>

        <ITSuiteHub />
      </main>
      <footer className="page-footer">TaxFlow Studio · IT Suite · 2026</footer>
    </div>
  );
}
