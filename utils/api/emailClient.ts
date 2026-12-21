/**
 * Email Service API Client
 * Handles all email service API calls (domains, campaigns, analytics, credits)
 */

import axios, { AxiosError } from "axios";

import {
  forceLogoutAccountInactive,
  isAccountInactiveError,
} from "../auth/accountInactive";
import { isCurrentPathAuthFree } from "../auth/publicPaths";
import { refreshAccessToken } from "../auth/refreshAccessToken";
import { tokenStorage } from "../auth/tokenStorage";
import { getActiveWorkspaceId } from "../workspace/storage";

function redirectToLoginIfNeeded() {
  if (typeof window === "undefined") return;
  if (isCurrentPathAuthFree()) return;
  window.location.href = "/login";
}

/** Readable message from email-service axios errors (checks `message` and `error` on response body). */
export function getEmailServiceErrorMessage(
  error: unknown,
  fallback: string,
): string {
  const ax = error as {
    response?: { data?: { message?: string; error?: string } };
    message?: string;
  };
  const d = ax.response?.data;
  const fromBody =
    (typeof d?.message === "string" && d.message.trim()) ||
    (typeof d?.error === "string" && d.error.trim());
  if (fromBody) return fromBody;
  if (typeof ax.message === "string" && ax.message.trim()) return ax.message;
  return fallback;
}

// API base URL for token refresh
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// Email service base URL
const EMAIL_SERVICE_URL =
  process.env.NEXT_PUBLIC_EMAIL_SERVICE_URL || "http://localhost:3001";

// Create axios instance for email service
const emailClient = axios.create({
  baseURL: EMAIL_SERVICE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
  timeout: 120000, // 120 second timeout
});

// CSRF token cache (valid for current session)
let csrfToken: string | null = null;
let csrfTokenFetchPromise: Promise<string | null> | null = null;

// Token refresh state management
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value?: any) => void;
  reject: (error?: any) => void;
}> = [];
let refreshAttempts = 0;
const MAX_REFRESH_ATTEMPTS = 3;

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error) {
      reject(error);
    } else {
      resolve(token);
    }
  });
  failedQueue = [];
};

const ensureCsrfToken = async (): Promise<string | null> => {
  try {
    if (csrfToken) return csrfToken;

    // Prevent multiple concurrent CSRF token fetches
    if (csrfTokenFetchPromise) {
      return csrfTokenFetchPromise;
    }

    // Fetch a fresh CSRF token using axios directly to avoid interceptor loop
    const accessToken = tokenStorage.getAccessToken();
    csrfTokenFetchPromise = axios
      .get(`${EMAIL_SERVICE_URL}/api/csrf-token`, {
        headers: accessToken
          ? { Authorization: `Bearer ${accessToken}` }
          : undefined,
        withCredentials: true,
      })
      .then((resp) => {
        csrfToken = resp.data?.data?.csrfToken || null;
        csrfTokenFetchPromise = null;
        return csrfToken;
      })
      .catch((e) => {
        csrfTokenFetchPromise = null;
        // If we can't get CSRF, we still proceed; server will reject unsafe methods
        console.warn("Failed to fetch CSRF token:", e.message);
        return null;
      });

    return csrfTokenFetchPromise;
  } catch (e) {
    // If we can't get CSRF, we still proceed; server will reject unsafe methods
    console.warn("CSRF token error:", e);
    return null;
  }
};

// Request interceptor to add auth headers and CSRF for unsafe methods
emailClient.interceptors.request.use(
  async (config) => {
    // Add access token to Authorization header if available
    const accessToken = tokenStorage.getAccessToken();
    if (accessToken) {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }

    const existingWorkspaceHeader =
      config.headers["X-Workspace-Id"] ?? config.headers["x-workspace-id"];
    if (!existingWorkspaceHeader) {
      const workspaceId = getActiveWorkspaceId();
      if (workspaceId) {
        config.headers["X-Workspace-Id"] = workspaceId;
      }
    }

    // Add CSRF token for state-changing requests
    const method = (config.method || "GET").toUpperCase();
    const needsCsrf = ["POST", "PUT", "PATCH", "DELETE"].includes(method);
    if (needsCsrf && !config.headers["X-CSRF-Token"]) {
      const token = await ensureCsrfToken();
      if (token) {
        config.headers["X-CSRF-Token"] = token;
      }
    }

    // Add request timestamp for debugging
    (config as any).metadata = { startTime: new Date() };

    return config;
  },
  (error) => {
    console.error("Email service request error:", error);
    return Promise.reject(error);
  },
);

// Response interceptor to handle token refresh and errors
emailClient.interceptors.response.use(
  (response) => {
    // Log successful requests in development
    if (process.env.NODE_ENV === "development") {
      const duration =
        new Date().getTime() -
        (response.config as any).metadata?.startTime?.getTime();
      console.log(
        `✅ Email Service: ${response.config.method?.toUpperCase()} ${
          response.config.url
        } - ${response.status} (${duration}ms)`,
      );
    }

    // Reset refresh attempts on successful response
    refreshAttempts = 0;

    return response;
  },
  async (error: AxiosError) => {
    const originalRequest = error.config as any;

    // Log errors in development
    if (process.env.NODE_ENV === "development") {
      const duration = (error.config as any)?.metadata?.startTime
        ? new Date().getTime() -
          (error.config as any).metadata.startTime.getTime()
        : 0;
      console.error(
        `❌ Email Service: ${error.config?.method?.toUpperCase()} ${
          error.config?.url
        } - ${error.response?.status || "Network Error"} (${duration}ms)`,
      );
    }

    // Handle 401 errors with token refresh
    const requestUrl = String(originalRequest?.url || "");
    const isPublicUnsubscribeRequest = requestUrl.includes(
      "/api/public/unsubscribe",
    );

    if (error.response?.status === 401 && isPublicUnsubscribeRequest) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && isCurrentPathAuthFree()) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      // Check if we've exceeded max refresh attempts
      if (refreshAttempts >= MAX_REFRESH_ATTEMPTS) {
        console.log(
          "Email service authentication failed. Redirecting to login...",
        );
        tokenStorage.removeTokens();
        redirectToLoginIfNeeded();
        return Promise.reject(
          new Error("Authentication failed. Please sign in again."),
        );
      }

      if (isRefreshing) {
        // If already refreshing, queue this request
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return emailClient(originalRequest);
          })
          .catch((err) => {
            return Promise.reject(err);
          });
      }

      originalRequest._retry = true;
      isRefreshing = true;
      refreshAttempts++;

      try {
        const accessToken = await refreshAccessToken();

        // Update the authorization header
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;

        // Reset refresh attempts on success
        refreshAttempts = 0;

        // Process the queue with the new token
        processQueue(null, accessToken);

        // Retry the original request
        return emailClient(originalRequest);
      } catch (refreshError) {
        // Refresh failed, clear tokens and redirect to login
        console.log("Email service token refresh failed:", refreshError);
        processQueue(refreshError, null);
        tokenStorage.removeTokens();

        console.log(
          "Email service token refresh failed, redirecting to login...",
        );
        redirectToLoginIfNeeded();

        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    // Handle 403 errors - forbidden / account suspended
    if (isAccountInactiveError(error)) {
      forceLogoutAccountInactive();
      return Promise.reject(
        new Error(
          (error.response?.data as { message?: string } | undefined)?.message ||
            "This account has been suspended. Contact support if you believe this is a mistake."
        )
      );
    }

    if (error.response?.status === 403) {
      console.log("Email service access forbidden");
      return Promise.reject(error);
    }

    return Promise.reject(error);
  },
);

// ============ DOMAINS API ============

export interface Domain {
  id: string;
  domain: string;
  verificationStatus: "verified" | "pending";
  dkimStatus: "verified" | "pending";
  createdAt: string;
  updatedAt: string;
}

export const getDomains = async (
  page: number = 1,
  limit: number = 10,
): Promise<{
  data: {
    domains: Domain[];
    pagination: { page: number; limit: number; total: number };
  };
}> => {
  try {
    const response = await emailClient.get("/api/domains", {
      params: { page, limit },
    });
    return response.data || { data: [], total: 0, page };
  } catch (error: any) {
    console.error("Failed to fetch domains:", error);
    throw error;
  }
};

export const getDomainById = async (domainId: string): Promise<Domain> => {
  try {
    const response = await emailClient.get(`/api/domains/${domainId}`);
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to fetch domain:", error);
    throw error;
  }
};

export const createDomain = async (domainData: {
  domain: string;
}): Promise<Domain> => {
  try {
    const response = await emailClient.post("/api/domains", domainData);
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to create domain:", error);
    throw error;
  }
};

export const verifyDomain = async (domainId: string): Promise<Domain> => {
  try {
    const response = await emailClient.post(
      `/api/domains/${domainId}/verify`,
      {},
    );
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to verify domain:", error);
    throw error;
  }
};

export const deleteDomain = async (domainId: string): Promise<void> => {
  try {
    await emailClient.delete(`/api/domains/${domainId}`);
  } catch (error: any) {
    console.error("Failed to delete domain:", error);
    throw error;
  }
};

// ============ CAMPAIGNS API ============

import type { CampaignScheduleConfig } from "@/lib/campaignSchedule";

export interface CampaignSenderRotationEntry {
  senderId: string;
  leadCount: number;
}

export interface CampaignSenderConfig {
  senderIds: string[];
  rotationDistribution?: CampaignSenderRotationEntry[];
  /** Required when multiple senders; must be one of senderIds. Cleared for single-sender. */
  replyToSenderId?: string;
}

export interface CampaignSequenceAttachmentRef {
  assetId: number;
  fileName?: string;
  mimeType?: string;
  size?: number;
}

export interface CampaignSequenceVariant {
  label?: string;
  subject: string;
  body: string;
  previewText?: string;
  bodyEditor?: "simple" | "html";
  useSpintax?: boolean;
  spintaxPackId?:
    | "general"
    | "saas"
    | "agency"
    | "ecommerce"
    | "recruitment"
    | "ai_ml"
    | "fintech"
    | "healthcare"
    | "real_estate";
  strictGrammarMode?: boolean;
  replyTo?: string;
  attachments?: CampaignSequenceAttachmentRef[];
}

export interface CampaignSequenceStep {
  subject: string;
  body: string;
  delayMinutes?: number;
  condition?: "always" | "if_not_opened" | "if_not_replied";
  variants?: CampaignSequenceVariant[];
  previewText?: string;
  /** Campaign builder UI mode; optional for older campaigns */
  bodyEditor?: "simple" | "html";
  useSpintax?: boolean;
  spintaxPackId?:
    | "general"
    | "saas"
    | "agency"
    | "ecommerce"
    | "recruitment"
    | "ai_ml"
    | "fintech"
    | "healthcare"
    | "real_estate";
  strictGrammarMode?: boolean;
  replyTo?: string;
}

