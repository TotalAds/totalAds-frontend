"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuthContext } from "@/context/AuthContext";
import { isAuthFreePath } from "@/utils/auth/publicPaths";

// Keep protected pages unmounted while verification is pending.
export const OnboardingProtectionWrapper: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const router = useRouter();
  const pathname = usePathname();
  const { state } = useAuthContext();
  const protectedPage = !isAuthFreePath(pathname);
  const pendingVerification =
    protectedPage && state.isAuthenticated && !state.user?.emailVerified;

  const pendingSetup = pathname.startsWith("/email/") && protectedPage &&
    state.user?.emailVerified && !state.user.onboardingCompleted && !state.user.onboardingSkipped;
  const needsLogin = !state.isAuthenticated && protectedPage &&
    (pathname.startsWith("/email/") || pathname === "/onboarding");

  useEffect(() => {
    if (pendingVerification && !state.isLoading) {
      router.replace("/verify-email");
    } else if (!state.isLoading && (pendingSetup || needsLogin)) {
      router.replace(needsLogin ? "/login" : "/onboarding");
    }
  }, [pendingVerification, pendingSetup, needsLogin, state.isLoading, router]);

  if (pendingVerification || pendingSetup || needsLogin || (protectedPage && state.isLoading && !state.user)) {
    return (
      <div className="min-h-screen bg-bg-100 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-main mx-auto mb-4"></div>
          <h3 className="text-xl font-semibold text-text-100 mb-2">
            Loading...
          </h3>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

export default OnboardingProtectionWrapper;
