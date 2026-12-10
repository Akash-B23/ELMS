import React from 'react';
import { Check, Clock, MessageSquare, X } from 'lucide-react';
import { RevealOnScroll } from './RevealOnScroll';
import { PRODUCT_PREVIEW_METADATA } from './landingData';

interface PreviewFrameProps {
  title: string;
  caption: string;
  imageSrc?: string;
  imageAlt: string;
  children: React.ReactNode;
}

export function PreviewFrame({ title, caption, imageSrc, imageAlt, children }: PreviewFrameProps) {
  return (
    <figure className="flex flex-col overflow-hidden rounded-2xl border border-[var(--elms-border)] bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-[var(--elms-border)] bg-[var(--elms-bg-alt)] px-4 py-3">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-slate-300" />
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-slate-300" />
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-slate-300" />
        </div>
        <span className="text-xs font-semibold text-[var(--elms-navy)]">{title}</span>
        <span className="text-[11px] font-medium text-[var(--elms-text-muted)]">UI preview</span>
      </div>

      <div className="flex-1 bg-white p-4 sm:p-5">
        {imageSrc ? (
          <img src={imageSrc} alt={imageAlt} loading="lazy" className="h-auto w-full rounded-lg object-cover" />
        ) : (
          <div role="group" aria-label={imageAlt} className="h-full">
            {children}
          </div>
        )}
      </div>

      <figcaption className="border-t border-[var(--elms-border)] bg-[var(--elms-bg-alt)] px-4 py-3 text-sm text-[var(--elms-text-muted)]">
        {caption}
      </figcaption>
    </figure>
  );
}

