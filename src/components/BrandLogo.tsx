import * as React from "react";
import { cn } from "cn";

interface BrandLogoProps {
  className?: string;
  "aria-hidden"?: boolean;
}

/**
 * Rashmi Products — Rupee-R Monogram brand mark.
 * Matches the PWA icons and Android adaptive launcher icon.
 */
export function BrandLogo({
  className,
  "aria-hidden": ariaHidden = true,
}: BrandLogoProps) {
  const uid = React.useId().replace(/:/g, "");
  const bgId = `rp-bg-${uid}`;
  const goldId = `rp-gold-${uid}`;

  return (
    <svg
      viewBox="0 0 108 108"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={ariaHidden}
      className={cn("shrink-0 overflow-hidden", className)}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>
        <linearGradient id={goldId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <rect width="108" height="108" fill={`url(#${bgId})`} />
      <path
        d="M33 28 L33 82"
        stroke="#FFFFFF"
        strokeWidth="10.2"
        strokeLinecap="round"
      />
      <path
        d="M29 28 L60 28 C70 28 76 34 76 42.5 C76 51 70 57 60 57 L33 57"
        stroke="#FFFFFF"
        strokeWidth="10.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M29 42.5 L64 42.5"
        stroke="#FFFFFF"
        strokeWidth="7.2"
        strokeLinecap="round"
      />
      <path
        d="M50 57 L75 82"
        stroke={`url(#${goldId})`}
        strokeWidth="10.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
