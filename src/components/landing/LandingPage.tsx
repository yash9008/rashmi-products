"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Columns2,
  FlaskConical,
  HandCoins,
  MessageCircle,
  Moon,
  PackageCheck,
  Printer,
  Smartphone,
  Sun,
  WifiOff,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useTheme } from "@/components/ThemeProvider";
import {
  PreOrderCardDemo,
  StatementsCardDemo,
} from "@/components/stageshow/demos/FeatureBentoDemos";
import { RojmelHeroDemo } from "@/components/stageshow/demos/RojmelHeroDemo";
import { UdhariDevicePairDemo } from "@/components/stageshow/demos/UdhariDevicePairDemo";

const NAV_LINKS = [
  { href: "#cashbook", label: "Cashbook" },
  { href: "#udhari", label: "Udhari" },
  { href: "#preorders", label: "Pre-Orders" },
  { href: "#statements", label: "Statements" },
];

const SECONDARY_LINK_CLASS =
  "inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-5 text-sm font-medium text-body-ink transition-colors hover:bg-surface-warm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const PRIMARY_LINK_CLASS =
  "inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const UDHARI_POINTS = [
  {
    icon: Smartphone,
    title: "One khata across devices",
    body: "Log a payment on your Mac; the balance is already there on iPhone and Android.",
  },
  {
    icon: MessageCircle,
    title: "Marathi WhatsApp bills",
    body: "Send a ready bill in one tap, with the pending amount and greeting already filled in.",
  },
  {
    icon: HandCoins,
    title: "Part-payments and advances",
    body: "Every rupee settles against the right order, so the balance left is never a guess.",
  },
];

const OPS_HIGHLIGHTS = [
  {
    icon: Columns2,
    title: "Two-column जमा / खर्च",
    body: "Income on the left, expenses on the right — cash and UPI are logged inline and never mixed.",
  },
  {
    icon: WifiOff,
    title: "Offline-ready PWA",
    body: "Install on Android or desktop; entries save locally and queue smoothly until the network returns.",
  },
  {
    icon: Printer,
    title: "Print-ready A4 handoff",
    body: "Day audits and monthly statements print light on A4 with room for a counter signature.",
  },
];

