"use client";

import {
  BarChart3,
  BookOpen,
  HandCoins,
  PackageCheck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import {
  Badge,
  Bar,
  Button,
  Collapse,
  Count,
  Field,
  Stage,
  Text,
  Window,
  type Act,
} from "../kit";
import "./rojmel-hero.css";

type LookTheme = "light" | "dark";

type HeroState = {
  /** Anand Sweets quick-pick selected, composer focused */
  picked: boolean;
  /** Text typed into the item / note field */
  typed: string;
  /** The new income row is open in the ledger */
  added: boolean;
  /** Closing cash rolls from ₹14,250 to ₹15,450 */
  closingCash: number;
  /** Green +₹1,200 delta badge beside the cash figure */
  delta: boolean;
};

const INITIAL: HeroState = {
  picked: false,
  typed: "",
  added: false,
  closingCash: 14250,
  delta: false,
};

// The payoff beat: row landed, cash box updated, delta visible.
const POSTER: HeroState = {
  picked: false,
  typed: "",
  added: true,
  closingCash: 15450,
  delta: true,
};

const REST = {
  wide: { x: 704, y: 18 },
  compact: { x: 332, y: 6 },
} as const;

const ITEM_TEXT = "20 pkt Puranpoli";

// Aim each click inside the target but clear of the words it changes
const CHIP_AT = { at: "chip-anand", x: 0.9, y: 0.72 } as const;
const FIELD_AT = { at: "items-field", x: 0.82, y: 0.55 } as const;
const ADD_AT = { at: "add-jama", x: 0.9, y: 0.68 } as const;

async function script(a: Act<HeroState>) {
  const rest = a.layout === "compact" ? REST.compact : REST.wide;
  await a.wait(700);

  // Pick the shop from the quick-pick rail; the item field takes focus.
  await a.move(CHIP_AT);
  await a.wait(260);
  await a.click(CHIP_AT);
  await a.set({ picked: true });
  await a.wait(480);

  // Type the order into the composer.
  await a.move(FIELD_AT);
  await a.wait(220);
  await a.click(FIELD_AT);
  await a.wait(200);
  await a.type("typed", ITEM_TEXT, { interval: 55 });
  await a.wait(500);

  // File the entry: row opens above the filler and the cash box rolls up.
  await a.move(ADD_AT);
  await a.wait(280);
  await a.click(ADD_AT);
  await a.set({
    picked: false,
    typed: "",
    added: true,
    closingCash: 15450,
    delta: true,
  });
  await a.wait(3700);

  // Reverse stagger back to the opening picture: badge, row, total, composer.
  await a.set({ delta: false });
  await a.wait(140);
  await a.set({ added: false });
  await a.wait(560);
  await a.set({ closingCash: 14250 });
  await a.wait(780);
  await a.set({ picked: false, typed: "" });
  await a.move(rest);
  await a.wait(460);
  await a.set(INITIAL);
}

const NAV: { label: string; icon: LucideIcon; active?: boolean }[] = [
  { label: "Cashbook", icon: BookOpen, active: true },
  { label: "Udhari", icon: HandCoins },
  { label: "Pre-Orders", icon: PackageCheck },
  { label: "Statements", icon: BarChart3 },
];

function SidebarRail({ compact }: { compact: boolean }) {
  return (
    <div className={`rjh-side ${compact ? "rjh-side--compact" : ""}`}>
      <div className="rjh-brand-row">
        <BrandLogo className="rjh-brand-logo" />
        <span className="rjh-brand-name">Rashmi Products</span>
      </div>
      <nav className="rjh-nav">
        {NAV.map((item) => {
          const Glyph = item.icon;
          return (
            <span
              key={item.label}
              className="rjh-nav-item"
              data-active={item.active || undefined}
            >
              <Glyph size={14} strokeWidth={1.6} className="rjh-nav-icon" />
              <span className="rjh-nav-label">{item.label}</span>
            </span>
          );
        })}
      </nav>
    </div>
  );
}

function FillerRow({ widths, seed }: { widths: [number, number, number]; seed: number }) {
  return (
    <div className="rjh-row rjh-row--filler" data-seed={seed}>
      <div className="rjh-row-main">
        <Bar w={widths[0]} h={6} tone={3} />
        <Bar w={widths[1]} h={4} tone={1} />
      </div>
      <Bar w={widths[2]} h={6} tone={2} />
    </div>
  );
}

export function RojmelHeroDemo({ theme = "light" }: { theme?: LookTheme }) {
  return (
    <div className="look-rashmi">
      <Stage<HeroState>
        width={740}
        height={410}
        compact={{ below: 640, width: 358, height: 340 }}
        initial={INITIAL}
        poster={POSTER}
        script={script}
        cursor={{ at: REST, idle: false }}
        theme={theme}
        fidelity="standard"
        play="loop"
        className="rjh"
      >
        {(s, _rect, layout) => {
          const compact = layout === "compact";
          return (
            <>
              <Window
                sidebar={<SidebarRail compact={compact} />}
                sidebarWidth={compact ? 44 : 150}
                title="Daily Cashbook"
                className="rjh-window"
              >
                <div className="rjh-main">
                  <div className="rjh-ledger">
                    {/* जमा — the focal income column */}
                    <section className="rjh-col rjh-col--income">
                      <header className="rjh-col-head">
                        <span className="rjh-col-title">
                          <span className="rjh-dot" data-tone="income" />
                          <span className="rjh-col-hi">जमा</span>
                          <span className="rjh-col-en">Income</span>
                        </span>
                        <Bar w={30} h={5} tone={2} />
                      </header>

                      <div className="rjh-composer">
                        <div className="rjh-chips">
                          <span
                            className="rjh-chip"
                            data-active={s.picked || undefined}
                            data-target="chip-anand"
                            data-cursor="pointer"
                          >
                            Anand Sweets
                          </span>
                          <span className="rjh-chip">Suruchi Sweets</span>
                        </div>
                        <div className="rjh-entry-row">
                          <Field
                            className="rjh-field"
                            value={s.typed}
                            placeholder="Item or note"
                            focused={s.picked && !s.added}
                            box={{
                              "data-target": "items-field",
                              "data-cursor": "ibeam",
                            }}
                          />
                          <Button
                            variant="primary"
                            size="medium"
                            className="rjh-add-btn"
                            data-target="add-jama"
                          >
                            Add जमा
                          </Button>
                        </div>
                      </div>

                      <div className="rjh-rows">
                        <div className="rjh-row">
                          <div className="rjh-row-main">
                            <span className="rjh-party">Hanuman Corner</span>
                            <Bar w={44} h={4} tone={2} />
                          </div>
                          <span className="rjh-amt">₹1,650</span>
                        </div>

                        <Collapse open={s.added} className="rjh-collapse">
                          <div className="rjh-row rjh-row--new">
                            <div className="rjh-row-main">
                              <span className="rjh-party">Anand Sweets</span>
                              <span className="rjh-sub">{ITEM_TEXT}</span>
                            </div>
                            <span className="rjh-amt rjh-amt--credit">
                              +₹1,200
                            </span>
                          </div>
                        </Collapse>

                        <FillerRow widths={[74, 42, 36]} seed={0} />
                        <FillerRow widths={[58, 48, 42]} seed={1} />
                        <FillerRow widths={[80, 36, 32]} seed={2} />
                      </div>
                    </section>

                    {/* खर्च — quiet expense column, right edge runs off stage */}
                    <section className="rjh-col rjh-col--expense" aria-hidden>
                      <header className="rjh-col-head">
                        <span className="rjh-col-title">
                          <span className="rjh-dot" data-tone="expense" />
                          <span className="rjh-col-hi">खर्च</span>
                          <span className="rjh-col-en">Expenses</span>
                        </span>
                        <Bar w={30} h={5} tone={2} />
                      </header>
                      <div className="rjh-composer">
                        <div className="rjh-chips">
                          <Bar w={54} h={20} r={10} tone={2} />
                          <Bar w={64} h={20} r={10} tone={1} />
                        </div>
                        <div className="rjh-entry-row">
                          <span className="rjh-fake-field">
                            <Bar w={72} h={5} tone={2} />
                          </span>
                        </div>
                      </div>
                      <div className="rjh-rows">
                        <FillerRow widths={[62, 38, 34]} seed={3} />
                        <FillerRow widths={[78, 44, 40]} seed={4} />
                        <FillerRow widths={[56, 46, 30]} seed={5} />
                        <FillerRow widths={[70, 34, 38]} seed={6} />
                        <FillerRow widths={[60, 42, 32]} seed={7} />
                      </div>
                    </section>
                  </div>
                </div>
              </Window>

              {/* Cash Box satellite straddling the lower-left window / sidebar edge */}
              <aside className="rjh-satellite">
                <div className="rjh-sat-head">
                  <span className="rjh-sat-icon">
                    <Wallet size={13} strokeWidth={1.6} />
                  </span>
                  <Text className="rjh-sat-title">Cash Box</Text>
                  <Badge
                    tone="success"
                    className="rjh-delta"
                    data-show={s.delta || undefined}
                  >
                    +₹1,200
                  </Badge>
                </div>
                <span className="rjh-sat-label">Closing cash</span>
                <div className="rjh-sat-figure">
                  <span className="rjh-rupee">₹</span>
                  <Count
                    className="rjh-count"
                    value={s.closingCash}
                    format={(n) => Math.round(n).toLocaleString("en-IN")}
                    duration={700}
                    stagger={42}
                  />
                </div>
              </aside>
            </>
          );
        }}
      </Stage>
    </div>
  );
}

export default RojmelHeroDemo;
