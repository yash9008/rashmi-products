import type { Metadata } from "next";
import "@/components/stageshow/rashmi-look.css";
import { LandingPage } from "@/components/landing/LandingPage";

export const metadata: Metadata = {
  title: "Rashmi Products — Daily Cashbook & Ledger",
  description:
    "A two-column daily cashbook (जमा / खर्च) for Indian sweets shops: keep Cash and UPI separate, track Udhari khata and festival pre-orders across Mac, iPhone and Android, and print A4 statements.",
};

export default function LandingRoute() {
  return <LandingPage />;
}