export interface Campaign {
  id: string;
  name: string;
  subject?: string;
  status: string;
  domainId: string;
  senderId?: string;
  senderConfig?: CampaignSenderConfig | null;
  createdAt: string;
  updatedAt: string;
  sequence?: CampaignSequenceStep[];
  leadIds?: string[];
  description?: string;
  dailySendTime?: string;
  scheduleConfig?: CampaignScheduleConfig | null;
  campaignDailyLimitOverride?: number | null;
  openTrackingEnabled?: boolean;
  linkTrackingEnabled?: boolean;
  /** When true, every sequence step for a lead stays on the mailbox that sent the first email. */
  sameSenderSequenceEnabled?: boolean;
  /** When true, follow-ups reuse email 1's exact subject and thread to that message. */
  sameSubjectSequenceEnabled?: boolean;
  /** Visible words on the mandatory unsubscribe link. */
  unsubscribeLinkText?: string;
  /** Set after the owner confirms the unsubscribe link stays on every email. */
  unsubscribeFooterAcknowledgedAt?: string | null;
  minWaitMinutesOverride?: number | null;
  slowRampEnabledOverride?: boolean | null;
  replyTo?: string;
  attachment?: {
    s3Key: string;
    fileName: string;
    mimeType: string;
    size: number;
  } | null;
  reoonVerificationSummary?: {
    verificationJobFailed?: boolean;
    errorMessage?: string;
    requireLeadVerification?: boolean;
  };
  leadhubSyncConfig?: {
    enabled: boolean;
    source: "leadhub_autopilot";
    listIds?: string[];
    categoryIds?: string[];
    priorities?: Array<"hot" | "warm" | "cold" | "unknown">;
    minIntentScore?: number;
    minIcpScore?: number;
    enrichmentGate?:
      | "import_both"
      | "enriched_only"
      | "unenriched_only"
      | "auto_enrich";
    dailyIntakeCap?: number;
    trustLeadhubVerification?: boolean;
  } | null;
  isContinuous?: boolean;
  continuousSyncIntervalMinutes?: number;
  lastContinuousSourceSyncAt?: string | null;
  startedAt?: string | null;
  sheetSyncConfig?: {
    enabled: boolean;
    connectionId: number;
    spreadsheetId: string;
    spreadsheetName?: string;
    sheetName: string;
    sheetGid?: number;
    columnMap: {
      email: string;
      name?: string;
      [key: string]: string | undefined;
    };
    lastSyncedRow: number;
    lastSyncedAt?: string;
    oneShotImportedAt?: string;
  } | null;
  webhookIngestConfig?: {
    enabled: boolean;
    publicToken: string;
    secretHash?: string;
    createdAt: string;
    lastRotatedAt?: string;
  } | null;
  queuedForTodayCount?: number;
  scheduledForTomorrowCount?: number;
  deliverabilityPauseReason?: string | null;
  deliverabilityAcknowledgedAt?: string | null;
  totalLeads?: number;
  sentCount?: number;
  openCount?: number;
  clickCount?: number;
  bounceCount?: number;
  replyCount?: number;
  progressPercent?: number;
}

export const acknowledgeDeliverabilityPause = async (
  domainId: string,
  campaignId: string,
): Promise<{ acknowledgedAt: string }> => {
  const response = await emailClient.post(
    `/api/domains/${domainId}/campaigns/${campaignId}/deliverability-acknowledge`,
    { confirmed: true },
  );
  return response.data?.data || response.data;
};

export const getCampaigns = async (
  domainId: string,
  page: number = 1,
  limit: number = 10,
  status?: string,
): Promise<{ data: Campaign[]; total: number; page: number }> => {
  try {
    const response = await emailClient.get(
      `/api/domains/${domainId}/campaigns`,
      {
        params: { page, limit, ...(status && { status }) },
      },
    );
    return response.data || { data: [], total: 0, page };
  } catch (error: any) {
    console.error("Failed to fetch campaigns:", error);
    throw error;
  }
};

/** All campaigns for the user — optional domain filter (SES). */
export const getAllCampaigns = async (
  page: number = 1,
  limit: number = 10,
  options?: { status?: string; domainId?: string },
): Promise<{ data: Campaign[]; total: number; page: number }> => {
  try {
    const response = await emailClient.get(`/api/campaigns`, {
      params: {
        page,
        limit,
        ...(options?.status && { status: options.status }),
        ...(options?.domainId && { domainId: options.domainId }),
      },
    });
    return {
      data: response.data?.data || [],
      total: response.data?.total ?? 0,
      page: response.data?.page ?? page,
    };
  } catch (error: any) {
    console.error("Failed to fetch all campaigns:", error);
    throw error;
  }
};

export const getCampaignById = async (
  domainId: string,
  campaignId: string,
): Promise<Campaign> => {
  try {
    const response = await emailClient.get(
      `/api/domains/${domainId}/campaigns/${campaignId}`,
    );
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to fetch campaign:", error);
    throw error;
  }
};

export const createCampaign = async (
  domainId: string,
  campaignData: any,
): Promise<Campaign> => {
  try {
    const response = await emailClient.post(
      `/api/domains/${domainId}/campaigns`,
      campaignData,
    );
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to create campaign:", error);
    throw error;
  }
};

export const updateCampaign = async (
  domainId: string,
  campaignId: string,
  campaignData: any,
): Promise<Campaign> => {
  try {
    const response = await emailClient.put(
      `/api/domains/${domainId}/campaigns/${campaignId}`,
      campaignData,
    );
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to update campaign:", error);
    throw error;
  }
};

/** Partial update (sequence, daily send time, etc.) */
export type EspMatchingPayload = {
  inheritWorkspaceDefault?: boolean;
  mode?: "off" | "prioritize_matching" | "strict_matching";
  unknownRecipientPolicy?: "any_eligible" | "strict_unknown";
  rules?: Array<{
    senderFamily: string;
    recipientFamily: string;
    action: "allow" | "deny";
    enabled?: boolean;
    label?: string | null;
  }>;
};

export const getWorkspaceEspSettings = async () => {
  const response = await emailClient.get("/api/esp-matching/workspace");
  return response.data.data;
};

export const saveWorkspaceEspSettings = async (payload: EspMatchingPayload) => {
  const response = await emailClient.put("/api/esp-matching/workspace", payload);
  return response.data.data;
};

export const getCampaignEspSettings = async (campaignId: string) => {
  const response = await emailClient.get(`/api/esp-matching/campaigns/${campaignId}`);
  return response.data.data;
};

export type EspCoverageSender = {
  id: string;
  email: string;
  family: string;
  dailyCap: number;
};

export type EspCoveragePayload = {
  leadsByFamily: Record<string, number>;
  uniqueLeadsByFamily?: Record<string, number>;
  sendersByFamily: Record<string, number>;
  dailyCapacityByFamily?: Record<string, number>;
  senders?: EspCoverageSender[];
  confidentLeads: number;
  eligibleLeads: number;
  uncovered: string[];
  sequenceStepCount?: number;
  sameSenderSequenceEnabled?: boolean;
  campaignDailyLimit?: number | null;
};

export const getCampaignEspCoverage = async (
  campaignId: string
): Promise<EspCoveragePayload> => {
  const response = await emailClient.get(`/api/esp-matching/campaigns/${campaignId}/coverage`);
  return response.data.data;
};

export const getCampaignEspSummary = async (campaignId: string) => {
  const response = await emailClient.get(`/api/esp-matching/campaigns/${campaignId}/summary`);
  return response.data.data;
};

export const patchCampaign = async (
  domainId: string,
  campaignId: string,
  campaignData: Record<string, unknown>,
): Promise<Campaign> => {
  try {
    const response = await emailClient.patch(
      `/api/domains/${domainId}/campaigns/${campaignId}`,
      campaignData,
    );
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to patch campaign:", error);
    throw error;
  }
};

export const deleteCampaign = async (
  domainId: string,
  campaignId: string,
): Promise<void> => {
  try {
    await emailClient.delete(
      `/api/domains/${domainId}/campaigns/${campaignId}`,
    );
  } catch (error: any) {
    console.error("Failed to delete campaign:", error);
    throw error;
  }
};

export const duplicateCampaign = async (
  domainId: string,
  campaignId: string,
): Promise<Campaign> => {
  try {
    const response = await emailClient.post(
      `/api/domains/${domainId}/campaigns/${campaignId}/duplicate`,
      {},
    );
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to duplicate campaign:", error);
    throw error;
  }
};

export const startCampaign = async (
  domainId: string,
  campaignId: string,
  leadIds: string[],
): Promise<any> => {
  try {
    const response = await emailClient.post(
      `/api/domains/${domainId}/campaigns/${campaignId}/start`,
      { leadIds },
    );
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to start campaign:", error);
    throw error;
  }
};

/** Permanently stop a campaign: cancel remaining queue and set status to cancelled (no further sends). */
export const stopCampaign = async (
  domainId: string,
  campaignId: string,
): Promise<{ success?: boolean; message?: string; campaign?: unknown }> => {
  try {
    const response = await emailClient.post(
      `/api/domains/${domainId}/campaigns/${campaignId}/stop`,
      {},
    );
    return response.data?.data ?? response.data;
  } catch (error: unknown) {
    console.error("Failed to stop campaign:", error);
    throw error;
  }
};

/** Pause a running campaign (can be resumed later). */
export const pauseCampaign = async (
  domainId: string,
  campaignId: string,
): Promise<{ success?: boolean; message?: string; campaign?: unknown }> => {
  try {
    const response = await emailClient.post(
      `/api/domains/${domainId}/campaigns/${campaignId}/pause`,
      {},
    );
    return response.data?.data ?? response.data;
  } catch (error: unknown) {
    console.error("Failed to pause campaign:", error);
    throw error;
  }
};

export interface AddLeadsToCampaignResult {
  success: boolean;
  campaignId: string;
  previousLeadCount: number;
  newLeadsAdded: number;
  duplicatesSkipped: number;
  totalLeads: number;
  message: string;
}

/** Add leads to an existing campaign (merges with existing leadIds). */
export const addLeadsToCampaign = async (
  domainId: string,
  campaignId: string,
  leadIds: string[],
): Promise<AddLeadsToCampaignResult> => {
  const response = await emailClient.post(
    `/api/domains/${domainId}/campaigns/${campaignId}/add-leads`,
    { leadIds },
  );
  return response.data?.data || response.data;
};

export interface RemoveLeadsFromCampaignResult {
  success: boolean;
  campaignId: string;
  previousLeadCount: number;
  leadsRemoved: number;
  notInCampaign: number;
  totalLeads: number;
  message: string;
}

/** Remove leads from an existing campaign. */
export const removeLeadsFromCampaign = async (
  domainId: string,
  campaignId: string,
  leadIds: string[],
): Promise<RemoveLeadsFromCampaignResult> => {
  const response = await emailClient.post(
    `/api/domains/${domainId}/campaigns/${campaignId}/remove-leads`,
    { leadIds },
  );
  return response.data?.data || response.data;
};

export interface RemoveAllLeadsFromCampaignResult extends RemoveLeadsFromCampaignResult {
  batchesProcessed: number;
}

/** Remove every lead from a draft campaign (server processes in batches). */
export const removeAllLeadsFromCampaign = async (
  domainId: string,
  campaignId: string,
): Promise<RemoveAllLeadsFromCampaignResult> => {
  const response = await emailClient.post(
    `/api/domains/${domainId}/campaigns/${campaignId}/remove-all-leads`,
    {}, // empty body keeps Content-Type: application/json (axios drops it without a body)
  );
  return response.data?.data || response.data;
};

export interface CreateCampaignLeadsFromCsvResult {
  leadIds: string[];
  count: number;
  statistics?: {
    total: number;
    created: number;
    updated: number;
    skipped: number;
  };
  message?: string;
}

/** Create leads from CSV rows (used before add-leads in campaign flows). */
export const createCampaignLeadsFromCsv = async (
  domainId: string,
  payload: {
    csvData: Record<string, string>[];
    tagIds?: string[];
    categoryIds?: string[];
    listIds?: string[];
  },
): Promise<CreateCampaignLeadsFromCsvResult> => {
  const response = await emailClient.post(
    `/api/domains/${domainId}/campaigns/leads/create-from-csv`,
    payload,
  );
  return response.data?.data || response.data;
};

export interface LeadBatchItem {
  id: string;
  email: string;
}

/** Fetch multiple leads by id (email preview for campaign builder). */
export const getLeadsBatch = async (
  leadIds: string[],
): Promise<LeadBatchItem[]> => {
  if (leadIds.length === 0) return [];
  const response = await emailClient.post("/api/leads/batch-get", { leadIds });
  return response.data?.data?.leads || [];
};

