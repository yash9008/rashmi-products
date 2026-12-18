"use client";

import * as React from "react";

/**
 * Registers the production-only PWA service worker.
 * Development keeps no active worker so hot reload and API debugging stay
 * predictable; registration failure is non-fatal and never blocks the app.
 */
export function ServiceWorkerRegistrar() {
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    let cancelled = false;
    const register = () => {
      if (cancelled) return;
      void navigator.serviceWorker.register("/sw.js").catch(() => {
        // The ledger remains fully usable without service-worker support.
      });
    };

    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", register);
    };
  }, []);

  return null;
}
