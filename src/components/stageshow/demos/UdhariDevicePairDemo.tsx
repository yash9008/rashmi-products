"use client";

import {
  BarChart3,
  BookOpen,
  HandCoins,
  MessageCircle,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import {
  Avatar,
  Badge,
  Bar,
  Button,
  LockScreen,
  Notification,
  Phone,
  Stage,
  Text,
  WALLPAPER,
  Window,
} from "../kit";
import "./udhari-device-pair.css";

type LookTheme = "light" | "dark";

const NAV: { label: string; icon: typeof BookOpen; active?: boolean }[] = [
  { label: "Cashbook", icon: BookOpen },
  { label: "Udhari", icon: HandCoins, active: true },
  { label: "Statements", icon: BarChart3 },
];

const ROWS: { date: number; particulars: number; left: number }[] = [
  { date: 28, particulars: 86, left: 34 },
  { date: 32, particulars: 70, left: 30 },
  { date: 26, particulars: 92, left: 36 },
  { date: 30, particulars: 64, left: 32 },
  { date: 24, particulars: 80, left: 28 },
];

function UdhariSidebar() {
  return (
    <div className="udp-side">
      <div className="udp-brand-row">
        <BrandLogo className="udp-brand-logo" />
        <span className="udp-brand-name">Rashmi Products</span>
      </div>
      <nav className="udp-nav">
        {NAV.map((item) => {
          const Glyph = item.icon;
          return (
            <span
              key={item.label}
              className="udp-nav-item"
              data-active={item.active || undefined}
            >
              <Glyph size={13} strokeWidth={1.6} className="udp-nav-icon" />
              <span>{item.label}</span>
            </span>
          );
        })}
      </nav>
    </div>
  );
}

export function UdhariDevicePairDemo({ theme = "light" }: { theme?: LookTheme }) {
  return (
    <div className="look-rashmi">
      <Stage
        width={680}
        height={400}
        compact={{ below: 640, width: 358, height: 400 }}
        theme={theme}
        className="udp"
      >
        {() => (
          <>
            <Window
              sidebar={<UdhariSidebar />}
              sidebarWidth={120}
              title="Udhari Khata"
              className="udp-window"
            >
              <div className="udp-main">
                <div className="udp-content">
                  <div className="udp-customer">
                    <div className="udp-customer-who">
                      <Avatar
                        name="Suruchi Sweets"
                        tone="accent"
                        size={26}
                        className="udp-avatar"
                      />
                      <Text className="udp-customer-name">
                        Suruchi Sweets
                      </Text>
                    </div>
                    <Badge tone="warning" dot>
                      Pending
                    </Badge>
                  </div>

                  <div className="udp-balance">
                    <span className="udp-balance-label">Balance due</span>
                    <div className="udp-balance-figure">
                      <span className="udp-rupee">₹</span>
                      <span className="udp-amount">4,850</span>
                    </div>
                  </div>

                  <div className="udp-actions">
                    <Button variant="primary" size="medium">
                      Record Payment
                    </Button>
                    <Button
                      variant="secondary"
                      size="medium"
                      icon={<MessageCircle size={12} strokeWidth={1.6} />}
                    >
                      WhatsApp Bill
                    </Button>
                  </div>
                </div>

                <div className="udp-rows" aria-hidden>
                  <div className="udp-row udp-row--head">
                    <Bar w={30} h={5} tone={2} />
                    <Bar w={64} h={5} tone={2} />
                    <Bar w={28} h={5} tone={2} style={{ marginLeft: "auto" }} />
                  </div>
                  {ROWS.map((row, i) => (
                    <div key={i} className="udp-row">
                      <Bar w={row.date} h={5} tone={2} />
                      <Bar w={row.particulars} h={5} tone={3} />
                      <Bar
                        w={row.left}
                        h={5}
                        tone={2}
                        style={{ marginLeft: "auto" }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </Window>

            <Phone
              width={236}
              frame="pro"
              dark
              wallpaper={WALLPAPER}
              className="udp-phone"
            >
              <LockScreen size="satellite" stack="top">
                <Notification
                  icon={<BrandLogo className="udp-notif-icon" />}
                  title="WhatsApp · Rashmi Products"
                  body="नमस्कार सुरुची स्वीट्स जी 🙏 · बाकी ₹4,850"
                />
              </LockScreen>
            </Phone>
          </>
        )}
      </Stage>
    </div>
  );
}

export default UdhariDevicePairDemo;
