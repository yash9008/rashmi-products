"use client";

import * as React from "react";
import { AlertCircle, BookOpen, Lock, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTheme } from "@/components/ThemeProvider";
import { submitBusinessPin } from "@/lib/sync-client";

interface PinGateProps {
  misconfigured?: boolean;
  onUnlocked: () => void;
}

export function PinGate({ misconfigured = false, onUnlocked }: PinGateProps) {
  const { isDark, toggleTheme } = useTheme();
  const [pin, setPin] = React.useState("");
  const [deviceLabel, setDeviceLabel] = React.useState("Web Browser");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const pinInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!misconfigured) {
      pinInputRef.current?.focus();
    }
  }, [misconfigured]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (misconfigured || submitting) return;
    const trimmed = pin.trim();
    if (!trimmed) {
      setError("Enter your business PIN");
      pinInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    const result = await submitBusinessPin(trimmed, deviceLabel);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error);
      setPin("");
      requestAnimationFrame(() => pinInputRef.current?.focus());
      return;
    }

    onUnlocked();
  };

  return (
    <div
      className="relative flex min-h-[100dvh] items-center justify-center bg-background text-foreground"
      style={{
        paddingTop: "calc(2.5rem + env(safe-area-inset-top, 0px))",
        paddingBottom: "calc(2.5rem + env(safe-area-inset-bottom, 0px))",
        paddingLeft: "max(1rem, env(safe-area-inset-left, 0px))",
        paddingRight: "max(1rem, env(safe-area-inset-right, 0px))",
      }}
    >
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        className="absolute right-4 inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-surface-warm hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        style={{
          top: "calc(1rem + env(safe-area-inset-top, 0px))",
          right: "calc(1rem + env(safe-area-inset-right, 0px))",
        }}
      >
        <Moon className="size-4 dark:hidden" strokeWidth={1.6} />
        <Sun className="hidden size-4 dark:block" strokeWidth={1.6} />
      </button>
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-[0_10px_30px_rgba(15,23,42,0.08)]">
        <div className="flex items-center gap-3 pb-5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(15,23,42,0.2)]">
            <BookOpen className="size-4" />
          </div>
          <div className="flex min-w-0 flex-col leading-tight">
            <h1 className="text-[15px] font-semibold tracking-tight text-foreground">
              Rashmi Products
            </h1>
            <p className="text-xs font-medium text-muted-foreground">
              Daily Cash Tally
            </p>
          </div>
        </div>

        {misconfigured ? (
          <div className="flex flex-col gap-3 rounded-lg border border-expense/30 bg-expense-soft/60 p-3.5 text-xs text-foreground">
            <div className="flex items-center gap-2 font-semibold text-expense">
              <AlertCircle className="size-4 shrink-0" />
              <span>Business PIN not configured</span>
            </div>
            <p className="leading-relaxed text-body-ink">
              Set <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">APP_PIN</code> in your Vercel environment variables before using cloud sync in production.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="business-pin-input"
                className="flex items-center gap-1.5 text-xs font-medium text-body-ink"
              >
                <Lock className="size-3.5 text-muted-foreground" />
                <span>Business PIN</span>
              </label>
              <Input
                ref={pinInputRef}
                id="business-pin-input"
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                placeholder="Enter PIN"
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (error) setError(null);
                }}
                disabled={submitting}
                className="h-10 bg-card text-sm tracking-[0.2em] placeholder:tracking-normal"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="device-label-input"
                className="text-xs font-medium text-muted-foreground"
              >
                Device label (optional)
              </label>
              <Input
                id="device-label-input"
                type="text"
                maxLength={40}
                placeholder="e.g. MacBook, Yash iPhone"
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                disabled={submitting}
                className="h-9 bg-card text-xs"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-expense/30 bg-expense-soft/60 px-3 py-2 text-xs font-medium text-expense"
              >
                <AlertCircle className="size-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Button
              type="submit"
              disabled={submitting}
              className="h-10 w-full text-xs font-semibold"
            >
              {submitting ? "Unlocking…" : "Unlock Ledger"}
            </Button>

            <p className="text-center text-[11px] text-muted-foreground">
              Stays signed in on this device for 90 days.
            </p>
            <p className="border-t border-border pt-3 text-center text-[11px] text-muted-foreground">
              Demo mode: enter <span className="font-semibold text-foreground">0000</span>{" "}
              for sample data — the live ledger is never touched.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
