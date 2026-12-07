import Link from "next/link";
import HomeSuites from "./components/home-suites";
import { UsersIcon } from "./components/icons";

export default function Home() {
  return (
    <div className="app-shell home-page">
      <header className="topbar">
        <Link className="brand" href="/">
          <span className="brand-mark">T</span>
          <span>TaxFlow Studio</span>
          <span className="version-chip">v1.0</span>
        </Link>
        <div className="topbar-actions">
          <Link className="button button-quiet button-small" href="/clients">
            <UsersIcon size={15} />
            Client manager
          </Link>
          <span className="avatar" aria-label="Niket">
            NS
          </span>
        </div>
      </header>

      <main className="home-main">
        <div className="welcome">
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h1>
            Welcome to <span>TaxFlow Studio</span>
          </h1>
          <p>Choose a suite to automate client operations and streamline tax workflows.</p>
        </div>

        <HomeSuites />
      </main>
      <footer className="page-footer">© 2026 TaxFlow Studio. All rights reserved.</footer>
    </div>
  );
}
