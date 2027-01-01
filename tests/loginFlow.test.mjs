import test from "node:test";
import assert from "node:assert/strict";
import {resolvePostAuthPath} from "../utils/auth/productIntent.ts";

for (const redirect of ["", "/email/dashboard", "/email/campaigns"]) {
  test("OTP and setup precede " + (redirect || "default login"), () => {
    const path = (emailVerified, onboardingCompleted) =>
      resolvePostAuthPath(new URLSearchParams({redirect}), "leadsnipper", {emailVerified,onboardingCompleted}).split("?")[0];
    assert.equal(path(false,false), "/verify-email");
    assert.equal(path(false,true), "/verify-email");
    assert.equal(path(true,false), "/onboarding");
    assert.equal(path(true,true), redirect || "/email/dashboard");
  });
}