/** Send / launch a campaign (from draft → sending). */
export const sendCampaign = async (
  domainId: string,
  campaignId: string,
  body?: { requireLeadVerification?: boolean },
): Promise<{ success?: boolean; message?: string; campaign?: unknown }> => {
  try {
    const response = await emailClient.post(
      `/api/domains/${domainId}/campaigns/${campaignId}/send`,
      body || {},
    );
    return response.data?.data ?? response.data;
  } catch (error: unknown) {
    console.error("Failed to send/launch campaign:", error);
    throw error;
  }
};

/** Restart a campaign (queues missing sequence steps for existing leads). */
export const restartCampaign = async (
  domainId: string,
  campaignId: string,
): Promise<{ success?: boolean; message?: string; queuedCount?: number; campaign?: unknown }> => {
  try {
    const response = await emailClient.post(
      `/api/domains/${domainId}/campaigns/${campaignId}/restart`,
      {},
    );
    return response.data?.data ?? response.data;
  } catch (error: unknown) {
    console.error("Failed to restart campaign:", error);
    throw error;
  }
};

export interface SendTestEmailPayload {
  testEmail: string;
  variables?: Record<string, string>;
  senderId?: string;
  templateSubject?: string;
  templateBody?: string;
  templatePreviewText?: string;
  unsubscribeLinkText?: string;
  templateAttachment?: {
    s3Key: string;
    fileName: string;
    mimeType: string;
  };
  templateAttachments?: CampaignSequenceAttachmentRef[];
}

/** Send a one-off test email using the draft template + sample merge values. */
export const sendTestEmail = async (
  domainId: string,
  campaignId: string,
  payload: SendTestEmailPayload,
): Promise<{ success?: boolean; message?: string; messageId?: string }> => {
  try {
    const response = await emailClient.post(
      `/api/domains/${domainId}/campaigns/${campaignId}/test-email`,
      payload,
    );
    return response.data?.data ?? response.data;
  } catch (error: unknown) {
    console.error("Failed to send test email:", error);
    throw error;
  }
};

// ============ ANALYTICS API ============

export interface Analytics {
  sent: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
}

export interface AnalyticsTopCampaign {
  id: string;
  name: string;
  openCount: number;
  clickCount: number;
  sentCount: number;
}

export interface AnalyticsSummary {
  summary: {
    totalCampaigns: number;
    activeCampaigns: number;
    completedCampaigns: number;
    totalLeads: number;
    totalSent: number;
    totalOpened: number;
    totalClicked: number;
    totalBounced: number;
    totalFailed: number;
    totalComplained: number;
  };
  rates: {
    openRate: number;
    clickRate: number;
    bounceRate: number;
    complaintRate: number;
  };
  topCampaigns: AnalyticsTopCampaign[];
}

export const EMPTY_ANALYTICS_SUMMARY: AnalyticsSummary = {
  summary: {
    totalCampaigns: 0,
    activeCampaigns: 0,
    completedCampaigns: 0,
    totalLeads: 0,
    totalSent: 0,
    totalOpened: 0,
    totalClicked: 0,
    totalBounced: 0,
    totalFailed: 0,
    totalComplained: 0,
  },
  rates: {
    openRate: 0,
    clickRate: 0,
    bounceRate: 0,
    complaintRate: 0,
  },
  topCampaigns: [],
};

export function normalizeAnalyticsSummary(raw: unknown): AnalyticsSummary {
  if (!raw || typeof raw !== "object") {
    return EMPTY_ANALYTICS_SUMMARY;
  }

  const data = raw as Record<string, unknown>;

  if (data.summary && typeof data.summary === "object") {
    const summary = data.summary as Record<string, unknown>;
    const rates = (data.rates as Record<string, unknown>) || {};
    const topCampaigns = Array.isArray(data.topCampaigns)
      ? data.topCampaigns
      : [];

    return {
      summary: {
        totalCampaigns: Number(summary.totalCampaigns || 0),
        activeCampaigns: Number(summary.activeCampaigns || 0),
        completedCampaigns: Number(summary.completedCampaigns || 0),
        totalLeads: Number(summary.totalLeads || 0),
        totalSent: Number(summary.totalSent || 0),
        totalOpened: Number(summary.totalOpened || 0),
        totalClicked: Number(summary.totalClicked || 0),
        totalBounced: Number(summary.totalBounced || 0),
        totalFailed: Number(summary.totalFailed || 0),
        totalComplained: Number(summary.totalComplained || 0),
      },
      rates: {
        openRate: Number(rates.openRate || 0),
        clickRate: Number(rates.clickRate || 0),
        bounceRate: Number(rates.bounceRate || 0),
        complaintRate: Number(rates.complaintRate || 0),
      },
      topCampaigns: topCampaigns.map((c) => {
        const row = c as Record<string, unknown>;
        return {
          id: String(row.id || ""),
          name: String(row.name || "Untitled campaign"),
          openCount: Number(row.openCount || 0),
          clickCount: Number(row.clickCount || 0),
          sentCount: Number(row.sentCount || 0),
        };
      }),
    };
  }

  // Legacy flat shape (sent/opened/clicked at top level)
  return {
    summary: {
      totalCampaigns: 0,
      activeCampaigns: 0,
      completedCampaigns: 0,
      totalLeads: 0,
      totalSent: Number(data.sent || data.totalSent || 0),
      totalOpened: Number(data.opened || data.totalOpened || 0),
      totalClicked: Number(data.clicked || data.totalClicked || 0),
      totalBounced: Number(data.bounced || data.totalBounced || 0),
      totalFailed: Number(data.failed || data.totalFailed || 0),
      totalComplained: Number(data.complained || data.totalComplained || 0),
    },
    rates: {
      openRate: 0,
      clickRate: 0,
      bounceRate: 0,
      complaintRate: 0,
    },
    topCampaigns: [],
  };
}

export const getAnalyticsSummary = async (): Promise<AnalyticsSummary> => {
  try {
    const response = await emailClient.get("/api/analytics/summary");
    return normalizeAnalyticsSummary(response.data?.data || response.data);
  } catch (error: any) {
    console.error("Failed to fetch analytics summary:", error);
    throw error;
  }
};

export type AcquisitionDashboard = {
  range: { days: number; from: string; to: string };
  filters: { campaignId: string | null };
  campaigns: Array<{ id: string; name: string; status: string }>;
  kpis: {
    prospectsContacted: number;
    replies: number;
    interested: number;
    meetings: number;
    emailsSent: number;
    replyRate: number;
  };
  funnel: {
    contacted: number;
    replied: number;
    interested: number;
    meetings: number;
  };
  secondary: {
    followUpsPending: number;
    healthyMailboxes: number;
    totalMailboxes: number;
    activeIncidents: number;
  };
  campaignPerformance: Array<{
    id: string;
    name: string;
    contacted: number;
    replies: number;
    interested: number;
    status: string;
    statusLabel: string;
  }>;
  recentReplies: Array<{
    threadId: string;
    leadName: string | null;
    leadEmail: string;
    label: string;
    category: string;
    lastInboundAt: string | null;
  }>;
  actionsRequired: {
    repliesToReview: number;
    mailboxIssues: number;
  };
};

export const EMPTY_ACQUISITION_DASHBOARD: AcquisitionDashboard = {
  range: { days: 30, from: "", to: "" },
  filters: { campaignId: null },
  campaigns: [],
  kpis: {
    prospectsContacted: 0,
    replies: 0,
    interested: 0,
    meetings: 0,
    emailsSent: 0,
    replyRate: 0,
  },
  funnel: { contacted: 0, replied: 0, interested: 0, meetings: 0 },
  secondary: {
    followUpsPending: 0,
    healthyMailboxes: 0,
    totalMailboxes: 0,
    activeIncidents: 0,
  },
  campaignPerformance: [],
  recentReplies: [],
  actionsRequired: { repliesToReview: 0, mailboxIssues: 0 },
};

export const getAcquisitionDashboard = async (params?: {
  days?: 7 | 30;
  campaignId?: string;
}): Promise<AcquisitionDashboard> => {
  const search = new URLSearchParams();
  search.set("days", String(params?.days ?? 30));
  if (params?.campaignId) search.set("campaignId", params.campaignId);
  const response = await emailClient.get(
    `/api/analytics/acquisition?${search.toString()}`,
  );
  return response.data?.data || EMPTY_ACQUISITION_DASHBOARD;
};

/** @deprecated Prefer getAnalyticsSummary — maps summary totals to flat Analytics */
export const getAnalytics = async (): Promise<Analytics> => {
  const summary = await getAnalyticsSummary();
  return {
    sent: summary.summary.totalSent,
    opened: summary.summary.totalOpened,
    clicked: summary.summary.totalClicked,
    bounced: summary.summary.totalBounced,
    complained: summary.summary.totalComplained,
  };
};

export const getCampaignAnalytics = async (
  campaignId: string,
): Promise<Analytics> => {
  try {
    const response = await emailClient.get(
      `/api/analytics/campaigns/${campaignId}`,
    );
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to fetch campaign analytics:", error);
    throw error;
  }
};

export interface CampaignLeadSequenceRow {
  id: string;
  toEmail: string;
  status: string;
  sequenceStepIndex: number;
  leadId?: string;
  senderId?: string | null;
  senderEmail?: string | null;
  senderDisplayName?: string | null;
  senderProvider?: string | null;
  sentAt?: string | null;
  deliveredAt?: string | null;
  openedAt?: string | null;
  readAt?: string | null;
  repliedAt?: string | null;
  failedAt?: string | null;
  nextRetryAt?: string | null;
  error?: string | null;
  errorDetails?: string | null;
  engagementStatus?: string;
}

export interface CampaignLeadSequenceResponse {
  leads: CampaignLeadSequenceRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface LeadFilters {
  status?: string;
  step?: number;
  search?: string;
}

export const getCampaignLeadSequence = async (
  campaignId: string,
  page: number = 1,
  limit: number = 50,
  filters?: LeadFilters,
): Promise<CampaignLeadSequenceResponse> => {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("limit", String(limit));

  if (filters?.status) params.set("status", filters.status);
  if (typeof filters?.step === "number")
    params.set("step", String(filters.step));
  if (filters?.search) params.set("search", filters.search);

  const response = await emailClient.get(
    `/api/analytics/campaigns/${campaignId}/leads?${params.toString()}`,
  );
  return (
    response.data?.data || {
      leads: [],
      pagination: { page, limit, total: 0, pages: 0 },
    }
  );
};

export const markLeadRepliedInCampaign = async (
  domainId: string,
  campaignId: string,
  leadId: string,
): Promise<{ success: boolean }> => {
  const response = await emailClient.post(
    `/api/domains/${domainId}/campaigns/${campaignId}/leads/${leadId}/mark-replied`,
    {},
  );
  return response.data?.data || { success: true };
};

export type AnalyticsReportType =
  | "overall_summary"
  | "whole_email"
  | "email_activity"
  | "each_email"
  | "recent_lead_activity"
  | "lead_reports";

export const downloadCampaignAnalyticsReport = async (
  campaignId: string,
  reportType: AnalyticsReportType,
  format: "csv" | "json" = "csv",
): Promise<void> => {
  const response = await emailClient.get(
    `/api/analytics/campaigns/${campaignId}/export`,
    {
      params: { format, reportType },
      responseType: "blob",
    },
  );

  const blob = new Blob([response.data], {
    type:
      format === "csv"
        ? "text/csv;charset=utf-8;"
        : "application/json;charset=utf-8;",
  });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;

  const header = response.headers?.["content-disposition"] as
    | string
    | undefined;
  const headerName = header?.match(/filename="?([^"]+)"?/)?.[1];
  link.setAttribute(
    "download",
    headerName || `campaign-${campaignId}-${reportType}.${format}`,
  );
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

// ============ LEADS API ============

export interface Lead {
  id: string;
  email: string;
  name?: string;
  company?: string;
  role?: string;
  tags?: string;
  category?: string;
  campaignId?: string;
  status: string;
  customFields?: Record<string, unknown> | null;
  enrichedData?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const getLeads = async (
  page: number = 1,
  limit: number = 10,
  status?: string,
  tags?: string,
  category?: string,
  campaignId?: string,
  search?: string,
): Promise<{ data: { leads: Lead[]; pagination: any } }> => {
  try {
    const params = new URLSearchParams({
      page: page.toString(),
      limit: limit.toString(),
    });
    if (status) params.append("status", status);
    if (tags) params.append("tags", tags);
    if (category) params.append("category", category);
    if (campaignId) params.append("campaignIds", campaignId);
    if (search) params.append("search", search);

    const response = await emailClient.get(`/api/leads?${params.toString()}`);
    const payload = response.data?.data ?? response.data;
    return {
      data: {
        leads: payload?.leads ?? [],
        pagination: payload?.pagination ?? { page, limit, total: 0, pages: 0 },
      },
    };
  } catch (error: any) {
    console.error("Failed to fetch leads:", error);
    throw error;
  }
};

export interface LeadArchiveSelection {
  leadIds?: string[];
  selectAllMatching?: boolean;
  filters?: Record<string, unknown>;
  verification?: string[];
}

export const archiveLeads = async (
  payload: LeadArchiveSelection
): Promise<{ count: number }> => {
  const response = await emailClient.post("/api/leads/archive", payload);
  return response.data?.data ?? { count: 0 };
};

export const unarchiveLeads = async (
  payload: LeadArchiveSelection
): Promise<{ count: number }> => {
  const response = await emailClient.post("/api/leads/unarchive", payload);
  return response.data?.data ?? { count: 0 };
};

/** Bulk delete by leadIds or selectAllMatching + filters (same selection shape as archive). */
export const deleteLeads = async (
  payload: LeadArchiveSelection
): Promise<{ count: number }> => {
  const response = await emailClient.post("/api/leads/bulk-delete", payload);
  return response.data?.data ?? { count: 0 };
};

export type LeadExportFormat = "csv" | "xlsx";

function triggerFileDownload(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

async function readExportError(error: unknown, fallback: string): Promise<string> {
  const data = (error as { response?: { data?: unknown } })?.response?.data;
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text()) as { message?: string };
      if (parsed?.message?.trim()) return parsed.message;
    } catch {
      // Response was not a JSON error body.
    }
  }
  return getEmailServiceErrorMessage(error, fallback);
}