export function LandingPage() {
  const { isDark, toggleTheme } = useTheme();
  const stageTheme = isDark ? "dark" : "light";

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Sticky top bar */}
      <header className="sticky top-0 z-40 border-b border-border bg-card">
        <div className="mx-auto flex h-14 w-full max-w-[1240px] items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            href="/landing"
            aria-label="Rashmi Products — landing home"
            className="flex min-w-0 shrink-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <BrandLogo className="size-7 rounded-[6px]" />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-foreground">
                Rashmi Products
              </span>
              <span className="truncate text-[11px] text-muted-foreground">
                Daily Cashbook
              </span>
            </span>
          </Link>

          <nav
            aria-label="Page sections"
            className="hidden items-center gap-0.5 md:flex"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-md px-2.5 py-1.5 text-[13px] font-normal text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-surface-warm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {isDark ? (
                <Sun size={16} strokeWidth={1.6} />
              ) : (
                <Moon size={16} strokeWidth={1.6} />
              )}
            </button>
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Open App
              <ArrowRight size={14} strokeWidth={1.6} />
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero: Cashbook */}
        <section id="cashbook" className="scroll-mt-20">
          <div className="mx-auto grid w-full max-w-[1240px] items-center gap-10 px-4 pt-10 pb-12 sm:px-6 sm:pt-12 lg:pt-14 lg:pb-16 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)] xl:gap-6">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-primary"
                />
                Daily Cashbook
              </span>

              <h1 className="mt-5 text-balance text-[34px] leading-[1.08] font-semibold tracking-[-0.03em] text-foreground sm:text-[42px] xl:text-[48px]">
                Your paper cashbook, built for evening speed.
              </h1>

              <p className="mt-4 max-w-[440px] text-[15px] leading-relaxed text-muted-foreground">
                Keep cash and UPI separate in one two-column{" "}
                <span className="marathi-cue text-foreground">जमा / खर्च</span>{" "}
                ledger, track shop udhari and festival pre-orders, and know your
                closing cash before the shutter comes down.
              </p>

              <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  href="/"
                  className={`${PRIMARY_LINK_CLASS} w-full sm:w-auto`}
                >
                  Open Live App
                  <ArrowRight size={15} strokeWidth={1.6} />
                </Link>
                <Link
                  href="/"
                  className={`${SECONDARY_LINK_CLASS} w-full sm:w-auto`}
                >
                  <FlaskConical
                    size={15}
                    strokeWidth={1.6}
                    className="text-muted-foreground"
                  />
                  Try Demo (PIN 0000)
                </Link>
              </div>

              <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span>Offline-ready PWA</span>
                <span aria-hidden="true">·</span>
                <span>Mac, iPhone &amp; Android</span>
                <span aria-hidden="true">·</span>
                <span>Sample data in demo mode</span>
              </p>
            </div>

            <div className="min-w-0">
              <RojmelHeroDemo theme={stageTheme} />
            </div>
          </div>
        </section>

        {/* Cross-device Udhari */}
        <section
          id="udhari"
          className="scroll-mt-20 border-t border-border bg-surface-warm"
        >
          <div className="mx-auto grid w-full max-w-[1240px] items-center gap-10 px-4 py-14 sm:px-6 lg:py-16 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)] xl:gap-12">
            <div className="min-w-0 xl:order-1">
              <UdhariDevicePairDemo theme={stageTheme} />
            </div>

            <div className="min-w-0 xl:order-2">
              <p className="text-[11px] font-semibold tracking-[0.12em] text-udhari uppercase">
                Udhari Khata
              </p>
              <h2 className="mt-3 text-balance text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] text-foreground sm:text-[32px]">
                Udhari that follows the shop, not a notebook.
              </h2>
              <p className="mt-3 text-[14.5px] leading-relaxed text-muted-foreground">
                See every shop&apos;s pending balance, record a part-payment in
                seconds, and send a Marathi bill on WhatsApp from the same
                statement.
              </p>

              <ul className="mt-6 flex flex-col gap-4">
                {UDHARI_POINTS.map((point) => {
                  const Icon = point.icon;
                  return (
                    <li key={point.title} className="flex items-start gap-3">
                      <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
                        <Icon size={16} strokeWidth={1.6} />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-[13.5px] font-medium text-foreground">
                          {point.title}
                        </h3>
                        <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                          {point.body}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </section>

        {/* Feature bento */}
        <section className="mx-auto w-full max-w-[1000px] px-4 py-14 sm:px-6 lg:py-20">
          <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.12em] text-primary uppercase">
                Beyond the cashbook
              </p>
              <h2 className="mt-2 text-balance text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] text-foreground sm:text-[32px]">
                One cashbook. Every counter job.
              </h2>
            </div>
            <p className="max-w-[320px] text-[13px] leading-relaxed text-muted-foreground">
              Festival pre-orders and monthly statements read from the same
              ledger you already update all day.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <article
              id="preorders"
              className="flex scroll-mt-20 flex-col overflow-hidden rounded-xl border border-border bg-card"
            >
              <div className="p-5 pb-4 sm:p-6 sm:pb-4">
                <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                  <PackageCheck
                    size={14}
                    strokeWidth={1.6}
                    className="text-udhari"
                  />
                  Pre-Orders
                </div>
                <h3 className="mt-2.5 text-[20px] leading-tight font-semibold tracking-[-0.02em] text-foreground">
                  Festival orders, ready before the rush.
                </h3>
                <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                  Track Gudi Padwa and Diwali packets against advances, mark
                  them{" "}
                  <span className="font-medium text-foreground">Ready</span>{" "}
                  when boxed, and keep pickup day obvious.
                </p>
              </div>
              <div className="mt-auto">
                <PreOrderCardDemo theme={stageTheme} />
              </div>
            </article>

            <article
              id="statements"
              className="flex scroll-mt-20 flex-col overflow-hidden rounded-xl border border-border bg-background"
            >
              <div className="p-5 pb-4 sm:p-6 sm:pb-4">
                <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
                  <BarChart3
                    size={14}
                    strokeWidth={1.6}
                    className="text-income"
                  />
                  Statements
                </div>
                <h3 className="mt-2.5 text-[20px] leading-tight font-semibold tracking-[-0.02em] text-foreground">
                  Know the month&apos;s profit without opening a ledger.
                </h3>
                <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                  Monthly profit, shop vs direct split, and cash in box — ready
                  for a print-ready A4 handoff.
                </p>
              </div>
              <div className="mt-auto">
                <StatementsCardDemo theme={stageTheme} />
              </div>
            </article>
          </div>
        </section>

        {/* Compact operational highlights */}
        <section className="mx-auto w-full max-w-[980px] px-4 pb-14 sm:px-6 lg:pb-20">
          <div className="grid gap-6 border-t border-border pt-8 sm:grid-cols-3">
            {OPS_HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title}>
                  <span className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
                    <Icon size={18} strokeWidth={1.6} />
                  </span>
                  <h3 className="mt-3 text-[14px] font-medium text-foreground">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                    {item.body}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Footer CTA */}
        <section className="mx-auto w-full max-w-[1240px] px-4 pb-10 sm:px-6">
          <div className="flex flex-col gap-6 rounded-2xl bg-sidebar p-6 text-sidebar-foreground sm:p-9 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <BrandLogo className="size-9 rounded-lg shadow-[0_1px_2px_rgba(0,0,0,0.28)]" />
                <h2 className="text-balance text-xl leading-tight font-semibold tracking-[-0.02em] text-white sm:text-2xl">
                  Close today&apos;s cashbook with confidence.
                </h2>
              </div>
              <p className="mt-3 max-w-[460px] text-[13.5px] leading-relaxed text-[#94A3B8]">
                Open the live app, or explore the sample shop with demo PIN{" "}
                <span className="font-medium text-white">0000</span>.
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <Link
                href="/"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Open Live App
                <ArrowRight size={15} strokeWidth={1.6} />
              </Link>
              <Link
                href="/"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <FlaskConical size={15} strokeWidth={1.6} />
                Try Demo (PIN 0000)
              </Link>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 pt-6 text-[11.5px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <p>Rashmi Products · Daily Cashbook</p>
            <p>Local-first ledger for neighbourhood sweets shops.</p>
          </div>
        </section>
      </main>
    </div>
  );
}

export default LandingPage;
