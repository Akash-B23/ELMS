import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { RevealOnScroll } from './RevealOnScroll';
import { FAQ_ITEMS } from './landingData';

export function Faq() {
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0]?.id ?? null);

  const toggleItem = (id: string) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <section id="faq" aria-labelledby="faq-heading" className="bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl">
          <h2 id="faq-heading" className="text-3xl font-bold tracking-tight text-[var(--elms-navy)] sm:text-4xl">
            Frequently asked questions
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--elms-text-muted)] sm:text-lg">
            Common questions from HR teams and IT administrators.
          </p>

          <RevealOnScroll>
            <div className="mt-10 divide-y divide-[var(--elms-border)] rounded-2xl border border-[var(--elms-border)] bg-white">
              {FAQ_ITEMS.map((item) => {
                const isOpen = openId === item.id;
                const buttonId = `${item.id}-button`;
                const panelId = `${item.id}-panel`;
                return (
                  <div key={item.id} className="px-5 py-4 sm:px-6">
                    <h3>
                      <button
                        type="button"
                        id={buttonId}
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => toggleItem(item.id)}
                        className="flex w-full cursor-pointer items-center justify-between gap-4 py-1 text-left text-base font-semibold text-[var(--elms-navy)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)]"
                      >
                        <span>{item.question}</span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`h-5 w-5 shrink-0 text-[var(--elms-text-muted)] transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </h3>
                    <div
                      id={panelId}
                      role="region"
                      aria-labelledby={buttonId}
                      hidden={!isOpen}
                      className="pt-2.5 text-sm leading-relaxed text-[var(--elms-text-muted)] sm:text-base"
                    >
                      {item.answer}
                    </div>
                  </div>
                );
              })}
            </div>
          </RevealOnScroll>
        </div>
      </div>
    </section>
  );
}
