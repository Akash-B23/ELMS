import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarCheck2, CheckCircle2 } from 'lucide-react';
import { DEMO_MAILTO_HREF, HERO_SAMPLE_BALANCES } from './landingData';

export function Hero() {
  return (
    <section
      id="top"
      aria-labelledby="hero-heading"
      className="relative overflow-hidden bg-gradient-to-b from-white via-white to-[var(--elms-bg-alt)] pb-16 pt-12 sm:pb-24 sm:pt-16 lg:pt-20"
    >
      <div className="mx-auto grid max-w-[1160px] items-center gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-8">
        <div className="lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--elms-border)] bg-[var(--elms-teal-soft)] px-3 py-1 text-xs font-semibold text-[var(--elms-teal-text)]">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--elms-teal)]" />
            Enterprise Leave Management System
          </div>

          <h1
            id="hero-heading"
            className="mt-5 text-[34px] font-bold leading-[1.12] tracking-tight text-[var(--elms-navy)] sm:text-[44px] lg:text-[52px]"
          >
            Leave management that runs itself - and stays transparent
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-[var(--elms-text-muted)] sm:text-lg">
            ELMS brings leave requests, approvals, balances and holidays into one secure system, so employees, managers
            and HR always know where things stand.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <a
              href={DEMO_MAILTO_HREF}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--elms-navy)] px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-[var(--elms-navy-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
            >
              Request a demo
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <Link
              to="/login"
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[var(--elms-border)] bg-white px-6 text-base font-semibold text-[var(--elms-navy)] shadow-xs transition-colors hover:border-[var(--elms-navy)] hover:bg-[var(--elms-navy-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
            >
              Sign in
            </Link>
          </div>

          <p className="mt-4 text-sm font-medium text-[var(--elms-text-muted)]">
            Role-based access - Full audit trail - Your data stays separate
          </p>
        </div>

        {/* Coded workspace mockup (sample data only) */}
        <div className="lg:col-span-6" aria-label="Sample ELMS workspace preview">
          <div className="relative rounded-2xl border border-[var(--elms-border)] bg-white p-4 shadow-xl shadow-slate-900/5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--elms-border)] pb-3.5">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--elms-navy)] text-[11px] font-bold text-white">
                  EL
                </span>
                <div>
                  <div className="text-xs font-semibold text-[var(--elms-navy)]">Workspace Overview</div>
                  <div className="text-[11px] text-[var(--elms-text-muted)]">Sample Organization · Standard Policy</div>
                </div>
              </div>
              <span className="rounded-md bg-[var(--elms-bg-alt)] px-2.5 py-1 text-[11px] font-medium text-[var(--elms-text-muted)]">
                Sample data
              </span>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-12">
              <div className="rounded-xl border border-[var(--elms-border)] bg-[var(--elms-bg-alt)] p-3.5 sm:col-span-7">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--elms-navy)]">Leave Balances</span>
                  <span className="text-[11px] font-medium text-[var(--elms-text-muted)]">2026 Year</span>
                </div>

                <div className="mt-3 space-y-3">
                  {HERO_SAMPLE_BALANCES.map((row) => (
                    <div key={row.label} className="rounded-lg border border-[var(--elms-border)] bg-white p-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[var(--elms-text)]">{row.label}</span>
                        <span className="font-semibold text-[var(--elms-navy)]">{row.available}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-[var(--elms-teal)]"
                          style={{ width: `${row.pct}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--elms-text-muted)]">{row.meta}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-[var(--elms-border)] bg-white p-3.5 shadow-xs sm:col-span-5">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--elms-navy)]">
                      <CalendarCheck2 className="h-3.5 w-3.5 text-[var(--elms-teal-text)]" aria-hidden="true" />
                      Apply leave
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--elms-teal-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--elms-teal-text)]">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Eligible
                    </span>
                  </div>

                  <dl className="mt-3 space-y-2 text-xs">
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1.5">
                      <dt className="text-[var(--elms-text-muted)]">Type</dt>
                      <dd className="font-medium text-[var(--elms-text)]">Annual Leave</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1.5">
                      <dt className="text-[var(--elms-text-muted)]">Dates</dt>
                      <dd className="font-medium text-[var(--elms-text)]">Dec 22 – 24</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1.5">
                      <dt className="text-[var(--elms-text-muted)]">Working days</dt>
                      <dd className="font-semibold text-[var(--elms-navy)]">2.0 days</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-1.5">
                      <dt className="text-[var(--elms-text-muted)]">Holiday excluded</dt>
                      <dd className="font-medium text-[var(--elms-text)]">1 day</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--elms-text-muted)]">Projected left</dt>
                      <dd className="font-semibold text-[var(--elms-teal-text)]">12.0 days</dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-4 rounded-lg bg-[var(--elms-navy-soft)] px-3 py-2 text-[11px] font-medium text-[var(--elms-navy)]">
                  Routes to Manager (Step 1 · 48h SLA)
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
