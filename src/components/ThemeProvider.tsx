"use client";

import * as React from "react";
import { Toaster } from "@/components/ui/sonner";

export type Theme = "light" | "dark";

const STORAGE_KEY = "rashmi-theme";
const THEME_EVENT = "rashmi-theme-change";
const THEME_COLOR_LIGHT = "#f6f5f1";
const THEME_COLOR_DARK = "#0c0d0f";

interface ThemeContextValue {
  theme: Theme;
  isDark: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

// useLayoutEffect warns during SSR; the alias keeps hydration no-flash on the
// client while rendering quietly on the server.
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark";
}

// Session fallback for browsers where localStorage writes throw (private
// browsing / blocked storage): the toggle still works until reload.
let sessionTheme: Theme | null = null;

function readStoredTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (isTheme(stored)) return stored;
  } catch {
    /* localStorage unavailable — fall through to the default */
  }
  return "light";
}

function getSnapshot(): Theme {
  return sessionTheme ?? readStoredTheme();
}

function getServerSnapshot(): Theme {
  return "light";
}

function persistTheme(theme: Theme) {
  sessionTheme = theme;
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* keep the in-memory value for this session */
  }
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;

  // Keep every <meta name="theme-color"> (the server emits light/dark media
  // variants) in sync with the active theme so iOS standalone status bar
  // updates immediately when toggling Light/Dark.
  const color = theme === "dark" ? THEME_COLOR_DARK : THEME_COLOR_LIGHT;
  const themeColorMetas = document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]'
  );
  if (themeColorMetas.length > 0) {
    themeColorMetas.forEach((meta) => {
      meta.setAttribute("content", color);
    });
  } else {
    const meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("content", color);
    document.head.appendChild(meta);
  }
}

function subscribe(onStoreChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    // Another tab changed the theme: drop our in-memory copy, re-read and
    // repaint the document before React re-renders.
    sessionTheme = null;
    applyTheme(readStoredTheme());
    onStoreChange();
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(THEME_EVENT, onStoreChange);

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(THEME_EVENT, onStoreChange);
  };
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Server renders "light" and hydration reuses that snapshot, so markup
  // always matches. The inline <head> script in layout.tsx has already
  // applied the stored theme to <html> before paint (zero flash), and the
  // store re-renders with the real value right after hydration.
  const theme = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );
  const isDark = theme === "dark";

  // Re-apply straight from storage (not from React state, which still holds
  // the server snapshot on the first commit) so Dark Mode survives the
  // hydration commit and React StrictMode's dev remount. No-op in production
  // after the inline script has run.
  useIsomorphicLayoutEffect(() => {
    applyTheme(getSnapshot());
  }, []);

  const setTheme = React.useCallback((next: Theme) => {
    persistTheme(next);
    applyTheme(next);
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const toggleTheme = React.useCallback(() => {
    setTheme(getSnapshot() === "dark" ? "light" : "dark");
  }, [setTheme]);

  const value = React.useMemo<ThemeContextValue>(
    () => ({ theme, isDark, setTheme, toggleTheme }),
    [theme, isDark, setTheme, toggleTheme]
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
      <Toaster
        theme={theme}
        position="bottom-right"
        mobileOffset={{
          bottom: "calc(4.75rem + env(safe-area-inset-bottom, 0px))",
          left: "16px",
          right: "16px",
        }}
        richColors
      />
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = React.useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
