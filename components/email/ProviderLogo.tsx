"use client";

import { cn } from "@/lib/utils";

type ProviderKey =
  | "google"
  | "gmail"
  | "microsoft"
  | "outlook"
  | "zoho"
  | "yahoo"
  | "apple_icloud"
  | "proton"
  | "fastmail"
  | "smtp"
  | "other_smtp"
  | "ses"
  | "unknown"
  | "security_gateway"
  | string;

const LABELS: Record<string, string> = {
  google: "Google",
  gmail: "Gmail",
  microsoft: "Microsoft",
  outlook: "Outlook",
  zoho: "Zoho",
  yahoo: "Yahoo",
  apple_icloud: "iCloud",
  proton: "Proton",
  fastmail: "Fastmail",
  smtp: "SMTP",
  other_smtp: "SMTP",
  ses: "SES",
  unknown: "Unknown",
  security_gateway: "Gateway",
};

const LOGO_SRC: Record<string, string> = {
  gmail: "/providers/gmail.svg",
  google: "/providers/google.svg",
  outlook: "/providers/outlook.svg",
  microsoft: "/providers/outlook.svg",
  zoho: "/providers/zoho.svg",
  yahoo: "/providers/yahoo.png",
  apple_icloud: "/providers/icloud.png",
  proton: "/providers/proton.png",
  fastmail: "/providers/fastmail.png",
  ses: "/providers/ses.png",
};

function normalizeProvider(provider?: string | null): string {
  const value = (provider || "unknown").toLowerCase().trim();
  if (value === "other_smtp") return "smtp";
  if (value === "icloud") return "apple_icloud";
  return value;
}

function isPersonalGoogleAddress(email?: string | null): boolean {
  const value = (email || "").toLowerCase();
  return value.endsWith("@gmail.com") || value.endsWith("@googlemail.com");
}

export function resolveProviderLogoKey(provider?: string | null, email?: string | null): string {
  const key = normalizeProvider(provider);
  if (key === "gmail" || key === "google") {
    if (isPersonalGoogleAddress(email)) return "gmail";
    if (key === "gmail" && !email) return "gmail";
    return "google";
  }
  if (key === "outlook" || key === "microsoft") return "outlook";
  return key;
}

function SmtpMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#6D28D9" />
      <path fill="#fff" d="M5.5 8.2 12 4.8l6.5 3.4v7.6L12 19.2l-6.5-3.4V8.2zm2 1.1v5.4L12 17l4.5-2.3V9.3L12 7 7.5 9.3z" />
    </svg>
  );
}

function UnknownMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="5" fill="#64748B" />
      <path fill="#fff" d="M11 16.5h2v2h-2v-2zm1-11c2.2 0 4 1.5 4 3.6 0 1.7-1 2.6-2.1 3.3-.8.5-1.1.9-1.1 1.6v.5h-2v-.7c0-1.3.7-2.1 1.9-2.9.9-.6 1.3-1.1 1.3-1.8 0-.8-.7-1.4-1.8-1.4-1.2 0-1.9.7-2 1.8H8.1C8.3 7.1 9.7 5.5 12 5.5z" />
    </svg>
  );
}

export function providerLabel(provider?: string | null): string {
  const raw = (provider || "unknown").toLowerCase();
  return LABELS[raw] || LABELS[normalizeProvider(raw)] || raw;
}

export function ProviderLogo({
  provider,
  email,
  className,
  size = "md",
  showLabel = false,
  labelClassName,
}: {
  provider?: string | null;
  email?: string | null;
  className?: string;
  size?: "sm" | "md" | "lg";
  showLabel?: boolean;
  labelClassName?: string;
}) {
  const key = resolveProviderLogoKey(provider, email);
  const px = size === "sm" ? "h-4 w-4" : size === "lg" ? "h-7 w-7" : "h-5 w-5";
  const src = LOGO_SRC[key];
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      {src ? (
        // Official brand marks are served from /public/providers.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" draggable={false} className={cn(px, "shrink-0 object-contain")} />
      ) : key === "smtp" ? (
        <SmtpMark className={cn(px, "shrink-0")} />
      ) : (
        <UnknownMark className={cn(px, "shrink-0")} />
      )}
      {showLabel ? (
        <span className={cn("text-xs text-slate-700", labelClassName)}>
          {providerLabel(provider)}
        </span>
      ) : null}
    </span>
  );
}

export type { ProviderKey };