async function saveLeadExport(
  csvBlob: Blob,
  format: LeadExportFormat,
  filenameBase: string,
) {
  if (format === "csv") {
    triggerFileDownload(
      new Blob([csvBlob], { type: "text/csv;charset=utf-8;" }),
      `${filenameBase}.csv`,
    );
    return;
  }

  const text = await csvBlob.text();
  const XLSX = await import("xlsx");
  const workbook = XLSX.read(text, { type: "string" });
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (sheetName && sheet && sheetName !== "Leads") {
    workbook.SheetNames[0] = "Leads";
    delete workbook.Sheets[sheetName];
    workbook.Sheets.Leads = sheet;
  }
  const output = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  const bytes = Uint8Array.from(output as ArrayLike<number>);
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
  triggerFileDownload(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${filenameBase}.xlsx`,
  );
}

export const exportLeadsCsv = async (queryString: string): Promise<void> => {
  await exportFilteredLeads(queryString, "csv");
};

export const exportFilteredLeads = async (
  queryString: string,
  format: LeadExportFormat,
): Promise<void> => {
  try {
    const response = await emailClient.get(`/api/leads/export?${queryString}`, {
      responseType: "blob",
    });
    await saveLeadExport(
      response.data,
      format,
      queryString.includes("archived=true") ? "archived-leads" : "leads",
    );
  } catch (error) {
    throw new Error(await readExportError(error, "Failed to export leads"));
  }
};

export const exportSelectedLeads = async (
  payload: LeadArchiveSelection,
  format: LeadExportFormat,
): Promise<void> => {
  try {
    const response = await emailClient.post("/api/leads/export", payload, {
      responseType: "blob",
    });
    const archived = payload.filters?.archived === true;
    await saveLeadExport(
      response.data,
      format,
      archived ? "archived-leads" : "leads",
    );
  } catch (error) {
    throw new Error(await readExportError(error, "Failed to export leads"));
  }
};

export const getCampaignMemberLeads = async (
  campaignId: string,
  page: number = 1,
  limit: number = 25,
  search?: string,
): Promise<{
  leads: Lead[];
  pagination: { page: number; limit: number; total: number; pages: number };
}> => {
  const { data } = await getLeads(
    page,
    limit,
    undefined,
    undefined,
    undefined,
    campaignId,
    search,
  );
  return {
    leads: data.leads ?? [],
    pagination: data.pagination ?? { page, limit, total: 0, pages: 0 },
  };
};

export const getLeadById = async (leadId: string): Promise<Lead> => {
  try {
    const response = await emailClient.get(`/api/leads/${leadId}`);
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to fetch lead:", error);
    throw error;
  }
};

export const createLead = async (leadData: any): Promise<Lead> => {
  try {
    const response = await emailClient.post("/api/leads", leadData);
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to create lead:", error);
    throw error;
  }
};

export const updateLead = async (
  leadId: string,
  leadData: any,
): Promise<Lead> => {
  try {
    const response = await emailClient.put(`/api/leads/${leadId}`, leadData);
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to update lead:", error);
    throw error;
  }
};

export type DeriveLeadNamesResult = {
  updated: number;
  skipped: number;
  failed: number;
  updatedLeadIds: string[];
};

/** Bulk-derive first_name/last_name from lead full name (last-space split). */
export const deriveLeadNamesFromFullName = async (
  leadIds: string[],
): Promise<DeriveLeadNamesResult> => {
  try {
    const response = await emailClient.post("/api/leads/derive-names", {
      leadIds,
    });
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to derive lead names:", error);
    throw error;
  }
};

export const deleteLead = async (leadId: string): Promise<void> => {
  try {
    await emailClient.delete(`/api/leads/${leadId}`);
  } catch (error: any) {
    console.error("Failed to delete lead:", error);
    throw error;
  }
};

// ============ CREDITS API ============

export interface Credits {
  balance: number;
  used: number;
  total: number;
}

export const getCredits = async (): Promise<Credits> => {
  try {
    const response = await emailClient.get("/api/credits/balance");
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to fetch credits:", error);
    throw error;
  }
};

export const purchaseCredits = async (amount: number): Promise<any> => {
  try {
    const response = await emailClient.post("/api/credits/purchase", {
      amount,
    });
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to purchase credits:", error);
    throw error;
  }
};

// ============ REPUTATION (QUOTA) API ============

export interface ReputationStatus {
  allowed: boolean;
  cap: number;
  remaining: number;
  used: number;
  resetAt: string;
  override?: number | null;
}

export type QuotaCardData = ReputationStatus;

export const getReputationStatus = async (): Promise<ReputationStatus> => {
  try {
    const response = await emailClient.get(`/api/reputation/me`);
    const data = response.data || {};
    return {
      allowed: !!data.allowed,
      cap: Number(data.cap || 0),
      remaining: Number(data.remaining || 0),
      used: Number(data.used || 0),
      resetAt: data.resetAt || new Date().toISOString(),
      override: data.override ?? null,
    };
  } catch (error: any) {
    console.error("Failed to fetch reputation status:", error);
    throw error;
  }
};

export const getQuotaCardData = async (): Promise<QuotaCardData> => {
  try {
    const resp = await emailClient.get(`/api/reputation/quota-card`);
    const d = resp.data?.data || resp.data || {};
    return {
      allowed: !!d.allowed,
      cap: Number(d.cap || 0),
      remaining: Number(d.remaining || 0),
      used: Number(d.used || 0),
      resetAt: d.resetAt || new Date().toISOString(),
      override: d.override ?? null,
    };
  } catch (error: any) {
    console.error("Failed to fetch quota card data:", error);
    throw error;
  }
};

// ============ SUBSCRIPTION INFO ==========
export interface SubscriptionInfo {
  tierName: string;
  tierDisplayName: string;
  monthlyEmailLimit: number;
  monthlyCredits: number;
  monthlyAllocated: number;
  monthlyUsed: number;
  monthlyRemaining: number;
  dailyCap: number;
  dailyRemaining: number;
  dailyResetAt: string;
  status?: "active" | "paused" | "cancelled" | "expired" | "trial" | string;
  source?: string | null;
  warmupEnabled?: boolean;
}

export const getSubscriptionInfo = async (): Promise<SubscriptionInfo> => {
  try {
    const resp = await emailClient.get(`/api/payment/subscription/me`);
    const d = resp.data?.data || resp.data || {};
    const tier = d.tier || {};
    const credits = d.credits || {};
    const quota = d.quota || {};
    const subscription = d.subscription || {};
    return {
      tierName: tier.name || d.tierName || "free_trial",
      tierDisplayName:
        tier.displayName || d.tierDisplayName || tier.name || "Free Trial",
      monthlyEmailLimit: Number(
        tier.monthlyEmailLimit ?? d.monthlyEmailLimit ?? 0,
      ),
      monthlyCredits: Number(tier.monthlyCredits ?? d.monthlyCredits ?? 0),
      monthlyAllocated: Number(
        credits.allocated ??
          credits.allocatedCredits ??
          d.monthlyAllocated ??
          0,
      ),
      monthlyUsed: Number(
        credits.used ?? credits.usedCredits ?? d.monthlyUsed ?? 0,
      ),
      monthlyRemaining: Number(
        credits.remaining ??
          credits.remainingCredits ??
          d.monthlyRemaining ??
          0,
      ),
      dailyCap: Number(quota.cap ?? d.dailyCap ?? 0),
      dailyRemaining: Number(quota.remaining ?? d.dailyRemaining ?? 0),
      dailyResetAt: quota.resetAt || d.dailyResetAt || new Date().toISOString(),
      status: subscription.status || d.subscription?.status,
      warmupEnabled: Boolean(
        d.warmupEnabled ?? tier.warmupEnabled ?? false,
      ),
      source: subscription.source || d.subscription?.source || null,
    };
  } catch (error: any) {
    console.error("Failed to fetch subscription info:", error);
    throw error;
  }
};

export interface ContactMetrics {
  tier: {
    id: string;
    name: string;
    displayName: string;
    monthlyEmailLimit: number;
    monthlyCredits: number;
  } | null;
  subscription?: {
    status: string;
  } | null;
  contacts: {
    total: number;
    limit: number;
    remaining?: number | null;
    atLimit?: boolean;
    nearLimit?: boolean;
  };
  emails: {
    used: number;
    allocated: number;
    remaining: number;
  };
}

export const getContactMetrics = async (): Promise<ContactMetrics> => {
  try {
    const resp = await emailClient.get(`/api/payment/contact-metrics`);
    return (
      resp.data?.data || {
        tier: null,
        subscription: null,
        contacts: {
          total: 0,
          limit: 0,
          remaining: null,
          atLimit: false,
          nearLimit: false,
        },
        emails: { used: 0, allocated: 0, remaining: 0 },
      }
    );
  } catch (error: any) {
    console.error("Failed to fetch contact metrics:", error);
    throw error;
  }
};

// Lead Categories
export interface LeadCategory {
  id: string;
  name: string;
  color?: string;
  description?: string;
}

export const getLeadCategories = async (): Promise<LeadCategory[]> => {
  try {
    const resp = await emailClient.get(`/api/lead-categories`);
    return resp.data?.data || [];
  } catch (error: any) {
    console.error("Failed to fetch lead categories:", error);
    throw error;
  }
};

export const createLeadCategory = async (
  name: string,
): Promise<LeadCategory> => {
  try {
    const resp = await emailClient.post(`/api/lead-categories`, { name });
    return resp.data?.data || { id: "", name };
  } catch (error: any) {
    console.error("Failed to create lead category:", error);
    throw error;
  }
};

// Lead Tags
export interface LeadTag {
  id: string;
  name: string;
  color?: string;
  description?: string;
}

export const getLeadTags = async (): Promise<LeadTag[]> => {
  try {
    const resp = await emailClient.get(`/api/lead-tags`);
    return resp.data?.data || [];
  } catch (error: any) {
    console.error("Failed to fetch lead tags:", error);
    throw error;
  }
};

export const createLeadTag = async (name: string): Promise<LeadTag> => {
  try {
    const resp = await emailClient.post(`/api/lead-tags`, { name });
    return resp.data?.data || { id: "", name };
  } catch (error: any) {
    console.error("Failed to create lead tag:", error);
    throw error;
  }
};

export interface DailyCounterRow {
  date: string; // YYYY-MM-DD
  sentCount: number;
  bounceCount: number;
  complaintCount: number;
}

export const getDailyCounters = async (
  days: number = 7,
): Promise<DailyCounterRow[]> => {
  try {
    const resp = await emailClient.get(`/api/reputation/daily-counters`, {
      params: { days },
    });
    return resp.data?.data || [];
  } catch (error: any) {
    console.error("Failed to fetch daily counters:", error);
    throw error;
  }
};

// Campaigns
export interface Campaign {
  id: string;
  name: string;
  status: string;
  totalLeads?: number;
}

export const getUserCampaigns = async (): Promise<Campaign[]> => {
  try {
    const resp = await getAllCampaigns(1, 500);
    return resp.data || [];
  } catch (error: any) {
    console.error("Failed to fetch campaigns:", error);
    throw error;
  }
};

export const startCampaignFromLeads = async (
  domainId: string,
  campaignData: {
    name: string;
    description?: string;
    sequence: any[];
    leadIds: string[];
    senderId: string;
  },
): Promise<any> => {
  try {
    const resp = await emailClient.post(
      `/api/domains/${domainId}/campaigns/send`,
      campaignData,
    );
    return resp.data?.data || resp.data;
  } catch (error: any) {
    console.error("Failed to start campaign:", error);
    throw error;
  }
};

export interface CampaignEligibility {
  eligible: boolean;
  verifiedDomainCount: number;
  verifiedSenderCount: number;
  ineligibleReason?: string;
}

export const getCampaignEligibility =
  async (): Promise<CampaignEligibility> => {
    try {
      const resp = await emailClient.get(`/api/eligibility/campaign`);
      return resp.data?.data || resp.data;
    } catch (error: any) {
      console.error("Failed to check campaign eligibility:", error);
      throw error;
    }
  };

export interface AIGeneratedCampaignEmailStep {
  step: number;
  subject: string;
  body: string;
  /** Inbox preheader / preview text for this variation */
  preview_line: string;
  /** Why this email is strong vs a generic alternative */
  why_this_works: string;
}

export interface AIGeneratedCampaignResponse {
  campaign_name: string;
  /** Shown in campaign builder as the campaign description */
  campaign_description: string;
  subject_lines: string[];
  /** Preheader for each subject option (same order as subject_lines) */
  preview_lines: string[];
  /** Why each subject option is strong (same order as subject_lines) */
  subject_why_strong: string[];
  emails: AIGeneratedCampaignEmailStep[];
}

export interface AISpintaxSuggestion {
  field: "subject" | "preview" | "body";
  original: string;
  spintax: string;
  reason: string;
}

export interface AIGeneratedSpintaxResponse {
  suggestions: AISpintaxSuggestion[];
}

export const generateAISpintax = async (payload: {
  subject: string;
  previewText?: string;
  body: string;
}): Promise<AIGeneratedSpintaxResponse> => {
  try {
    const response = await emailClient.post("/api/ai/spintax", payload);
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to generate AI spintax:", error);
    throw error;
  }
};

export const generateAICampaign = async (payload: {
  audience: string;
  goal: string;
  offer: string;
  tone?: string;
  extra?: string;
}): Promise<AIGeneratedCampaignResponse> => {
  try {
    const response = await emailClient.post(
      "/api/ai/generate-campaign",
      payload,
    );
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to generate AI campaign:", error);
    throw error;
  }
};

/** Admin: AI Knowledge Base (frameworks, examples, guidelines) */
export type AIKnowledgeType = "framework" | "email" | "guideline" | "sequence";

export interface AIKnowledgeEntry {
  id: string;
  title: string;
  type: AIKnowledgeType;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export const listAIKnowledgeEntries = async (params?: {
  search?: string;
  type?: AIKnowledgeType;
  limit?: number;
}): Promise<AIKnowledgeEntry[]> => {
  const response = await emailClient.get("/api/admin/knowledge", { params });
  return response.data?.data ?? [];
};

export const getAIKnowledgeEntry = async (
  id: string,
): Promise<AIKnowledgeEntry> => {
  const response = await emailClient.get(`/api/admin/knowledge/${id}`);
  return response.data?.data;
};

export const createAIKnowledgeEntry = async (payload: {
  title: string;
  type: AIKnowledgeType;
  content: string;
  tags?: string[];
}): Promise<AIKnowledgeEntry> => {
  const response = await emailClient.post("/api/admin/knowledge", payload);
  return response.data?.data;
};

export const updateAIKnowledgeEntry = async (
  id: string,
  payload: Partial<{
    title: string;
    type: AIKnowledgeType;
    content: string;
    tags: string[];
  }>,
): Promise<AIKnowledgeEntry> => {
  const response = await emailClient.put(`/api/admin/knowledge/${id}`, payload);
  return response.data?.data;
};

export const deleteAIKnowledgeEntry = async (id: string): Promise<void> => {
  await emailClient.delete(`/api/admin/knowledge/${id}`);
};

/** BYO-SES credentials status (never includes raw secrets) */
export interface SesCredentialsStatus {
  connected: boolean;
  awsRegion?: string;
  /** Masked access key, e.g. ****1ABC */
  accessKeyIdHint?: string;
  isVerified?: boolean;
  verifiedAt?: string | null;
  snsSetupComplete?: boolean;
  configurationSetName?: string | null;
  snsTopicArn?: string | null;
}

export const getSesCredentialsStatus =
  async (): Promise<SesCredentialsStatus> => {
    const resp = await emailClient.get("/api/ses-credentials");
    const raw = resp.data as {
      success?: boolean;
      data?: SesCredentialsStatus;
      payload?: { payload?: SesCredentialsStatus };
    };
    const status =
      raw?.data ??
      raw?.payload?.payload ??
      (raw as unknown as SesCredentialsStatus | undefined);
    if (status && typeof status.connected === "boolean") {
      return status;
    }
    return { connected: false };
  };

export const storeSesCredentials = async (data: {
  awsRegion: string;
  accessKeyId: string;
  secretAccessKey: string;
}): Promise<void> => {
  const resp = await emailClient.post("/api/ses-credentials", data);
  if (!resp.data?.success)
    throw new Error(resp.data?.message || "Failed to save");
};

export const testSesCredentials = async (): Promise<{
  success: boolean;
  message?: string;
}> => {
  const resp = await emailClient.post("/api/ses-credentials/test", {});
  return { success: resp.data?.success ?? false, message: resp.data?.message };
};

export const deleteSesCredentials = async (): Promise<void> => {
  await emailClient.delete("/api/ses-credentials");
};

/** One-click SNS event tracking setup (creates SNS topic + SES Config Set in user's AWS account) */
export const setupSnsTracking = async (): Promise<{
  success: boolean;
  message?: string;
  data?: {
    snsTopicArn?: string;
    configurationSetName?: string;
    webhookUrl?: string;
    steps?: { step: string; status: string; detail?: string }[];
  };
}> => {
  const resp = await emailClient.post("/api/ses-credentials/setup-sns", {});
  return {
    success: resp.data?.success ?? false,
    message: resp.data?.message,
    data: resp.data?.data,
  };
};

/** Verify that SNS event tracking is correctly wired */
export const verifySnsTracking = async (): Promise<{
  success: boolean;
  data?: {
    snsTopicExists: boolean;
    subscriptionConfirmed: boolean;
    configurationSetExists: boolean;
    eventDestinationExists: boolean;
    webhookUrl?: string;
  };
}> => {
  const resp = await emailClient.post("/api/ses-credentials/verify-sns", {});
  return { success: resp.data?.success ?? false, data: resp.data?.data };
};

/** Manually save a Configuration Set name */
export const saveManualConfigSet = async (
  configurationSetName: string,
): Promise<{
  success: boolean;
  message?: string;
}> => {
  const resp = await emailClient.post("/api/ses-credentials/config-set", {
    configurationSetName,
  });
  return { success: resp.data?.success ?? false, message: resp.data?.message };
};

/** Prefetch SES domain + email identities from the user's AWS account (BYO). */
export interface DiscoverSesIdentitiesData {
  awsRegion: string;
  domains: Array<{
    identity: string;
    verificationStatus: string;
    dkimStatus: string;
    readyForSending: boolean;
    alreadyImported: boolean;
  }>;
  emailAddresses: Array<{
    email: string;
    domain: string;
    verificationStatus: string;
    canImport: boolean;
    importHint?: string;
    alreadyImported: boolean;
  }>;
  snsIntegration: {
    success: boolean;
    snsTopicExists: boolean;
    subscriptionConfirmed: boolean;
    configurationSetExists: boolean;
    eventDestinationExists: boolean;
    webhookUrl?: string;
    error?: string;
  };
}

export const discoverSesIdentitiesFromAws =
  async (): Promise<DiscoverSesIdentitiesData | null> => {
    const resp = await emailClient.get(
      "/api/ses-credentials/discover-identities",
    );
    if (resp.data?.success && resp.data?.data) {
      return resp.data.data as DiscoverSesIdentitiesData;
    }
    return null;
  };

export const importSesIdentitiesFromAws = async (body: {
  domains?: string[];
  senders?: { email: string; displayName?: string }[];
}): Promise<{
  importedDomains: string[];
  importedSenders: string[];
  skipped: { item: string; reason: string }[];
}> => {
  const resp = await emailClient.post(
    "/api/ses-credentials/import-identities",
    body,
  );
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Import failed");
  }
  return resp.data.data;
};

/** BYO SES: update per-sender daily send cap (platform pacing). */
export const patchEmailSender = async (
  senderId: string,
  body: { byoDailySendCap: number },
): Promise<{
  id: string;
  email: string;
  byoDailySendCap: number | null;
}> => {
  const resp = await emailClient.patch(`/api/email-senders/${senderId}`, body);
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to update sender");
  }
  return resp.data.data;
};

/** Total senders for the current user (for settings checklist). */
export const getEmailSendersTotalCount = async (): Promise<number> => {
  const resp = await emailClient.get("/api/email-senders", {
    params: { page: 1, limit: 1 },
  });
  return Number(resp.data?.data?.pagination?.total ?? 0);
};

// --- Sending Accounts (Gmail, Outlook, Zoho, SMTP) ---

export interface SenderCategoryInfo {
  category: "personal" | "business" | "custom_smtp" | "scale";
  badge: string;
  dailyLimitLabel: string;
  subtitle: string;
}

export interface DomainAuthRecord {
  applicable: boolean;
  spf: boolean | null;
  dkim: boolean | null;
  dmarc: boolean | null;
  note?: string;
}

export interface SenderReputationBadge {
  level: "excellent" | "good" | "risky";
  label: string;
  emoji: string;
}

export interface SendingAccount {
  id: string;
  email: string;
  displayName?: string | null;
  provider: "ses" | "gmail" | "outlook" | "zoho" | "smtp";
  verificationStatus: string;
  accountType?: string | null;
  usageTier?: "personal" | "business" | "infrastructure" | null;
  limitReason?: string | null;
  coldOutreachRecommended?: boolean;
  dailySendLimit?: number | null;
  sendsToday: number;
  status: "active" | "paused" | "error" | "warming";
  pauseReason?: string | null;
  bounceRate?: number;
  healthScore?: number | null;
  healthStatus?: string | null;
  sent7Days?: number;
  domainId?: string | null;
  senderCategory?: SenderCategoryInfo;
  reputation?: SenderReputationBadge;
  domainAuth?: DomainAuthRecord;
  warmupComplete?: boolean;
  warmupStage?: number | null;
  campaignDailyLimit?: number | null;
  minWaitMinutes?: number | null;
  slowRampEnabled?: boolean | null;
  senderProviderFamily?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const listSendingAccounts = async (): Promise<SendingAccount[]> => {
  const resp = await emailClient.get("/api/sending-accounts");
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to list sending accounts");
  }
  return resp.data.data as SendingAccount[];
};

export const getSendingAccount = async (
  id: string,
): Promise<SendingAccount> => {
  const resp = await emailClient.get(`/api/sending-accounts/${id}`);
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to load sending account");
  }
  return resp.data.data as SendingAccount;
};

export const getSendingAccountDomainAuthGuide = async (id: string) => {
  const resp = await emailClient.get(
    `/api/sending-accounts/${id}/domain-auth-guide`,
  );
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to load domain auth guide");
  }
  return resp.data.data;
};

export const getCampaignGmailOAuthUrl = async (): Promise<{
  authUrl: string;
  state: string;
}> => {
  const resp = await emailClient.get("/api/sending-accounts/oauth/gmail/url");
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to get Gmail OAuth URL");
  }
  return resp.data.data;
};

export const getCampaignOutlookOAuthUrl = async (): Promise<{
  authUrl: string;
  state: string;
}> => {
  const resp = await emailClient.get("/api/sending-accounts/oauth/outlook/url");
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to get Outlook OAuth URL");
  }
  return resp.data.data;
};

export const getCampaignZohoOAuthUrl = async (): Promise<{
  authUrl: string;
  state: string;
}> => {
  const resp = await emailClient.get("/api/sending-accounts/oauth/zoho/url");
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to get Zoho OAuth URL");
  }
  return resp.data.data;
};

type MailAuthRequestFields = {
  mailUsername?: string;
  mailPassword?: string;
  imapUsername?: string;
  imapPassword?: string;
  smtpUsername?: string;
  smtpPassword?: string;
};

export const createSmtpSendingAccount = async (
  body: {
    email: string;
    displayName?: string;
    imapHost: string;
    imapPort: number;
    imapSecure?: boolean;
    smtpHost: string;
    smtpPort: number;
    smtpSecure?: boolean;
    dailySendLimit?: number;
  } & MailAuthRequestFields,
): Promise<SendingAccount> => {
  const resp = await emailClient.post("/api/sending-accounts/smtp", body);
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to create SMTP account");
  }
  return resp.data.data;
};

export const testImapCredentials = async (
  body: {
    email: string;
    imapHost: string;
    imapPort: number;
    imapSecure?: boolean;
  } & MailAuthRequestFields,
): Promise<void> => {
  try {
    const resp = await emailClient.post(
      "/api/sending-accounts/smtp/test-imap",
      body,
    );
    if (!resp.data?.success) {
      throw new Error(resp.data?.message || "IMAP connection test failed");
    }
  } catch (error) {
    throw new Error(
      getEmailServiceErrorMessage(error, "IMAP connection test failed"),
    );
  }
};

export const testSmtpOnlyCredentials = async (
  body: {
    email: string;
    smtpHost: string;
    smtpPort: number;
    smtpSecure?: boolean;
  } & MailAuthRequestFields,
): Promise<void> => {
  try {
    const resp = await emailClient.post(
      "/api/sending-accounts/smtp/test-smtp",
      body,
    );
    if (!resp.data?.success) {
      throw new Error(resp.data?.message || "SMTP connection test failed");
    }
  } catch (error) {
    throw new Error(
      getEmailServiceErrorMessage(error, "SMTP connection test failed"),
    );
  }
};

export const testSmtpCredentials = async (
  body: {
    email: string;
    displayName?: string;
    imapHost: string;
    imapPort: number;
    imapSecure?: boolean;
    smtpHost: string;
    smtpPort: number;
    smtpSecure?: boolean;
  } & MailAuthRequestFields,
): Promise<void> => {
  try {
    const resp = await emailClient.post(
      "/api/sending-accounts/smtp/test",
      body,
    );
    if (!resp.data?.success) {
      throw new Error(resp.data?.message || "Connection test failed");
    }
  } catch (error) {
    throw new Error(
      getEmailServiceErrorMessage(error, "Connection test failed"),
    );
  }
};

export const testSmtpSendingAccount = async (id: string): Promise<void> => {
  try {
    const resp = await emailClient.post(
      `/api/sending-accounts/smtp/${id}/test`,
      {},
    );
    if (!resp.data?.success) {
      throw new Error(resp.data?.message || "SMTP test failed");
    }
  } catch (error) {
    throw new Error(getEmailServiceErrorMessage(error, "SMTP test failed"));
  }
};

export type SmtpBulkImportInvalidRow = {
  row: number;
  email: string;
  error: string;
};

export type SmtpBulkImportJobStatus = {
  id: string;
  status: "pending" | "processing" | "completed" | "failed" | string;
  totalRows: number;
  processedRows: number;
  progress: number;
  result: {
    validCount: number;
    invalidCount: number;
    createdSenderIds: string[];
    invalidRows: SmtpBulkImportInvalidRow[];
  } | null;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  dismissedAt: string | null;
};

export const createSmtpBulkImportJob = async (
  rows: Record<string, unknown>[],
): Promise<SmtpBulkImportJobStatus> => {
  try {
    const resp = await emailClient.post<{
      success: boolean;
      message?: string;
      data: SmtpBulkImportJobStatus;
    }>("/api/sending-accounts/smtp/bulk-import", { rows });
    if (!resp.data?.success) {
      throw new Error(resp.data?.message || "Failed to start SMTP bulk import");
    }
    return resp.data.data;
  } catch (error) {
    throw new Error(
      getEmailServiceErrorMessage(error, "Failed to start SMTP bulk import"),
    );
  }
};

export const getSmtpBulkImportJobStatus = async (
  jobId: string,
): Promise<SmtpBulkImportJobStatus> => {
  try {
    const resp = await emailClient.get<{
      success: boolean;
      message?: string;
      data: SmtpBulkImportJobStatus;
    }>(`/api/sending-accounts/smtp/bulk-import/${jobId}`);
    if (!resp.data?.success) {
      throw new Error(resp.data?.message || "Failed to get import status");
    }
    return resp.data.data;
  } catch (error) {
    throw new Error(
      getEmailServiceErrorMessage(error, "Failed to get import status"),
    );
  }
};

export const checkActiveSmtpBulkImportJobs = async (): Promise<
  SmtpBulkImportJobStatus[]
> => {
  try {
    const resp = await emailClient.get<{
      success: boolean;
      message?: string;
      data: { jobs: SmtpBulkImportJobStatus[] };
    }>("/api/sending-accounts/smtp/bulk-import/active");
    if (!resp.data?.success) {
      throw new Error(resp.data?.message || "Failed to list active imports");
    }
    return resp.data.data?.jobs ?? [];
  } catch (error) {
    throw new Error(
      getEmailServiceErrorMessage(error, "Failed to list active imports"),
    );
  }
};

export const dismissSmtpBulkImportJob = async (
  jobId: string,
): Promise<SmtpBulkImportJobStatus> => {
  try {
    const resp = await emailClient.post<{
      success: boolean;
      message?: string;
      data: SmtpBulkImportJobStatus;
    }>(`/api/sending-accounts/smtp/bulk-import/${jobId}/dismiss`, {});
    if (!resp.data?.success) {
      throw new Error(resp.data?.message || "Failed to clear import banner");
    }
    return resp.data.data;
  } catch (error) {
    throw new Error(
      getEmailServiceErrorMessage(error, "Failed to clear import banner"),
    );
  }
};

export const downloadSmtpBulkImportInvalidCsv = async (
  jobId: string,
): Promise<void> => {
  const resp = await emailClient.get(
    `/api/sending-accounts/smtp/bulk-import/${jobId}/invalid-csv`,
    { responseType: "blob" },
  );
  const blob = new Blob([resp.data], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `smtp-bulk-import-${jobId}-invalid.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

export const deleteSendingAccount = async (id: string): Promise<void> => {
  const resp = await emailClient.delete(`/api/sending-accounts/${id}`);
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to delete account");
  }
};

export const updateSendingAccount = async (
  id: string,
  body: {
    displayName?: string;
    dailySendLimit?: number;
    status?: string;
    campaignDailyLimit?: number;
    minWaitMinutes?: number;
    slowRampEnabled?: boolean;
    senderProviderFamily?: string;
  },
): Promise<SendingAccount> => {
  const resp = await emailClient.patch(`/api/sending-accounts/${id}`, body);
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to update account");
  }
  return resp.data.data;
};

