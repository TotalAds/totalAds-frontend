export const ONBOARDING_EXIT_KEY = "leadsnipper:onboarding-exited";

export type AgencyGoal = "" | "agency" | "clients" | "recruitment" | "monitor";

export type OnboardingStepKey = "agency" | "goal" | "market" | "mailbox";

export interface AgencyOnboardingProgress {
  company: string;
  services: string[];
  website: string;
  teamSize: string;
  goal: AgencyGoal;
  markets: string[];
  timezone: string;
  step: number;
  stepKey?: OnboardingStepKey | string;
  completedSteps: number[];
  skippedSteps: number[];
  dismissed?: boolean;
  exited?: boolean;
  campaignId?: string;
  templateId?: string;
  clientWorkspaceId?: number;
}

export interface AgencyOnboardingChecklist {
  agencyProfile: boolean;
  mailboxConnected: boolean;
  prospectsImported: boolean;
  campaignCreated: boolean;
  campaignLaunched: boolean;
  firstReplyReceived: boolean;
  onboardingCompleted: boolean;
}

export const EMPTY_ONBOARDING: AgencyOnboardingProgress = {
  company: "",
  services: [],
  website: "",
  teamSize: "",
  goal: "",
  markets: [],
  timezone: "",
  step: 0,
  stepKey: "agency",
  completedSteps: [],
  skippedSteps: [],
};

export const AGENCY_SERVICES = [
  "Web development",
  "App development",
  "SEO",
  "Digital marketing",
  "Cold email marketing",
  "LinkedIn marketing",
  "IT staffing",
  "Recruitment",
  "Design and creative",
  "Video production",
  "Freelancer",
  "Other",
] as const;

export const GOAL_CARDS: {
  id: Exclude<AgencyGoal, "">;
  title: string;
  body: string;
}[] = [
  {
    id: "agency",
    title: "Get new clients for my agency",
    body: "We'll keep setup focused on finding and contacting the right companies.",
  },
  {
    id: "clients",
    title: "Run outreach for my clients",
    body: "You can add client workspaces later from Team & Workspaces.",
  },
  {
    id: "recruitment",
    title: "Find employers or candidates",
    body: "We'll keep the first setup ready for hiring conversations.",
  },
  {
    id: "monitor",
    title: "Monitor my sending infrastructure",
    body: "Connect a mailbox now or later. Campaigns are optional.",
  },
];

export const MARKET_CARDS = [
  { name: "United States", timezone: "America/New_York", hint: "Eastern Time is a common starting point." },
  { name: "United Kingdom", timezone: "Europe/London", hint: "UK business hours." },
  { name: "UAE", timezone: "Asia/Dubai", hint: "Gulf Standard Time." },
  { name: "Europe", timezone: "Europe/Paris", hint: "Central European Time. Change this if your list is elsewhere." },
] as const;

export const MARKET_CHIPS = [
  { name: "India", timezone: "Asia/Kolkata" },
  { name: "Canada", timezone: "America/Toronto" },
  { name: "Australia", timezone: "Australia/Sydney" },
  { name: "Other", timezone: "UTC" },
] as const;

export const ALL_STEPS: { key: OnboardingStepKey; label: string }[] = [
  { key: "agency", label: "Your agency" },
  { key: "goal", label: "Your goal" },
  { key: "market", label: "Target market" },
  { key: "mailbox", label: "Connect email" },
];

const LEGACY_STEP_MAP: Record<string, OnboardingStepKey> = {
  agency: "agency",
  goal: "goal",
  workspace: "goal",
  market: "market",
  mailbox: "mailbox",
  health: "mailbox",
  prospects: "mailbox",
  campaign: "mailbox",
  review: "mailbox",
};

export function visibleSteps(_goal?: AgencyGoal) {
  return ALL_STEPS;
}

export function stepIndex(key: string) {
  const mapped = LEGACY_STEP_MAP[key] || "agency";
  return ALL_STEPS.findIndex((step) => step.key === mapped);
}

export function nextStepKey(current: string): OnboardingStepKey {
  const index = stepIndex(current);
  return ALL_STEPS[Math.min(index + 1, ALL_STEPS.length - 1)]?.key ?? "mailbox";
}

export function previousStepKey(current: string): OnboardingStepKey {
  const index = stepIndex(current);
  return ALL_STEPS[Math.max(index - 1, 0)]?.key ?? "agency";
}

export function migrateOnboardingProgress(
  raw: Partial<AgencyOnboardingProgress> | null | undefined,
): AgencyOnboardingProgress {
  const merged = { ...EMPTY_ONBOARDING, ...(raw || {}) };
  const mapped = LEGACY_STEP_MAP[String(merged.stepKey || "")] || ALL_STEPS[merged.step]?.key || "agency";
  merged.stepKey = mapped;
  merged.step = stepIndex(mapped);
  merged.completedSteps = (merged.completedSteps || [])
    .map((step) => (typeof step === "number" ? Math.min(step, ALL_STEPS.length - 1) : 0))
    .filter((step, index, list) => list.indexOf(step) === index);
  merged.skippedSteps = (merged.skippedSteps || [])
    .map((step) => (typeof step === "number" ? Math.min(step, ALL_STEPS.length - 1) : 0))
    .filter((step, index, list) => list.indexOf(step) === index);
  return merged;
}

export function markOnboardingExited() {
  if (typeof window === "undefined") return;
  localStorage.setItem(ONBOARDING_EXIT_KEY, "1");
}

export function clearOnboardingExited() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ONBOARDING_EXIT_KEY);
}

export function hasOnboardingExited() {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(ONBOARDING_EXIT_KEY) === "1";
}

export function progressWasExited(progress: unknown) {
  if (!progress) return false;
  if (typeof progress === "string") {
    try {
      return Boolean(JSON.parse(progress)?.exited);
    } catch {
      return false;
    }
  }
  return Boolean((progress as { exited?: boolean }).exited);
}
