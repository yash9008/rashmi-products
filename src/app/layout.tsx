import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Devanagari } from "next/font/google";
import { ServiceWorkerRegistrar } from "@/components/ServiceWorkerRegistrar";
import { ThemeProvider } from "@/components/ThemeProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const notoDevanagari = Noto_Sans_Devanagari({
  variable: "--font-devanagari",
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Rashmi Products — Daily Cash Tally",
  description:
    "Two-column daily cashbook (जमा / खर्च) with opening-to-closing cash reconciliation and multi-day trip handoff summary.",
  applicationName: "Rashmi Products",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Rashmi",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icons/favicon-32.png?v=3", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png?v=3", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png?v=3", sizes: "512x512", type: "image/png" },
      { url: "/icons/logo.svg?v=3", type: "image/svg+xml" },
    ],
    shortcut: "/icons/favicon-32.png?v=3",
    apple: [
      {
        url: "/icons/apple-touch-icon.png?v=3",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f5f1" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0d0f" },
  ],
};

// Runs synchronously while the browser parses <head>, before any content is
// painted, so a stored Dark Mode preference never flashes light on reload.
// Also keeps the active <meta name="theme-color"> in sync with the saved
// theme so the iOS standalone status bar matches the workspace immediately.
const themeInitScript = `(function(){var t=null;try{t=localStorage.getItem("rashmi-theme")}catch(e){}var dark=t==="dark";var color=dark?"#0c0d0f":"#f6f5f1";document.documentElement.classList.toggle("dark",dark);document.documentElement.style.colorScheme=dark?"dark":"light";var metas=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<metas.length;i++){metas[i].setAttribute("content",color)}if(metas.length===0){var m=document.createElement("meta");m.setAttribute("name","theme-color");m.setAttribute("content",color);document.head.appendChild(m)}})()`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${notoDevanagari.variable} h-full`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <TooltipProvider delay={200}>
          <ThemeProvider>
            {children}
            <ServiceWorkerRegistrar />
          </ThemeProvider>
        </TooltipProvider>
      </body>
    </html>
  );
}