export interface SendingAccountWarmupActivityItem {
  id: string;
  direction: "sent" | "received";
  peerEmail: string;
  status: string;
  replyCount: number;
  inboxDetected: boolean;
  spamDetected: boolean;
  sendAt: string;
  sentAt: string | null;
  repliedAt: string | null;
}

export interface SendingAccountWarmupState {
  eligible: boolean;
  ineligibleReason: string | null;
  enabled: boolean;
  dailyLimit: number;
  warmupAccountId: string | null;
  status: string | null;
  lastActivityAt: string | null;
  summary: {
    sentToday: number;
    totalSent: number;
    totalReplies: number;
    inboxCount: number;
    spamCount: number;
    inboxRate: number;
  };
  recentActivity: SendingAccountWarmupActivityItem[];
}

export const getSendingAccountWarmup = async (
  id: string,
): Promise<SendingAccountWarmupState> => {
  const resp = await emailClient.get(`/api/sending-accounts/${id}/warmup`);
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to load warmup status");
  }
  return resp.data.data;
};

export const updateSendingAccountWarmup = async (
  id: string,
  body: { enabled?: boolean; dailyLimit?: number },
): Promise<SendingAccountWarmupState> => {
  const resp = await emailClient.patch(`/api/sending-accounts/${id}/warmup`, body);
  if (!resp.data?.success) {
    throw new Error(resp.data?.message || "Failed to update warmup settings");
  }
  return resp.data.data;
};

