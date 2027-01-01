"use client";

import posthog from "posthog-js";
import { getUtmForAnalytics } from "./utm";

let pending: (() => void)[] = [];
let initializing: Promise<void> | undefined;
let enabled: boolean | undefined;
let currentId: string | undefined;

function run(action: () => void) {
  if (typeof window === "undefined" || enabled === false) return;
  if (enabled === undefined) {
    if (pending.length < 80) pending.push(action);
    return;
  }
  try {
    action();
  } catch {
    /* Analytics must never interrupt the app. */
  }
}

export function initializeAnalytics() {
  if (initializing) return initializing;
  initializing = (async () => {
    try {
      const api = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
      const response = await fetch(api + "/onboarding/analytics-config", {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      const data = await response.json();
      const token = data.payload?.token ?? data.token;
      if (!response.ok || !token) return;
      posthog.init(token, {
        api_host: "https://us.i.posthog.com",
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        before_send(event) {
          if (!event) return null;
          for (const key of [
            "$current_url",
            "$referrer",
            "$initial_current_url",
            "$initial_referrer",
          ]) {
            const value = event.properties[key];
            if (typeof value === "string")
              event.properties[key] = value.split(/[?#]/)[0];
          }
          return event;
        },
      });
      enabled = true;
    } catch {
      /* Optional analytics configuration. */
    } finally {
      enabled ??= false;
      pending.splice(0).forEach(run);
    }
  })();
  return initializing;
}

export function trackEvent(name: string, props?: Record<string, unknown>) {
  run(() => posthog.capture(name, { app: "frontend", ...props }));
}

export function identifyUser(user: {
  id?: string;
  email?: string;
  name?: string;
}) {
  if (!user.id) return;
  const id = String(user.id);
  run(() => {
    if (currentId === id) return;
    if (currentId) posthog.reset();
    posthog.identify(id, { app: "frontend", ...getUtmForAnalytics() });
    currentId = id;
  });
}

export function resetIdentity() {
  run(() => {
    if (currentId || posthog.get_property("$user_state") === "identified")
      posthog.reset();
    currentId = undefined;
  });
}
