"use client";

import * as React from "react";
import { cn } from "cn";

interface ThumbMetrics {
  x: number;
  w: number;
  top: number;
  bottom: number;
  radius: string;
}

/**
 * Measures the active element inside a horizontal segmented track and exposes
 * GPU-composited `translate3d` CSS variables for a single sliding pill thumb.
 *
 * - Skips animation on first measurement (never slides from `0px` on mount).
 * - Uses `ResizeObserver` so responsive width changes keep the pill aligned.
 * - Falls back cleanly via `ready === false` so SSR & initial paint render the
 *   button's own active background without any flash.
 */
export function useSlidingThumb(
  containerRef: React.RefObject<HTMLElement | null>,
  activeKey: string | number | null | undefined,
  activeSelector = '[aria-pressed="true"], [aria-selected="true"]'
) {
  const [metrics, setMetrics] = React.useState<ThumbMetrics | null>(null);
  const [shouldAnimate, setShouldAnimate] = React.useState(false);
  const hasMeasuredRef = React.useRef(false);

  const measure = React.useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(activeSelector);
    if (!activeEl) {
      setMetrics(null);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    if (containerRect.width === 0 || activeRect.width === 0) return;

    const x = Math.round((activeRect.left - containerRect.left) * 10) / 10;
    const w = Math.round(activeRect.width * 10) / 10;
    const top = Math.round((activeRect.top - containerRect.top) * 10) / 10;
    const bottom =
      Math.round((containerRect.bottom - activeRect.bottom) * 10) / 10;
    const radius = window.getComputedStyle(activeEl).borderRadius || "6px";

    if (hasMeasuredRef.current) {
      setShouldAnimate(true);
    } else {
      hasMeasuredRef.current = true;
      setShouldAnimate(false);
    }

    setMetrics((prev) => {
      if (
        prev &&
        prev.x === x &&
        prev.w === w &&
        prev.top === top &&
        prev.bottom === bottom &&
        prev.radius === radius
      ) {
        return prev;
      }
      return { x, w, top, bottom, radius };
    });
  }, [containerRef, activeSelector]);

  React.useLayoutEffect(() => {
    measure();
  }, [measure, activeKey]);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      measure();
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [containerRef, measure]);

  const style = React.useMemo<React.CSSProperties>(() => {
    if (!metrics) return {};
    return {
      "--thumb-x": `${metrics.x}px`,
      "--thumb-w": `${metrics.w}px`,
      "--thumb-top": `${metrics.top}px`,
      "--thumb-bottom": `${metrics.bottom}px`,
      "--thumb-radius": metrics.radius,
    } as React.CSSProperties;
  }, [metrics]);

  return {
    ready: metrics !== null,
    animate: shouldAnimate,
    style,
  };
}

import { ToggleGroup } from "@/components/ui/toggle-group";

/**
 * Drop-in active pill thumb rendered behind segmented items (`z-10`).
 * Automatically hidden in `@media print` and instant under reduced motion.
 */
export function SlidingThumb({
  ready,
  animate,
  style,
  className,
}: {
  ready: boolean;
  animate: boolean;
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-slot="sliding-thumb"
      data-ready={ready ? "true" : "false"}
      data-animate={animate ? "true" : "false"}
      style={style}
      className={cn("motion-segmented-thumb", className)}
    />
  );
}

/**
 * Base UI `ToggleGroup` wrapper with a GPU-composited sliding active thumb.
 * Safe to drop into any horizontal single-select toggle without changing
 * item markup, keyboard nav, or `aria-pressed` semantics.
 */
export function SlidingToggleGroup({
  value,
  className,
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroup>) {
  const trackRef = React.useRef<HTMLDivElement>(null);
  const activeKey = Array.isArray(value) ? value[value.length - 1] : undefined;
  const thumb = useSlidingThumb(trackRef, activeKey);

  return (
    <ToggleGroup
      ref={trackRef}
      value={value}
      data-thumb-ready={thumb.ready ? "true" : "false"}
      className={cn("motion-segmented-track relative", className)}
      {...props}
    >
      <SlidingThumb {...thumb} />
      {children}
    </ToggleGroup>
  );
}