export interface SenderHealthRecord {
  type: string;
  name: string;
  value: string;
}

export interface SenderHealthIssue {
  checkKey: string;
  scope: string;
  code: string | null;
  issue: string;
  severity: string;
  evidence: string;
  impact: string;
  recommendedAction: string;
  actions: Array<"view_instructions" | "recheck" | "preview_dns" | "reconnect" | "switch_domain">;
  lastChecked: string;
  result: string;
  source: string;
  listingDetail: string | null;
  fresh: boolean;
  title: string;
  found: string;
  why: string;
  sendingImpact: string;
  sendingImpactLabel: string;
  steps: string[];
  record: SenderHealthRecord | null;
  dependsOn: string[];
  chipLabel: string;
  chipTone: string;
  showsCard: boolean;
  dnsWaitNote: string | null;
}

export type InfrastructureHealthStatus = "healthy" | "warning" | "critical" | "unknown" | "checking";
export type SenderOperationalState = "active" | "manually_paused" | "safety_paused" | "disconnected" | "deferred" | "error";

export interface UnifiedSenderHealthFields {
  workspaceId?: string | null;
  infrastructureStatus?: InfrastructureHealthStatus;
  infrastructureStatusReason?: string;
  operationalState?: SenderOperationalState;
  lastChecked?: string | null;
  fresh?: boolean;
  stale?: boolean;
  checks?: Array<{
    checkKey: string;
    result: string;
    lastChecked: string | null;
    fresh: boolean;
    technicalDetail: string | null;
  }>;
  affectedCampaigns?: Array<{ id: string; name: string; status: string; senderId: string }>;
}

