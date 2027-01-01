"use client";
import { PostalAddressGate } from "@/components/campaigns/PostalAddressGate";
import { usePathname, useSearchParams } from "next/navigation";
import posthog from "posthog-js";
import React, { useEffect } from "react";
import { Toaster } from "react-hot-toast";

import OnboardingProtectionWrapper from "@/components/layout/OnboardingProtectionWrapper";
import { AuthProvider, useAuthContext } from "@/context/AuthContext";
import { WorkspaceProvider } from "@/context/WorkspaceContext";
import { ThemeProvider } from "@/context/ThemeContext";
import {
  identifyUser,
  resetIdentity,
  trackEvent,
  initializeAnalytics,
} from "@/utils/analytics/track";
import { getUtmForAnalytics, initUtmTracking } from "@/utils/analytics/utm";
import { PostHogProvider } from "@posthog/react";

const PageViewTracker = () => {
  const pathname = usePathname();
  const last = React.useRef("");
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    trackEvent("$pageview", {
      $current_url: window.location.origin + pathname,
    });
  }, [pathname]);
  return null;
};

const UtmInitializer: React.FC = () => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  useEffect(() => {
    if (typeof window === "undefined") return;
    initUtmTracking();
    void initializeAnalytics().then(() => {
      if (posthog.__loaded) posthog.register(getUtmForAnalytics());
    });
  }, [pathname, searchParams]);
  return null;
};

const AuthIdentify: React.FC = () => {
  const { state } = useAuthContext();
  const { isAuthenticated, user } = state;
  useEffect(() => {
    if (state.isLoading) return;
    if (isAuthenticated && user) {
      identifyUser({
        id: (user as any).id,
        email: user.email,
        name: user.name,
      });
    } else {
      resetIdentity();
    }
  }, [isAuthenticated, user, state.isLoading]);
  return null;
};

const Provider = ({ children }: { children: React.ReactNode }) => {
  return (
    <PostHogProvider client={posthog}>
      <ThemeProvider>
        <AuthProvider>
          <WorkspaceProvider>
            <PostalAddressGate />
            <UtmInitializer />
            <AuthIdentify />
            <PageViewTracker />
            <OnboardingProtectionWrapper>
              {children}
            </OnboardingProtectionWrapper>
            <Toaster
              position="top-right"
              toastOptions={{
                duration: 4000,
                style: {
                  background: "#ffffff",
                  color: "#1e293b",
                  border: "1px solid #e2e8f0",
                  boxShadow:
                    "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)",
                },
                success: {
                  iconTheme: {
                    primary: "#22c55e",
                    secondary: "#fff",
                  },
                },
                error: {
                  iconTheme: {
                    primary: "#ef4444",
                    secondary: "#fff",
                  },
                },
              }}
            />
          </WorkspaceProvider>
        </AuthProvider>
      </ThemeProvider>
    </PostHogProvider>
  );
};

export default Provider;