export function ProductPreview() {
  return (
    <section id="preview" aria-labelledby="preview-heading" className="bg-white py-16 sm:py-20">
      <div className="mx-auto max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <h2 id="preview-heading" className="text-3xl font-bold tracking-tight text-[var(--elms-navy)] sm:text-4xl">
            Designed for everyday clarity
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[var(--elms-text-muted)] sm:text-lg">
            Clean, consistent screens guide employees through leave requests and help managers act without guesswork.
          </p>
        </div>

        <RevealOnScroll>
          <div className="mt-10 grid gap-6 lg:grid-cols-3">
            {/* <!-- REPLACE WITH REAL SCREENSHOT --> */}
            <PreviewFrame
              title={PRODUCT_PREVIEW_METADATA.dashboard.title}
              caption={PRODUCT_PREVIEW_METADATA.dashboard.caption}
              imageAlt="Sample ELMS Overview dashboard showing paid leave balance, pending requests, consumed days, and recent requests"
            >
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-[var(--elms-border)] bg-[var(--elms-bg-alt)] p-3">
                    <div className="text-[11px] text-[var(--elms-text-muted)]">Available Paid</div>
                    <div className="mt-1 text-lg font-bold text-[var(--elms-navy)]">20.5 d</div>
                  </div>
                  <div className="rounded-lg border border-[var(--elms-border)] bg-[var(--elms-bg-alt)] p-3">
                    <div className="text-[11px] text-[var(--elms-text-muted)]">Pending Requests</div>
                    <div className="mt-1 text-lg font-bold text-[var(--elms-navy)]">1</div>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--elms-border)] p-3">
                  <div className="font-semibold text-[var(--elms-navy)]">Recent Leave Requests</div>
                  <div className="mt-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--elms-bg-alt)] px-2.5 py-2">
                      <div>
                        <div className="font-medium text-[var(--elms-text)]">Annual Leave</div>
                        <div className="text-[11px] text-[var(--elms-text-muted)]">Dec 22 – 24 · 2.0 d</div>
                      </div>
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                        PENDING
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--elms-bg-alt)] px-2.5 py-2">
                      <div>
                        <div className="font-medium text-[var(--elms-text)]">Casual Leave</div>
                        <div className="text-[11px] text-[var(--elms-text-muted)]">Nov 12 · 0.5 d</div>
                      </div>
                      <span className="rounded-full bg-[var(--elms-teal-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--elms-teal-text)]">
                        APPROVED
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </PreviewFrame>

            {/* <!-- REPLACE WITH REAL SCREENSHOT --> */}
            <PreviewFrame
              title={PRODUCT_PREVIEW_METADATA.apply.title}
              caption={PRODUCT_PREVIEW_METADATA.apply.caption}
              imageAlt="Sample Apply Leave form paired with live day calculation breakdown and balance impact"
            >
              <div className="space-y-3 text-xs">
                <div className="rounded-lg border border-[var(--elms-border)] bg-[var(--elms-bg-alt)] p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--elms-navy)]">Live Calculation Preview</span>
                    <span className="rounded-full bg-[var(--elms-teal-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--elms-teal-text)]">
                      Eligible
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-1.5 text-center">
                    <div className="rounded-md bg-white p-2 border border-[var(--elms-border)]">
                      <div className="text-[10px] text-[var(--elms-text-muted)]">Cal</div>
                      <div className="font-bold text-[var(--elms-navy)]">4</div>
                    </div>
                    <div className="rounded-md bg-white p-2 border border-[var(--elms-border)]">
                      <div className="text-[10px] text-[var(--elms-text-muted)]">Work</div>
                      <div className="font-bold text-[var(--elms-navy)]">2</div>
                    </div>
                    <div className="rounded-md bg-white p-2 border border-[var(--elms-border)]">
                      <div className="text-[10px] text-[var(--elms-text-muted)]">Off</div>
                      <div className="font-bold text-[var(--elms-navy)]">2</div>
                    </div>
                    <div className="rounded-md bg-white p-2 border border-[var(--elms-border)]">
                      <div className="text-[10px] text-[var(--elms-text-muted)]">Sandw.</div>
                      <div className="font-bold text-[var(--elms-navy)]">0</div>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--elms-border)] p-3 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[var(--elms-text-muted)]">Fri, Dec 18</span>
                    <span className="font-medium text-[var(--elms-navy)]">WORKING (1.0 d)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--elms-text-muted)]">Sat–Sun, Dec 19–20</span>
                    <span className="font-medium text-[var(--elms-text-muted)]">WEEKEND (0.0 d)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--elms-text-muted)]">Mon, Dec 21</span>
                    <span className="font-medium text-[var(--elms-navy)]">WORKING (1.0 d)</span>
                  </div>
                </div>
              </div>
            </PreviewFrame>

            {/* <!-- REPLACE WITH REAL SCREENSHOT --> */}
            <PreviewFrame
              title={PRODUCT_PREVIEW_METADATA.approvals.title}
              caption={PRODUCT_PREVIEW_METADATA.approvals.caption}
              imageAlt="Sample Pending Approvals queue showing SLA timer and approve, reject, and request info controls"
            >
              <div className="space-y-3 text-xs">
                <div className="rounded-lg border border-[var(--elms-border)] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[var(--elms-navy)]">LV-2026-0042</div>
                      <div className="text-[11px] text-[var(--elms-text-muted)]">
                        Sofia Patel · Annual Leave (2.0 d)
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--elms-navy-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--elms-navy)]">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      36h left
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--elms-teal-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--elms-teal-text)]">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      Approve
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800">
                      <X className="h-3 w-3" aria-hidden="true" />
                      Reject
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-[var(--elms-text-muted)]">
                      <MessageSquare className="h-3 w-3" aria-hidden="true" />
                      Request info
                    </span>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--elms-border)] bg-[var(--elms-bg-alt)] p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[var(--elms-text)]">Engineering Overlap Check</span>
                    <span className="font-semibold text-[var(--elms-navy)]">1 of 6 out</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--elms-text-muted)]">
                    No conflicting team absences on Dec 22 – 24.
                  </p>
                </div>
              </div>
            </PreviewFrame>
          </div>
        </RevealOnScroll>
      </div>
    </section>
  );
}