export interface SenderHealthAccount extends UnifiedSenderHealthFields {
  replyMonitoring?: string;
  senderId: string;
  email: string;
  provider: string;
  status: string;
  statusReason: string;
  badge: string | null;
  cap: number;
  sent7d: number;
  sendsToday: number;
  personal: boolean;
  issues: SenderHealthIssue[];
  coverage: {
    lastChecked: string | null;
    stale: boolean;
    unavailable: boolean;
    limited: boolean;
    sources: string[];
  };
}

export interface SenderHealthDomain extends UnifiedSenderHealthFields {
  isolationLimited?: boolean;
  domain: string;
  provider: string;
  sesDomainId: string | null;
  dnsApplyAvailable: boolean;
  status: string;
  statusReason: string;
  badge: string | null;
  providerOwned: boolean;
  issueCount: number;
  issues: SenderHealthIssue[];
  website: SenderHealthIssue | null;
  accounts: SenderHealthAccount[];
  distribution: string;
  placement: Array<{
    id: string;
    senderId: string | null;
    provider: string;
    folder: string;
    sampleSize: number;
    testedAt: string;
    method: string;
    limitation: string;
    evidence: string | null;
  }>;
  coverage: SenderHealthAccount["coverage"];
}

export interface SenderHealthResponse extends UnifiedSenderHealthFields {
  summary: { critical: number; recommended: number; building_history: number };
  scoredKeys: string[];
  domains: SenderHealthDomain[];
}

export const getSenderHealth = async (): Promise<SenderHealthResponse> => {
  const resp = await emailClient.get("/api/sending-accounts/health");
  if (!resp.data?.success) throw new Error(resp.data?.message || "Failed to load sender health");
  return resp.data.data;
};

export const recheckSenderHealth = async (body: {
  domain?: string;
  senderId?: string;
  checkKey?: string;
}): Promise<SenderHealthResponse> => {
  const resp = await emailClient.post("/api/sending-accounts/health/recheck", body);
  if (!resp.data?.success) throw new Error(resp.data?.message || "Failed to recheck");
  return resp.data.data;
};

export const previewSenderHealthDns = async (domain: string) => {
  const resp = await emailClient.post("/api/sending-accounts/health/dns-preview", { domain });
  if (!resp.data?.success) throw new Error(resp.data?.message || "Failed to preview DNS");
  return resp.data.data as {
    domain: string;
    spfChoice: "merge" | "new";
    note: string;
    records: Array<{ type: string; host: string; value: string; priority: number | null }>;
  };
};

export const applySenderHealthDns = async (body: {
  domain: string;
  apiToken: string;
  spfChoice?: "merge" | "new";
}): Promise<SenderHealthResponse> => {
  const resp = await emailClient.post("/api/sending-accounts/health/dns-apply", body);
  if (!resp.data?.success) throw new Error(resp.data?.message || "Failed to apply DNS");
  return resp.data.data.health as SenderHealthResponse;
};

export const runPlacementSample = async (senderId: string) => {
  const resp = await emailClient.post("/api/sending-accounts/health/placement-tests", { senderId });
  if (!resp.data?.success) throw new Error(resp.data?.message || "Failed to run placement sample");
  return resp.data.data as {
    unavailable: boolean;
    evidence: string | null;
    samples: SenderHealthDomain["placement"];
  };
};

// Enhanced Campaign Analytics Types
export interface TimeSeriesDataPoint {
  date: string;
  sent: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  unsubscribed: number;
}

export interface EnhancedCampaignAnalytics {
  campaign: {
    id: string;
    name: string;
    subject: string;
    fromName: string;
    fromEmail: string;
    status: string;
    createdAt: string | null;
    startedAt: string | null;
    updatedAt: string | null;
  };
  summary: {
    totalLeads: number;
    totalSent: number;
    totalDelivered: number;
    totalOpened: number;
    totalClicked: number;
    totalBounced: number;
    totalFailed: number;
    totalComplained: number;
    totalUnsubscribed: number;
    pending: number;
    processing: number;
  };
  rates: {
    openRate: number;
    clickRate: number;
    bounceRate: number;
    complaintRate: number;
    deliveryRate: number;
    unsubscribeRate: number;
    ctrRate: number;
  };
  timeSeries: TimeSeriesDataPoint[];
  appliedFilters: {
    dateRange: string;
    startDate?: string;
    endDate?: string;
    tagIds?: string[];
    categoryIds?: string[];
    statuses?: string[];
  };
}

export interface EnhancedAnalyticsFilters {
  dateRange?: "7d" | "30d" | "custom";
  startDate?: string;
  endDate?: string;
  tagIds?: string[];
  categoryIds?: string[];
  status?: string[];
}

export const getEnhancedCampaignAnalytics = async (
  campaignId: string,
  filters?: EnhancedAnalyticsFilters,
): Promise<EnhancedCampaignAnalytics> => {
  try {
    const params = new URLSearchParams();
    if (filters?.dateRange) params.append("dateRange", filters.dateRange);
    if (filters?.startDate) params.append("startDate", filters.startDate);
    if (filters?.endDate) params.append("endDate", filters.endDate);
    if (filters?.tagIds) {
      filters.tagIds.forEach((id) => params.append("tagIds", id));
    }
    if (filters?.categoryIds) {
      filters.categoryIds.forEach((id) => params.append("categoryIds", id));
    }
    if (filters?.status) {
      filters.status.forEach((s) => params.append("status", s));
    }

    const queryString = params.toString();
    const url = `/api/analytics/campaigns/${campaignId}/analytics/enhanced${
      queryString ? `?${queryString}` : ""
    }`;
    const resp = await emailClient.get(url);
    return resp.data?.data || resp.data;
  } catch (error: any) {
    console.error("Failed to fetch enhanced campaign analytics:", error);
    throw error;
  }
};

// Reoon Verification Analytics
export interface ReoonVerificationAnalytics {
  used: boolean;
  totalVerified: number;
  breakdown: {
    valid: number;
    invalid: number;
    risky: number;
    catchAll: number;
    unknown: number;
  };
  percentages: {
    valid: number;
    invalid: number;
    risky: number;
    catchAll: number;
    unknown: number;
  };
  flags: {
    disposable: number;
    spamtrap: number;
    roleAccount: number;
    inboxFull: number;
    disabled: number;
    smtpConnectable: number;
    mxValid: number;
  };
  lastVerifiedAt: string | null;
  mode: string | null;
  creditsUsed: number;
}

export const getReoonVerificationAnalytics = async (
  campaignId: string,
): Promise<ReoonVerificationAnalytics> => {
  try {
    const resp = await emailClient.get(
      `/api/analytics/campaigns/${campaignId}/analytics/reoon`,
    );
    return resp.data?.data || resp.data;
  } catch (error: any) {
    console.error("Failed to fetch Reoon verification analytics:", error);
    throw error;
  }
};

// ============ LISTS API ============

export interface EmailList {
  id: string;
  name: string;
  description?: string;
  contactCount: number;
  createdAt: string;
  updatedAt: string;
  count?: number;
}

