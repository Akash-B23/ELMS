import React from 'react';
import {
  BellRing,
  Calculator,
  CalendarDays,
  FileSpreadsheet,
  GitBranch,
  Tags,
  Users,
  Wallet,
} from 'lucide-react';
import { RevealOnScroll } from './RevealOnScroll';
import { FEATURE_ITEMS, type FeatureItem } from './landingData';

const FEATURE_ICONS: Record<
  FeatureItem['iconName'],
  React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
> = {
  tags: Tags,
  calculator: Calculator,
  gitBranch: GitBranch,
  bellRing: BellRing,
  wallet: Wallet,
  calendarDays: CalendarDays,
  users: Users,
  fileSpreadsheet: FileSpreadsheet,
};

export function Features() {
  return (
    <section id="features" aria-labelledby="features-heading" className="bg-[var(--elms-bg-alt)] py-16 sm:py-20">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <h2 id="features-heading" className="text-3xl font-bold tracking-tight text-[var(--elms-navy)] sm:text-4xl">
            Everything leave operations need, built into one core
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--elms-text-muted)] sm:text-lg">
            Leave calculation, ledger accounting, approval routing, and notifications run through dedicated backend engines
            so policies stay consistent.
          </p>
        </div>

        <RevealOnScroll>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURE_ITEMS.map((feature) => {
              const Icon = FEATURE_ICONS[feature.iconName];
              return (
                <article
                  key={feature.title}
                  className="flex flex-col rounded-xl border border-[var(--elms-border)] bg-white p-6 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--elms-navy-soft)] text-[var(--elms-navy)]">
                    <Icon className="h-5 w-5" aria-hidden />
                  </div>
                  <h3 className="mt-4 text-base font-semibold leading-snug text-[var(--elms-navy)]">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--elms-text-muted)]">{feature.description}</p>
                </article>
              );
            })}
          </div>
        </RevealOnScroll>
      </div>
    </section>
  );
}
