import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { DEMO_MAILTO_HREF } from './landingData';

export function CtaBand() {
  return (
    <section aria-labelledby="cta-heading" className="bg-[var(--elms-navy)] py-16 text-white sm:py-20">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <h2 id="cta-heading" className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Ready to simplify leave management?
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-200 sm:text-lg">
              Bring requests, approvals, balance ledgers, and holiday calendars together in one auditable workspace.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <a
              href={DEMO_MAILTO_HREF}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-base font-semibold text-[var(--elms-navy)] shadow-sm transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Request a demo
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <Link
              to="/login"
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/40 bg-transparent px-6 text-base font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
