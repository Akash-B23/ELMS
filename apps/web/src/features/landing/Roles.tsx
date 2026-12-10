import React, { useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { RevealOnScroll } from './RevealOnScroll';
import { ROLE_TABS } from './landingData';

export function Roles() {
  const [activeIndex, setActiveIndex] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeRole = ROLE_TABS[activeIndex] ?? ROLE_TABS[0];

  const selectTab = (nextIndex: number) => {
    setActiveIndex(nextIndex);
    tabRefs.current[nextIndex]?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = ROLE_TABS.length;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      selectTab((index + 1) % count);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      selectTab((index - 1 + count) % count);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectTab(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectTab(count - 1);
    }
  };

  if (!activeRole) return null;

  return (
    <section id="roles" aria-labelledby="roles-heading" className="bg-[var(--elms-bg-alt)] py-16 sm:py-20">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <h2 id="roles-heading" className="text-3xl font-bold tracking-tight text-[var(--elms-navy)] sm:text-4xl">
            Built for every role involved in time off
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--elms-text-muted)] sm:text-lg">
            Each role sees only the screens and data authorized by its permissions and scope.
          </p>
        </div>

        <RevealOnScroll>
          <div className="mt-10 rounded-2xl border border-[var(--elms-border)] bg-white p-4 shadow-xs sm:p-8">
            <div
              role="tablist"
              aria-label="ELMS user roles"
              className="flex flex-wrap gap-2 border-b border-[var(--elms-border)] pb-4"
            >
              {ROLE_TABS.map((role, index) => {
                const isSelected = index === activeIndex;
                return (
                  <button
                    key={role.id}
                    ref={(el) => {
                      tabRefs.current[index] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`role-tab-${role.id}`}
                    aria-selected={isSelected}
                    aria-controls={`role-panel-${role.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => setActiveIndex(index)}
                    onKeyDown={(e) => handleKeyDown(e, index)}
                    className={`min-h-10 cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--elms-navy)] ${
                      isSelected
                        ? 'bg-[var(--elms-navy)] text-white shadow-xs'
                        : 'border border-[var(--elms-border)] bg-[var(--elms-bg-alt)] text-[var(--elms-text-muted)] hover:bg-[var(--elms-navy-soft)] hover:text-[var(--elms-navy)]'
                    }`}
                  >
                    {role.label}
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              id={`role-panel-${activeRole.id}`}
              aria-labelledby={`role-tab-${activeRole.id}`}
              tabIndex={0}
              className="pt-6 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--elms-navy)]"
            >
              <div className="grid gap-8 lg:grid-cols-12">
                <div className="lg:col-span-5">
                  <div className="inline-flex rounded-full bg-[var(--elms-teal-soft)] px-3 py-1 text-xs font-semibold text-[var(--elms-teal-text)]">
                    {activeRole.label}
                  </div>
                  <h3 className="mt-3 text-xl font-bold text-[var(--elms-navy)] sm:text-2xl">
                    {activeRole.roleTitle}
                  </h3>
                  <p className="mt-3 text-base leading-relaxed text-[var(--elms-text-muted)]">{activeRole.summary}</p>
                </div>

                <div className="lg:col-span-7">
                  <ul className="space-y-3">
                    {activeRole.capabilities.map((capability) => (
                      <li
                        key={capability}
                        className="flex items-start gap-3 rounded-xl border border-[var(--elms-border)] bg-[var(--elms-bg-alt)] px-4 py-3 text-sm leading-relaxed text-[var(--elms-text)]"
                      >
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--elms-teal-text)]"
                          aria-hidden="true"
                        />
                        <span>{capability}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </RevealOnScroll>
      </div>
    </section>
  );
}
