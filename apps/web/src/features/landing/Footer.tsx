import React from 'react';
import { Link } from 'react-router-dom';
import { HEADER_LINKS, LANDING_CONTACT_EMAIL } from './landingData';

export function Footer() {
  return (
    <footer className="border-t border-[var(--elms-border)] bg-white py-12">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-8 md:flex-row md:items-start">
          <div className="max-w-sm">
            <a
              href="#top"
              className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--elms-navy)] text-xs font-bold text-white"
              >
                EL
              </span>
              <span className="text-base font-bold tracking-tight text-[var(--elms-navy)]">ELMS</span>
            </a>
            <p className="mt-3 text-sm leading-relaxed text-[var(--elms-text-muted)]">
              Enterprise Leave Management System for policy-driven leave calculation, multi-level approvals, and
              append-only balance ledgers.
            </p>
          </div>

          <div className="flex flex-col gap-6 sm:flex-row sm:gap-12">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--elms-text-muted)]">
                Navigation
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                {HEADER_LINKS.filter((item) => item.href !== '#how-it-works').map((item) => (
                  <li key={item.href}>
                    <a
                      href={item.href}
                      className="text-[var(--elms-text-muted)] hover:text-[var(--elms-navy)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
                <li>
                  <Link
                    to="/login"
                    className="font-medium text-[var(--elms-navy)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
                  >
                    Sign in
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--elms-text-muted)]">
                Contact
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                <li>
                  <a
                    href={`mailto:${LANDING_CONTACT_EMAIL}`}
                    className="font-medium text-[var(--elms-navy)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
                  >
                    {LANDING_CONTACT_EMAIL}
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 border-t border-[var(--elms-border)] pt-6 text-xs text-[var(--elms-text-muted)]">
          © {new Date().getFullYear()} ELMS — Enterprise Leave Management System. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
