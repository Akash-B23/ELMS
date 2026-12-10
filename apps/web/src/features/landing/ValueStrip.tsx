import React from 'react';
import { GitMerge, Inbox, Scale } from 'lucide-react';
import { RevealOnScroll } from './RevealOnScroll';
import { VALUE_STRIP_ITEMS, type ValuePropItem } from './landingData';

const ICONS: Record<ValuePropItem['iconName'], React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  inbox: Inbox,
  route: GitMerge,
  scale: Scale,
};

export function ValueStrip() {
  return (
    <section aria-labelledby="value-strip-heading" className="border-y border-[var(--elms-border)] bg-white py-12 sm:py-14">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <h2 id="value-strip-heading" className="sr-only">
          Key benefits of ELMS
        </h2>
        <RevealOnScroll>
          <div className="grid gap-6 md:grid-cols-3">
            {VALUE_STRIP_ITEMS.map((item) => {
              const Icon = ICONS[item.iconName];
              return (
                <div
                  key={item.title}
                  className="rounded-xl border border-[var(--elms-border)] bg-white p-6 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--elms-teal-soft)] text-[var(--elms-teal-text)]">
                    <Icon className="h-5 w-5" aria-hidden />
                  </div>
                  <h3 className="mt-4 text-lg font-semibold text-[var(--elms-navy)]">{item.title}</h3>
                  <p className="mt-2 text-base leading-relaxed text-[var(--elms-text-muted)]">{item.description}</p>
                </div>
              );
            })}
          </div>
        </RevealOnScroll>
      </div>
    </section>
  );
}
