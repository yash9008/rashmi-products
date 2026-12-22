"use client";

import type { CSSProperties } from "react";
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  HandCoins,
  PackageCheck,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import {
  Badge,
  Bar,
  Chart,
  Stage,
  Text,
  Window,
} from "../kit";
import "./feature-bento.css";

type LookTheme = "light" | "dark";

const PROFIT: number[] = [18, 21, 20, 25, 24, 29, 27, 32, 31, 36, 34, 41];

const PREORDER_ROWS: [number, number, number][] = [
  [88, 52, 38],
  [74, 46, 44],
  [92, 58, 34],
];

function PreOrderSidebar() {
  return (
    <div className="rpo-side">
      <BrandLogo className="rpo-brand-logo" />
      <nav className="rpo-nav" aria-hidden>
        <span className="rpo-nav-item">
          <BookOpen size={13} strokeWidth={1.6} />
        </span>
        <span className="rpo-nav-item">
          <HandCoins size={13} strokeWidth={1.6} />
        </span>
        <span className="rpo-nav-item" data-active>
          <PackageCheck size={13} strokeWidth={1.6} />
        </span>
        <span className="rpo-nav-item">
          <BarChart3 size={13} strokeWidth={1.6} />
        </span>
      </nav>
    </div>
  );
}

/** Bento tile: pinned-bottom-bleed Pre-Orders window + Advance satellite. */
export function PreOrderCardDemo({ theme = "light" }: { theme?: LookTheme }) {
  return (
    <div className="look-rashmi">
      <Stage
        width={460}
        height={300}
        compact={{ below: 460, width: 358, height: 300 }}
        theme={theme}
        fill
        className="rpo"
      >
        {() => (
          <>
            <Window
              sidebar={<PreOrderSidebar />}
              sidebarWidth={84}
              title="Pre-Orders"
              className="rpo-window"
            >
              <div className="rpo-main">
                <div className="rpo-order">
                  <div className="rpo-order-top">
                    <span className="rpo-order-icon">
                      <CalendarDays size={13} strokeWidth={1.6} />
                    </span>
                    <Bar w={52} h={5} tone={2} />
                    <Badge tone="success" dot className="rpo-status">
                      Ready
                    </Badge>
                  </div>
                  <Text className="rpo-order-title" wrap>
                    Gudi Padwa · 140 pkt Puranpoli
                  </Text>
                  <div className="rpo-order-meta">
                    <Bar w={96} h={5} tone={1} />
                    <Bar w={40} h={5} tone={1} />
                  </div>
                </div>

                <div className="rpo-list" aria-hidden>
                  {PREORDER_ROWS.map(([name, sub, amount], i) => (
                    <div key={i} className="rpo-row">
                      <Bar w={18} h={18} r={5} tone={2} />
                      <div className="rpo-row-main">
                        <Bar w={name} h={5} tone={3} />
                        <Bar w={sub} h={4} tone={1} />
                      </div>
                      <Bar
                        w={amount}
                        h={5}
                        tone={2}
                        style={{ marginLeft: "auto" }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </Window>

            {/* Satellite straddling the window's right edge over filler rows */}
            <aside className="rpo-advance">
              <span className="rpo-advance-dot" />
              <span className="rpo-advance-label">Advance</span>
              <span className="rpo-advance-value">₹3,500</span>
            </aside>
          </>
        )}
      </Stage>
    </div>
  );
}

/** Bento tile: pinned-bottom-bleed Statement sheet with sparkline + channel split. */
export function StatementsCardDemo({ theme = "light" }: { theme?: LookTheme }) {
  return (
    <div className="look-rashmi">
      <Stage
        width={460}
        height={300}
        compact={{ below: 460, width: 358, height: 300 }}
        theme={theme}
        fill
        className="rbs"
      >
        {(_s, _rect, layout) => {
          const compact = layout === "compact";
          return (
            <div className="rbs-sheet">
              <header className="rbs-head">
                <div className="rbs-heading">
                  <BarChart3 size={13} strokeWidth={1.6} />
                  <Text className="rbs-title">Monthly Statement</Text>
                </div>
                <span className="rbs-period">December</span>
              </header>

              <div className="rbs-body">
                <span className="rbs-label">Monthly Profit</span>
                <div className="rbs-figure">
                  <span className="rbs-rupee">₹</span>
                  <span className="rbs-total">48,620</span>
                </div>

                <Chart
                  data={PROFIT}
                  width={compact ? 298 : 336}
                  height={compact ? 56 : 66}
                  area
                  dot
                  className="rbs-chart"
                  style={{ "--ss-accent": "var(--ss-success)" } as CSSProperties}
                />

                <div className="rbs-split">
                  <span className="rbs-split-cell">
                    <span className="rbs-split-label">Shops</span>
                    <span className="rbs-split-value">₹39,400</span>
                  </span>
                  <span className="rbs-dot">·</span>
                  <span className="rbs-split-cell">
                    <span className="rbs-split-label">Direct</span>
                    <span className="rbs-split-value">₹9,220</span>
                  </span>
                </div>

                <div className="rbs-filler" aria-hidden>
                  {[
                    [96, 40, 64],
                    [72, 48, 52],
                    [88, 36, 70],
                  ].map(([a, b, c], i) => (
                    <div key={i} className="rbs-filler-row">
                      <Bar w={a} h={6} tone={2} />
                      <Bar w={b} h={6} tone={1} />
                      <Bar w={c} h={6} tone={2} style={{ marginLeft: "auto" }} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        }}
      </Stage>
    </div>
  );
}
