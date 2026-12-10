import React from 'react';
import { Building2, FileSearch, KeyRound, Lock, MailCheck, ShieldCheck } from 'lucide-react';
import { RevealOnScroll } from './RevealOnScroll';
import { SECURITY_ITEMS, type SecurityItem } from './landingData';

const SECURITY_ICONS: Record<
  SecurityItem['iconName'],
  React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
> = {
  shieldCheck: ShieldCheck,
  fileSearch: FileSearch,
  building2: Building2,
  lock: Lock,
  mailCheck: MailCheck,
  keyRound: KeyRound,
};

export function Security() {
  return (
    <section id="security" aria-labelledby="security-heading" className="bg-[var(--elms-bg-alt)] py-16 sm:py-20">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <h2 id="security-heading" className="text-3xl font-bold tracking-tight text-[var(--elms-navy)] sm:text-4xl">
            Security and reliability built in
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--elms-text-muted)] sm:text-lg">
            Authorization, tenant isolation, ledger integrity, and auditability are enforced on the server and in
            PostgreSQL.
          </p>
        </div>

        <RevealOnScroll>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {SECURITY_ITEMS.map((item) => {
              const Icon = SECURITY_ICONS[item.iconName];
              return (
                <article
                  key={item.title}
                  className="rounded-xl border border-[var(--elms-border)] bg-white p-6 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--elms-navy-soft)] text-[var(--elms-navy)]">
                    <Icon className="h-5 w-5" aria-hidden />
                  </div>
                  <h3 className="mt-4 text-base font-semibold leading-snug text-[var(--elms-navy)]">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--elms-text-muted)]">{item.description}</p>
                </article>
              );
            })}
          </div>
        </RevealOnScroll>
      </div>
    </section>
  );
}
