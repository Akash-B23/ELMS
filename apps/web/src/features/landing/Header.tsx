import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { DEMO_MAILTO_HREF, HEADER_LINKS } from './landingData';

export function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        toggleBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  return (
    <header
      className={`sticky top-0 z-40 transition-colors duration-200 ${
        scrolled
          ? 'border-b border-[var(--elms-border)] bg-white/95 shadow-xs backdrop-blur-md'
          : 'border-b border-transparent bg-white/90'
      }`}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-[var(--elms-navy)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:outline-2 focus:outline-offset-2 focus:outline-[var(--elms-teal)]"
      >
        Skip to main content
      </a>

      <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between px-4 sm:px-6 lg:px-8">
        <a
          href="#top"
          className="flex items-center gap-2.5 rounded-lg py-1 pr-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
          aria-label="ELMS home"
        >
          <span
            aria-hidden="true"
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--elms-navy)] text-xs font-bold tracking-wide text-white shadow-xs"
          >
            EL
          </span>
          <span className="text-lg font-bold tracking-tight text-[var(--elms-navy)]">ELMS</span>
        </a>

        <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
          {HEADER_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-md px-1 py-1 text-sm font-medium text-[var(--elms-text-muted)] transition-colors hover:text-[var(--elms-navy)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <Link
            to="/login"
            className="inline-flex h-10 items-center justify-center rounded-lg border border-[var(--elms-border)] bg-white px-4 text-sm font-semibold text-[var(--elms-navy)] transition-colors hover:border-[var(--elms-navy)] hover:bg-[var(--elms-navy-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
          >
            Sign in
          </Link>
          <a
            href={DEMO_MAILTO_HREF}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-[var(--elms-navy)] px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[var(--elms-navy-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
          >
            Request a demo
          </a>
        </div>

        <button
          ref={toggleBtnRef}
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--elms-border)] text-[var(--elms-navy)] hover:bg-[var(--elms-bg-alt)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)] md:hidden"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav-drawer"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          {menuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
        </button>
      </div>

      {menuOpen && (
        <div
          id="mobile-nav-drawer"
          role="dialog"
          aria-label="Mobile navigation"
          className="border-t border-[var(--elms-border)] bg-white px-4 pb-5 pt-3 shadow-lg md:hidden"
        >
          <nav aria-label="Mobile links" className="flex flex-col space-y-1">
            {HEADER_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="flex min-h-11 items-center rounded-lg px-3 text-base font-medium text-[var(--elms-text)] hover:bg-[var(--elms-bg-alt)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="mt-4 flex flex-col gap-2.5 border-t border-[var(--elms-border)] pt-4">
            <Link
              to="/login"
              onClick={() => setMenuOpen(false)}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--elms-border)] bg-white px-4 text-sm font-semibold text-[var(--elms-navy)] hover:bg-[var(--elms-navy-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
            >
              Sign in
            </Link>
            <a
              href={DEMO_MAILTO_HREF}
              onClick={() => setMenuOpen(false)}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--elms-navy)] px-4 text-sm font-semibold text-white hover:bg-[var(--elms-navy-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
            >
              Request a demo
            </a>
          </div>
        </div>
      )}
    </header>
  );
}
