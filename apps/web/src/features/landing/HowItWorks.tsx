import React from 'react';
import { RevealOnScroll } from './RevealOnScroll';
import { HOW_IT_WORKS_STEPS } from './landingData';

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-heading" className="bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <h2 id="how-heading" className="text-3xl font-bold tracking-tight text-[var(--elms-navy)] sm:text-4xl">
            How it works
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--elms-text-muted)] sm:text-lg">
            A single, auditable workflow takes each request from calculation preview to final ledger confirmation.
          </p>
        </div>

        <RevealOnScroll>
          <ol className="relative mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS_STEPS.map((step, index) => (
              <li
                key={step.stepNumber}
                className="relative flex flex-col rounded-xl border border-[var(--elms-border)] bg-[var(--elms-bg-alt)] p-6"
              >
                {index < HOW_IT_WORKS_STEPS.length - 1 && (
                  <div
                    aria-hidden="true"
                    className="hidden lg:block lg:absolute lg:left-full lg:top-10 lg:h-0.5 lg:w-6 lg:bg-[var(--elms-border)]"
                  />
                )}
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--elms-navy)] text-sm font-bold text-white">
                    {step.stepNumber}
                  </span>
                  <span aria-hidden="true" className="h-1.5 w-8 rounded-full bg-[var(--elms-teal)]" />
                </div>
                <h3 className="mt-5 text-lg font-semibold text-[var(--elms-navy)]">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--elms-text-muted)]">{step.description}</p>
              </li>
            ))}
          </ol>
        </RevealOnScroll>
      </div>
    </section>
  );
}