export const getLists = async (
  page: number = 1,
  limit: number = 50,
): Promise<{
  data: {
    lists: EmailList[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  };
}> => {
  try {
    const response = await emailClient.get("/api/lists", {
      params: { page, limit },
    });
    const body = response.data;
    const inner = body?.data ?? body;
    return {
      data: {
        lists: inner?.lists ?? [],
        pagination: inner?.pagination ?? {
          page,
          limit,
          total: 0,
          totalPages: 0,
        },
      },
    };
  } catch (error: any) {
    console.error("Failed to fetch lists:", error);
    throw error;
  }
};

export const getListById = async (listId: string): Promise<EmailList> => {
  try {
    const response = await emailClient.get(`/api/lists/${listId}`);
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to fetch list:", error);
    throw error;
  }
};

export const createList = async (listData: {
  name: string;
  description?: string;
}): Promise<EmailList> => {
  try {
    const response = await emailClient.post("/api/lists", listData);
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to create list:", error);
    throw error;
  }
};

export const updateList = async (
  listId: string,
  listData: { name?: string; description?: string },
): Promise<EmailList> => {
  try {
    const response = await emailClient.put(`/api/lists/${listId}`, listData);
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to update list:", error);
    throw error;
  }
};

export const deleteList = async (listId: string): Promise<void> => {
  try {
    await emailClient.delete(`/api/lists/${listId}`);
  } catch (error: any) {
    console.error("Failed to delete list:", error);
    throw error;
  }
};

export const addContactsToList = async (
  listId: string,
  leadIds: string[],
): Promise<{ added: number; skipped: number; total: number }> => {
  try {
    const response = await emailClient.post(`/api/lists/${listId}/contacts`, {
      leadIds,
    });
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to add contacts to list:", error);
    throw error;
  }
};

export const removeContactsFromList = async (
  listId: string,
  leadIds: string[],
): Promise<{ removed: number }> => {
  try {
    const response = await emailClient.delete(`/api/lists/${listId}/contacts`, {
      data: { leadIds },
    });
    return response.data?.data || response.data;
  } catch (error: any) {
    console.error("Failed to remove contacts from list:", error);
    throw error;
  }
};

export const getListContacts = async (
  listId: string,
  page: number = 1,
  limit: number = 50,
): Promise<{
  data: {
    contacts: Array<{
      id: string;
      email: string;
      name?: string;
      status: string;
      addedAt: string;
    }>;
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  };
}> => {
  try {
    const response = await emailClient.get(`/api/lists/${listId}/contacts`, {
      params: { page, limit },
    });
    return response.data || { data: { contacts: [], pagination: {} } };
  } catch (error: any) {
    console.error("Failed to fetch list contacts:", error);
    throw error;
  }
};

export const filterLeadsByCriteria = async (filters: {
  tagIds?: string[];
  categoryIds?: string[];
  campaignIds?: string[];
  statuses?: string[];
  /** Union across selected lists; combined with other filters using AND */
  listIds?: string[];
  excludeTagIds?: string[];
  excludeCategoryIds?: string[];
  excludeCampaignIds?: string[];
  excludeStatuses?: string[];
  excludeListIds?: string[];
}): Promise<{ data: { leadIds: string[]; count: number; total: number } }> => {
  try {
    const response = await emailClient.post("/api/lists/filter-leads", filters);
    return response.data || { data: { leadIds: [], count: 0, total: 0 } };
  } catch (error: any) {
    console.error("Failed to filter leads:", error);
    throw error;
  }
};

export interface FilterOptions {
  categories: Array<{ id: string; name: string; color: string; count: number }>;
  tags: Array<{ id: string; name: string; color: string; count: number }>;
  campaigns: Array<{ id: string; name: string; count: number }>;
  statuses: Array<{ value: string; label: string; count: number }>;
}

export const getFilterOptions = async (filters?: {
  categoryIds?: string[];
  tagIds?: string[];
  campaignIds?: string[];
  statuses?: string[];
  listIds?: string[];
  excludeCategoryIds?: string[];
  excludeTagIds?: string[];
  excludeCampaignIds?: string[];
  excludeListIds?: string[];
  excludeStatuses?: string[];
}): Promise<FilterOptions> => {
  try {
    const params = new URLSearchParams();
    const append = (key: string, values?: string[]) => {
      if (values && values.length > 0) params.append(key, values.join(","));
    };
    append("categoryIds", filters?.categoryIds);
    append("tagIds", filters?.tagIds);
    append("campaignIds", filters?.campaignIds);
    append("statuses", filters?.statuses);
    append("listIds", filters?.listIds);
    append("excludeCategoryIds", filters?.excludeCategoryIds);
    append("excludeTagIds", filters?.excludeTagIds);
    append("excludeCampaignIds", filters?.excludeCampaignIds);
    append("excludeListIds", filters?.excludeListIds);
    append("excludeStatuses", filters?.excludeStatuses);
    const response = await emailClient.get<{ data: FilterOptions }>(
      `/api/leads/filter-options?${params.toString()}`,
    );
    return (
      response.data?.data || {
        categories: [],
        tags: [],
        campaigns: [],
        statuses: [],
      }
    );
  } catch (error: any) {
    console.error("Failed to fetch filter options:", error);
    throw error;
  }
};

/**
 * Bulk Upload Job API
 */

export interface BulkUploadJobStatus {
  jobId: string;
  status: "pending" | "processing" | "completed" | "failed";
  totalRows: number;
  processedRows: number;
  progress: number;
  result?: {
    statistics?: {
      total: number;
      valid: number;
      invalid: number;
      duplicatesInBatch: number;
      duplicatesInDatabase: number;
      created: number;
      updated: number;
      skipped: number;
      invalidEmails: string[];
      duplicateEmails: string[];
    };
    leadIds?: string[];
  };
  error?: string;
  errorDetails?: any;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
}

/**
 * Preview which emails already exist so bulk upload can show new vs update counts.
 */
export const checkExistingLeadEmails = async (
  emails: string[],
): Promise<{
  existing: string[];
  newEmails: string[];
  existingCount: number;
  newCount: number;
}> => {
  const response = await emailClient.post("/api/leads/check-existing-emails", {
    emails,
  });
  const data = response.data?.data ?? {};
  return {
    existing: Array.isArray(data.existing) ? data.existing : [],
    newEmails: Array.isArray(data.newEmails) ? data.newEmails : [],
    existingCount: Number(data.existingCount) || 0,
    newCount: Number(data.newCount) || 0,
  };
};

/**
 * Create a bulk upload job (chunked for large CSVs to avoid 413 body limits).
 * Flow: init → N× chunk (500 rows) → complete.
 */
export const createBulkUploadJob = async (
  csvData: Record<string, any>[],
  options?: {
    tags?: string[];
    categories?: string[];
    /** Preferred for bulk upload — matches server-side assignment by ID (single-lead create) */
    tagIds?: string[];
    categoryIds?: string[];
    listIds?: string[];
  },
  onChunkProgress?: (progress: {
    phase: "init" | "uploading" | "complete";
    uploadedRows: number;
    totalRows: number;
  }) => void,
): Promise<{ jobId: string; status: string; totalRows: number }> => {
  const CHUNK_SIZE = 500;
  const meta = {
    tags: options?.tags || [],
    categories: options?.categories || [],
    tagIds: options?.tagIds || [],
    categoryIds: options?.categoryIds || [],
    listIds: options?.listIds || [],
  };

  let jobId: string | undefined;

  try {
    onChunkProgress?.({
      phase: "init",
      uploadedRows: 0,
      totalRows: csvData.length,
    });

    const initResponse = await emailClient.post<{
      success: boolean;
      data: {
        jobId: string;
        status: string;
        totalRows: number;
        chunkMaxRows?: number;
        message: string;
      };
    }>("/api/leads/bulk-upload/init", {
      totalRows: csvData.length,
      ...meta,
    });

    jobId = initResponse.data.data.jobId;
    const chunkMaxRows = Math.min(
      initResponse.data.data.chunkMaxRows || CHUNK_SIZE,
      CHUNK_SIZE,
    );

    let uploadedRows = 0;
    for (let i = 0; i < csvData.length; i += chunkMaxRows) {
      const chunk = csvData.slice(i, i + chunkMaxRows);
      await emailClient.post(`/api/leads/bulk-upload/${jobId}/chunk`, {
        csvData: chunk,
      });
      uploadedRows += chunk.length;
      onChunkProgress?.({
        phase: "uploading",
        uploadedRows,
        totalRows: csvData.length,
      });
    }

    const completeResponse = await emailClient.post<{
      success: boolean;
      data: {
        jobId: string;
        status: string;
        totalRows: number;
        message: string;
      };
    }>(`/api/leads/bulk-upload/${jobId}/complete`, {});

    onChunkProgress?.({
      phase: "complete",
      uploadedRows: csvData.length,
      totalRows: csvData.length,
    });

    return completeResponse.data.data;
  } catch (error: any) {
    if (jobId) {
      try {
        await emailClient.post(`/api/leads/bulk-upload/${jobId}/cancel`, {
          reason: "Client upload failed mid-transfer",
        });
      } catch {
        // Best-effort cleanup so a stuck pending job does not block the next upload
      }
    }
    console.error("Failed to create bulk upload job:", error);
    throw error;
  }
};
/**
 * Get bulk upload job status
 */
export const getBulkUploadJobStatus = async (
  jobId: string,
): Promise<BulkUploadJobStatus> => {
  try {
    const response = await emailClient.get<{
      success: boolean;
      data: BulkUploadJobStatus;
    }>(`/api/leads/bulk-upload/${jobId}`);
    return response.data.data;
  } catch (error: any) {
    console.error("Failed to get bulk upload job status:", error);
    throw error;
  }
};

/**
 * Check for active bulk upload jobs for current user
 */
export const checkActiveBulkUploadJobs = async (): Promise<{
  hasActiveJobs: boolean;
  activeJobs: Array<{
    jobId: string;
    status: string;
    totalRows: number;
    processedRows: number;
    progress: number;
    createdAt: string;
  }>;
}> => {
  try {
    const response = await emailClient.get<{
      success: boolean;
      data: {
        hasActiveJobs: boolean;
        activeJobs: Array<{
          jobId: string;
          status: string;
          totalRows: number;
          processedRows: number;
          progress: number;
          createdAt: string;
        }>;
      };
    }>("/api/leads/bulk-upload/active");
    return response.data.data;
  } catch (error: any) {
    console.error("Failed to check active bulk upload jobs:", error);
    throw error;
  }
};

export const getCampaignWebhookStatus = async (
  domainId: string,
  campaignId: string,
): Promise<{
  enabled: boolean;
  isContinuous?: boolean;
  publicToken?: string;
  webhookUrl?: string;
  createdAt?: string;
  lastRotatedAt?: string;
  holdMinutes?: number;
  queueDelayMinutes?: number;
}> => {
  const response = await emailClient.get(
    `/api/domains/${domainId}/campaigns/${campaignId}/webhook`,
  );
  return response.data?.data;
};

export const enableOrRotateCampaignWebhook = async (
  domainId: string,
  campaignId: string,
  rotate = false,
): Promise<{
  enabled: true;
  publicToken: string;
  ingestSecret: string;
  webhookUrl: string;
  holdMinutes?: number;
  queueDelayMinutes: number;
}> => {
  const response = await emailClient.post(
    `/api/domains/${domainId}/campaigns/${campaignId}/webhook`,
    { rotate },
  );
  return response.data?.data;
};

export const disableCampaignWebhook = async (
  domainId: string,
  campaignId: string,
): Promise<void> => {
  await emailClient.delete(
    `/api/domains/${domainId}/campaigns/${campaignId}/webhook`,
  );
};

/** Record a lifecycle engine signal (e.g. pdf_exported) for the daily notification worker. */
export const recordLifecycleEvent = async (
  eventKey: string,
  metadata?: Record<string, unknown>,
): Promise<void> => {
  await emailClient.post("/api/lifecycle/events", { eventKey, metadata });
};

/** Unified inbox (Unibox) */
export type InboxReplyCategory =
  | "hot"
  | "warm"
  | "ooo"
  | "not_interested"
  | "unsubscribe"
  | "other";

export type InboxListCategory = InboxReplyCategory | "all" | "interested" | "replied";

export type InboxThreadSummary = {
  id: string;
  campaignId: string;
  campaignName: string;
  leadId: string;
  leadEmail: string;
  leadName: string | null;
  senderId: string;
  senderEmail: string | null;
  subject: string;
  replyCategory: InboxReplyCategory;
  categorySource: "auto" | "manual";
  status: "open" | "closed";
  isRead: boolean;
  lastMessageAt: string | null;
  lastInboundAt: string | null;
  matchedSequenceStep: number | null;
};

export type InboxMessage = {
  id: string;
  direction: "inbound" | "outbound";
  fromEmail: string;
  toEmail: string;
  subject: string;
  bodyText: string | null;
  bodyHtml: string | null;
  inReplyTo?: string | null;
  referencesHeader?: string | null;
  rfcMessageId?: string | null;
  sentAt: string | null;
  receivedAt: string | null;
  createdAt: string;
};

export type InboxSequenceStep = {
  id: string;
  sequenceStepIndex: number;
  subject: string;
  status: string;
  sentAt: string | null;
  openedAt: string | null;
  readAt: string | null;
  clickedAt: string | null;
  repliedAt: string | null;
  bouncedAt: string | null;
  isReplyStep: boolean;
};

export type InboxThreadDetail = {
  thread: InboxThreadSummary & {
    leadStatus: string | null;
    senderDisplayName: string | null;
    matchedQueueId: string | null;
    sequenceStatus?: string | null;
    sequenceStoppedReason?: string | null;
    sequenceNextSendTime?: string | null;
    opportunityStatus?: string | null;
    opportunitySource?: string | null;
    meetingBookedAt?: string | null;
  };
  messages: InboxMessage[];
  sequenceTimeline: InboxSequenceStep[];
};

export const listInboxThreads = async (filters?: {
  category?: string;
  campaignId?: string;
  senderId?: string;
  unreadOnly?: boolean;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{
  threads: InboxThreadSummary[];
  pagination: { page: number; limit: number; total: number; pages: number };
}> => {
  const params = new URLSearchParams();
  if (filters?.category && filters.category !== "all") {
    params.set("category", filters.category);
  }
  if (filters?.campaignId) params.set("campaignId", filters.campaignId);
  if (filters?.senderId) params.set("senderId", filters.senderId);
  if (filters?.unreadOnly) params.set("unreadOnly", "true");
  if (filters?.search) params.set("search", filters.search);
  params.set("page", String(filters?.page || 1));
  params.set("limit", String(filters?.limit || 50));

  const response = await emailClient.get(
    `/api/inbox/threads?${params.toString()}`,
  );
  return (
    response.data?.data || {
      threads: [],
      pagination: { page: 1, limit: 50, total: 0, pages: 0 },
    }
  );
};

export const getInboxThread = async (
  threadId: string,
): Promise<InboxThreadDetail> => {
  const response = await emailClient.get(`/api/inbox/threads/${threadId}`);
  return response.data?.data;
};

export const markInboxThreadRead = async (
  threadId: string,
  isRead = true,
): Promise<{ id: string; isRead: boolean }> => {
  const response = await emailClient.post(
    `/api/inbox/threads/${threadId}/read`,
    { isRead },
  );
  return response.data?.data;
};

export const updateInboxThreadCategory = async (
  threadId: string,
  replyCategory: InboxReplyCategory,
): Promise<{
  id: string;
  replyCategory: InboxReplyCategory;
  categorySource: string;
}> => {
  const response = await emailClient.patch(
    `/api/inbox/threads/${threadId}/category`,
    { replyCategory },
  );
  return response.data?.data;
};

export type InboxOpportunityStatus =
  | "interested"
  | "meeting_booked"
  | "won"
  | "lost"
  | "not_interested";

export const updateInboxThreadOpportunity = async (
  threadId: string,
  opportunityStatus: InboxOpportunityStatus,
): Promise<{
  threadId: string;
  opportunityStatus: InboxOpportunityStatus;
  opportunitySource: "manual";
  meetingBookedAt: string | null;
}> => {
  const response = await emailClient.patch(
    `/api/inbox/threads/${threadId}/opportunity`,
    { opportunityStatus },
  );
  return response.data?.data;
};

export const resumeInboxOooHold = async (
  threadId: string,
): Promise<{ id: string; resumed: boolean }> => {
  const response = await emailClient.post(
    `/api/inbox/threads/${threadId}/resume-sequence`,
    {},
  );
  return response.data?.data;
};

export const sendInboxReply = async (
  threadId: string,
  payload: { bodyText?: string; bodyHtml?: string; subject?: string },
): Promise<{ message: InboxMessage }> => {
  const response = await emailClient.post(
    `/api/inbox/threads/${threadId}/reply`,
    payload,
  );
  return response.data?.data;
};

export default emailClient;
