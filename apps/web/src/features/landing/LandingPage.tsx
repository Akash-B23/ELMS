import React, { Suspense, lazy } from 'react';
import { Header } from './Header';
import { Hero } from './Hero';
import { ValueStrip } from './ValueStrip';
import { Features } from './Features';
import { HowItWorks } from './HowItWorks';
import { Roles } from './Roles';

const ProductPreview = lazy(() =>
  import('./ProductPreview').then((mod) => ({ default: mod.ProductPreview })),
);
const Security = lazy(() => import('./Security').then((mod) => ({ default: mod.Security })));
const Faq = lazy(() => import('./Faq').then((mod) => ({ default: mod.Faq })));
const CtaBand = lazy(() => import('./CtaBand').then((mod) => ({ default: mod.CtaBand })));
const Footer = lazy(() => import('./Footer').then((mod) => ({ default: mod.Footer })));

function SectionFallback({ minHeightClass, altBg = false }: { minHeightClass: string; altBg?: boolean }) {
  return <div aria-hidden="true" className={`${minHeightClass} ${altBg ? 'bg-[var(--elms-bg-alt)]' : 'bg-white'}`} />;
}

export function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-[var(--elms-text)]">
      <Header />
      <main id="main-content">
        <Hero />
        <ValueStrip />
        <Features />
        <HowItWorks />
        <Roles />
        <Suspense fallback={<SectionFallback minHeightClass="min-h-[420px]" />}>
          <ProductPreview />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeightClass="min-h-[380px]" altBg />}>
          <Security />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeightClass="min-h-[420px]" />}>
          <Faq />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeightClass="min-h-[220px]" />}>
          <CtaBand />
        </Suspense>
      </main>
      <Suspense fallback={<SectionFallback minHeightClass="min-h-[220px]" />}>
        <Footer />
      </Suspense>
    </div>
  );
}
