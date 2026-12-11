"use client";

import {
  Braces,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Dices,
  Eye,
  FileText,
  LayoutTemplate,
  Loader2,
  Plus,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import emailClient, {
  deriveLeadNamesFromFullName,
  generateAISpintax,
  getCampaignById,
  getEmailServiceErrorMessage,
  sendTestEmail,
  type AISpintaxSuggestion,
  type Lead,
} from "@/utils/api/emailClient";

import DesignEditor from "./DesignEditor";
import { EmailAssetLibraryModal } from "./EmailAssetLibraryModal";
import {
  extractInlineAssetIds,
  getEmailAssetPreviewUrl,
  hydrateEmailHtmlAssetSrcs,
  MAX_EMAIL_ATTACHMENTS,
  normalizeEmailHtmlAssetSrcs,
  type EmailAttachmentRef,
  type EmailLibraryAsset,
} from "@/utils/api/emailAssets";
import EmailQualityPanel from "./EmailQualityPanel";
import EmailTemplatePickerModal from "./EmailTemplatePickerModal";
import {
  isStructuredHtmlEmail,
  textToSimpleEditorHtml,
} from "./emailTemplateTextUtils";
import type { BodyEditorMode } from "./emailTemplateTypes";
import HtmlEditorWithPreview from "./HtmlEditorWithPreview";
import { MergeHighlightInput } from "./MergeHighlightInput";
import {
  PersonalizationHoverTrigger,
  lookupSampleValue,
  useAnchoredCoveragePopover,
  type NameSplitCoverageAction,
} from "./PersonalizationCoveragePopover";
import {
  PREVIEW_SAMPLE_LEADS,
  applyDerivedNamesToLead,
  buildCompositeLeadForPreview,
  buildPreviewLeadRecordFromCampaignLead,
  computePersonalizationCoverage,
  extractUsedMergeVariables,
  getCoverageStatus,
  getNameSplitEligibleLeads,
  getNameSplitPreviewExamples,
  getPreviewLeadDisplayLabel,
  lookupTokenCoverage,
  mergeVariableLists,
  normalizeMergeFieldKey,
  resolveMergeTagsAndSpintax,
  wrapEmailPreviewDocument,
  type PersonalizationTokenCoverage,
} from "./htmlPreviewUtils";
import { type SpintaxPackId } from "./spintaxUtils";
import {
  bodyAlreadyHasComplianceFooter,
  campaignComplianceFooterPreviewHtml,
  UnsubscribeLinkEditor,
} from "./UnsubscribeLinkEditor";

export type { UserEmailTemplateRow } from "./emailTemplateTypes";
export type { BodyEditorMode } from "./emailTemplateTypes";

/** Temporarily hide template picker, save-as-template, and create-from-scratch controls. */
const SHOW_EMAIL_TEMPLATE_CONTROLS = false;

type RightPanel = "simple" | "html";

type TestSenderOption = {
  id: string;
  email: string;
  displayName?: string | null;
  provider?: string;
};

function sampleValueForVariable(
  field: string,
  samples: Record<string, string> | undefined,
): string {
  if (!samples) return "";
  if (samples[field] != null && samples[field] !== "") return samples[field];
  const nk = normalizeMergeFieldKey(field);
  for (const [key, value] of Object.entries(samples)) {
    if (normalizeMergeFieldKey(key) === nk && value) return value;
  }
  return "";
}

function formatPreviewRecipientLine(lead: Record<string, string>): string {
  const email = lead.email || "preview@example.com";
  const name =
    lead.name?.trim() ||
    [lead.firstName || lead.first_name, lead.lastName || lead.last_name]
      .filter(Boolean)
      .join(" ")
      .trim() ||
    "Sample recipient";
  return `${name} <${email}>`;
}

/** Split user-selected text into spintax option rows (modal prefill). */
function splitCapturedTextIntoSpintaxOptions(raw: string): string[] {
  const t = raw.trim();
  if (!t) return [];
  if (t.includes("|")) {
    return t
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const byLine = t
    .split(/\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (byLine.length > 1) return byLine;
  const byComma = t
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (byComma.length > 1) return byComma;
  return [t];
}

const HTML_STARTER = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-family:system-ui,sans-serif;max-width:600px;margin:0 auto;">
  <tr><td style="padding:24px;">
    <p style="margin:0 0 12px;font-size:16px;color:#0f172a;">Hi {{name}},</p>
    <p style="margin:0;font-size:15px;line-height:1.6;color:#334155;">Edit this HTML to build your email.</p>
  </td></tr>
</table>`;

export interface CreateEmailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  domainId: string;
  /** Campaign id used for sending test emails from the composer. */
  campaignId?: string | null;
  excludeCampaignId?: string | null;
  /** Merge tags from CSV columns + built-ins are merged automatically */
  availableVariables: string[];
  /** Optional sample values for Personalize / token hover tooltips. */
  tokenSampleValues?: Record<string, string>;
  /** Per-token coverage across campaign leads (warning only — not blocking). */
  tokenCoverage?: Record<string, PersonalizationTokenCoverage>;
  /** Campaign leads used for inbox preview (real merge values). */
  previewLeads?: Lead[];
  /** Called after first/last names are derived so parent coverage stays in sync. */
  onPreviewLeadsChange?: (leads: Lead[]) => void;
  seedSubject: string;
  seedPreviewText?: string;
  seedUseSpintax: boolean;
  seedSpintaxPackId: SpintaxPackId;
  seedStrictGrammarMode: boolean;
  /** Current campaign body when opening the modal */
  seedHtml: string;
  seedBodyEditor: BodyEditorMode;
  seedAttachments?: EmailAttachmentRef[];
  /** True when opening from &quot;Edit email&quot; on the builder — jump into the composer */
  openDirectlyToEditor: boolean;
  onUnsubscribeAcknowledged?: () => void;
  onApply: (payload: {
    subject: string;
    previewText: string;
    htmlContent: string;
    bodyEditor: BodyEditorMode;
    useSpintax: boolean;
    spintaxPackId: SpintaxPackId;
    strictGrammarMode: boolean;
    attachments: EmailAttachmentRef[];
  }) => void;
}

export default function CreateEmailModal({
  open,
  onOpenChange,
  domainId,
  campaignId,
  excludeCampaignId,
  availableVariables,
  tokenSampleValues,
  tokenCoverage,
  previewLeads = [],
  onPreviewLeadsChange,
  seedSubject,
  seedPreviewText,
  seedUseSpintax,
  seedSpintaxPackId,
  seedStrictGrammarMode,
  seedHtml,
  seedBodyEditor,
  seedAttachments = [],
  openDirectlyToEditor,
  onUnsubscribeAcknowledged,
  onApply,
}: CreateEmailModalProps) {
  const [rightPanel, setRightPanel] = useState<RightPanel>("simple");
  const [draftHtml, setDraftHtml] = useState("");
  const [draftBodyEditor, setDraftBodyEditor] =
    useState<BodyEditorMode>("simple");
  const [draftSubject, setDraftSubject] = useState("");
  const [draftPreviewText, setDraftPreviewText] = useState("");
  const [draftUseSpintax, setDraftUseSpintax] = useState(false);
  const [draftSpintaxPackId, setDraftSpintaxPackId] =
    useState<SpintaxPackId>("general");
  const [draftStrictGrammarMode, setDraftStrictGrammarMode] = useState(false);
  const [draftAttachments, setDraftAttachments] = useState<EmailAttachmentRef[]>(
    []
  );
  const [assetLibraryOpen, setAssetLibraryOpen] = useState(false);
  const [assetLibraryMode, setAssetLibraryMode] = useState<"attach" | "insert">(
    "attach"
  );
  const [unsubscribeLinkText, setUnsubscribeLinkText] = useState("Unsubscribe");

  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [inboxPreviewOpen, setInboxPreviewOpen] = useState(false);
  const [inboxPreviewLeadIndex, setInboxPreviewLeadIndex] = useState(0);
  const inboxPreviewIframeRef = useRef<HTMLIFrameElement>(null);
  const {
    showAt: showInboxCoverage,
    hide: hideInboxCoverage,
    portal: inboxCoveragePortal,
  } = useAnchoredCoveragePopover();

  const [sendTestOpen, setSendTestOpen] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState("");
  const [testSenderId, setTestSenderId] = useState("");
  const [testSenders, setTestSenders] = useState<TestSenderOption[]>([]);
  const [loadingTestSenders, setLoadingTestSenders] = useState(false);
  const [testVariableValues, setTestVariableValues] = useState<
    Record<string, string>
  >({});
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [saveTemplateName, setSaveTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [fallbackModalOpen, setFallbackModalOpen] = useState(false);
  const [fallbackVariable, setFallbackVariable] = useState("{{firstName}}");
  const [fallbackText, setFallbackText] = useState("");
  const [deriveNamesOpen, setDeriveNamesOpen] = useState(false);
  const [deriveNamesSubmitting, setDeriveNamesSubmitting] = useState(false);
  const [localPreviewLeads, setLocalPreviewLeads] = useState<Lead[]>(previewLeads);
  const [localTokenCoverage, setLocalTokenCoverage] = useState<
    Record<string, PersonalizationTokenCoverage> | undefined
  >(tokenCoverage);

  const [editingFallbackToken, setEditingFallbackToken] = useState<{
    token: string;
    occurrenceIndex: number;
  } | null>(null);
  const [spintaxModalOpen, setSpintaxModalOpen] = useState(false);
  const [aiSpintaxLoading, setAiSpintaxLoading] = useState(false);
  const [aiSpintaxSuggestions, setAiSpintaxSuggestions] = useState<
    Array<AISpintaxSuggestion & { id: string; applied: boolean }>
  >([]);
  const [inboxCheckOpen, setInboxCheckOpen] = useState(false);
  const [manualSpintaxOptions, setManualSpintaxOptions] = useState<string[]>([
    "Hi",
    "Hello",
    "Hey",
  ]);
  const [editingSpintaxToken, setEditingSpintaxToken] = useState<{
    token: string;
    occurrenceIndex: number;
  } | null>(null);

  const [variableSearch, setVariableSearch] = useState("");
  const [showVariablePanel, setShowVariablePanel] = useState(false);
  const variablePanelRef = useRef<HTMLDivElement>(null);
  /** Snapshot from editor/HTML textarea when toolbar opens (selection is lost on focus otherwise). */
  const pendingComposerSelectionRef = useRef("");
  const pendingReplaceSelectionRef = useRef(false);
  const pendingHtmlSelectionRangeRef = useRef<{
    start: number;
    end: number;
  } | null>(null);
  /** Subject / preview cursor range captured before Personalize steals focus. */
  const pendingPlainSelectionRangeRef = useRef<{
    start: number;
    end: number;
  } | null>(null);
  type ComposerInsertTarget = "subject" | "preview" | "body";
  const pendingInsertTargetRef = useRef<ComposerInsertTarget>("body");
  /** Last focused composer field — used if activeElement is already gone. */
  const lastComposerFieldRef = useRef<ComposerInsertTarget>("body");

  const tokenCoverageRef = useRef(localTokenCoverage);
  const tokenSampleRef = useRef(tokenSampleValues);
  const nameSplitActionRef = useRef<NameSplitCoverageAction | null>(null);
  tokenCoverageRef.current = localTokenCoverage;
  tokenSampleRef.current = tokenSampleValues;

  useEffect(() => {
    setLocalPreviewLeads(previewLeads);
  }, [previewLeads]);

  useEffect(() => {
    const eligible = getNameSplitEligibleLeads(previewLeads);
    if (eligible.length === 0) {
      setLocalTokenCoverage(tokenCoverage);
      return;
    }
    // Include first/last coverage even before those columns exist on leads,
    // so Personalize chips show as missing with the create CTA.
    const fields = Array.from(
      new Set([
        ...Object.keys(tokenCoverage || {}),
        ...(availableVariables || []),
        "first_name",
        "last_name",
        "firstName",
        "lastName",
      ])
    );
    setLocalTokenCoverage(
      computePersonalizationCoverage(previewLeads, fields)
    );
  }, [availableVariables, previewLeads, tokenCoverage]);

  const nameSplitEligibleLeads = useMemo(
    () => getNameSplitEligibleLeads(localPreviewLeads),
    [localPreviewLeads]
  );

  const nameSplitPreviewExamples = useMemo(
    () => getNameSplitPreviewExamples(localPreviewLeads, 5),
    [localPreviewLeads]
  );

  const requestDeriveNames = useCallback(() => {
    setDeriveNamesOpen(true);
  }, []);

  const nameSplitAction = useMemo<NameSplitCoverageAction | null>(() => {
    if (nameSplitEligibleLeads.length === 0) return null;
    return {
      eligibleCount: nameSplitEligibleLeads.length,
      onRequestDerive: requestDeriveNames,
      examples: nameSplitPreviewExamples,
    };
  }, [
    nameSplitEligibleLeads.length,
    nameSplitPreviewExamples,
    requestDeriveNames,
  ]);

  nameSplitActionRef.current = nameSplitAction;

  const handleConfirmDeriveNames = useCallback(async () => {
    const eligible = getNameSplitEligibleLeads(localPreviewLeads);
    const leadIds = eligible
      .map((lead) => String(lead.id ?? ""))
      .filter(Boolean);
    if (leadIds.length === 0) {
      setDeriveNamesOpen(false);
      return;
    }

    setDeriveNamesSubmitting(true);
    try {
      const result = await deriveLeadNamesFromFullName(leadIds);
      const updatedIdSet = new Set(
        (result.updatedLeadIds || []).map((id) => String(id))
      );
      const nextLeads = localPreviewLeads.map((lead) =>
        updatedIdSet.has(String(lead.id ?? ""))
          ? applyDerivedNamesToLead(lead)
          : lead
      );
      setLocalPreviewLeads(nextLeads);
      onPreviewLeadsChange?.(nextLeads);

      const coverageFields = Array.from(
        new Set([
          ...(availableVariables || []),
          "first_name",
          "last_name",
          "firstName",
          "lastName",
        ])
      );
      setLocalTokenCoverage(
        computePersonalizationCoverage(nextLeads, coverageFields)
      );

      if (result.updated > 0) {
        toast.success(
          `Created first/last name for ${result.updated.toLocaleString()} lead${
            result.updated === 1 ? "" : "s"
          }`
        );
      } else {
        toast("No leads needed an update");
      }
      setDeriveNamesOpen(false);
    } catch (error: any) {
      toast.error(
        getEmailServiceErrorMessage(
          error,
          "Failed to create first/last names from full name"
        )
      );
    } finally {
      setDeriveNamesSubmitting(false);
    }
  }, [availableVariables, localPreviewLeads, onPreviewLeadsChange]);

  const clearPendingInsertSelection = useCallback(() => {
    pendingComposerSelectionRef.current = "";
    pendingReplaceSelectionRef.current = false;
    pendingHtmlSelectionRangeRef.current = null;
    pendingPlainSelectionRangeRef.current = null;
  }, []);

  const rememberPlainFieldFocus = useCallback(
    (target: "subject" | "preview", el: HTMLInputElement) => {
      lastComposerFieldRef.current = target;
      pendingInsertTargetRef.current = target;
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      pendingPlainSelectionRangeRef.current = { start, end };
      if (end > start) {
        pendingComposerSelectionRef.current = el.value.slice(start, end);
        pendingReplaceSelectionRef.current = true;
      } else {
        pendingComposerSelectionRef.current = "";
        pendingReplaceSelectionRef.current = false;
      }
    },
    [],
  );

  const captureBodySelection = useCallback(() => {
    pendingInsertTargetRef.current = "body";
    lastComposerFieldRef.current = "body";
    pendingPlainSelectionRangeRef.current = null;

    const ta = document.getElementById(
      "codeEditor",
    ) as HTMLTextAreaElement | null;
    if (ta && ta.selectionEnd > ta.selectionStart) {
      pendingComposerSelectionRef.current = ta.value.slice(
        ta.selectionStart,
        ta.selectionEnd,
      );
      pendingReplaceSelectionRef.current = true;
      pendingHtmlSelectionRangeRef.current = {
        start: ta.selectionStart,
        end: ta.selectionEnd,
      };
      return;
    }
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && sel.toString().length > 0) {
      const node = sel.anchorNode;
      const el =
        node?.nodeType === Node.TEXT_NODE
          ? (node.parentElement as Element | null)
          : (node as Element | null);
      if (el?.closest?.(".ProseMirror")) {
        pendingComposerSelectionRef.current = sel.toString();
        pendingReplaceSelectionRef.current = true;
        return;
      }
    }
    pendingComposerSelectionRef.current = "";
    pendingReplaceSelectionRef.current = false;
  }, []);

  const captureComposerSelection = useCallback(() => {
    pendingHtmlSelectionRangeRef.current = null;
    pendingPlainSelectionRangeRef.current = null;

    const active = document.activeElement as
      | HTMLInputElement
      | HTMLTextAreaElement
      | null;

    if (
      active &&
      (active.id === "modal-email-subject" || active.id === "modal-email-preview")
    ) {
      const target =
        active.id === "modal-email-subject" ? "subject" : "preview";
      rememberPlainFieldFocus(target, active as HTMLInputElement);
      return;
    }

    const inBodyEditor =
      active?.id === "codeEditor" ||
      Boolean(
        (active as Element | null)?.closest?.(".ProseMirror") ||
          (window.getSelection()?.anchorNode &&
            (window.getSelection()?.anchorNode as Node | null)?.parentElement?.closest?.(
              ".ProseMirror",
            )),
      );
    if (inBodyEditor) {
      captureBodySelection();
      return;
    }

    // Toolbar stole focus — keep last subject/preview target + cursor snap.
    if (
      lastComposerFieldRef.current === "subject" ||
      lastComposerFieldRef.current === "preview"
    ) {
      const inputId =
        lastComposerFieldRef.current === "subject"
          ? "modal-email-subject"
          : "modal-email-preview";
      const input = document.getElementById(inputId) as HTMLInputElement | null;
      if (input) {
        rememberPlainFieldFocus(lastComposerFieldRef.current, input);
        return;
      }
    }

    captureBodySelection();
  }, [captureBodySelection, rememberPlainFieldFocus]);

  const mergeTags = useMemo(() => {
    // No STANDARD_MERGE_TAGS injection — availableVariables already reflects
    // columns present on the campaign's current leads.
    // When leads only have full `name`, offer first_name/last_name so users can
    // create them from the Personalize panel.
    const injectNameParts =
      nameSplitEligibleLeads.length > 0 ? ["first_name", "last_name"] : [];
    const raw = mergeVariableLists(availableVariables, injectNameParts);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
      const inner = item
        .replace(/^\{\{\s*/, "")
        .replace(/\s*\}\}$/, "")
        .trim();
      if (!inner) continue;
      const tag = `{{${inner}}}`;
      if (seen.has(tag)) continue;
      seen.add(tag);
      out.push(tag);
    }
    return out;
  }, [availableVariables, nameSplitEligibleLeads.length]);

  const groupedMergeTags = useMemo(() => {
    const contactKeys = new Set([
      "first_name",
      "firstname",
      "last_name",
      "lastname",
      "title",
      "email",
      "name",
      "phone",
      "website",
      "role",
      "linkedin_url",
      "location",
      "person_summary",
    ]);
    const companyKeys = new Set([
      "company",
      "company_domain",
      "company_website",
      "company_description",
      "company_city",
      "company_country",
      "company_services",
      "industry",
      "company_size",
      "company_summary",
      "growth_stage",
      "ideal_buyer_persona",
    ]);
    const scoreKeys = new Set([
      "intent_score",
      "icp_score",
      "confidence",
      "priority",
      "enrichment_status",
      "pipeline_stage",
    ]);
    const strip = (v: string) =>
      v
        .replace(/^\{\{\s*/, "")
        .replace(/\s*\}\}$/, "")
        .trim();
    const contact: string[] = [];
    const company: string[] = [];
    const scores: string[] = [];
    const outreach: string[] = [];
    for (const tag of mergeTags) {
      const key = strip(tag);
      const nk = key.toLowerCase().replace(/[\s-]+/g, "_");
      if (contactKeys.has(nk) || contactKeys.has(key)) contact.push(tag);
      else if (companyKeys.has(nk) || companyKeys.has(key)) company.push(tag);
      else if (scoreKeys.has(nk) || scoreKeys.has(key)) scores.push(tag);
      else if (mergeTags.length > 8) outreach.push(tag);
      else contact.push(tag);
    }
    if (outreach.length === 0 && company.length === 0 && scores.length === 0) {
      return [{ label: "Fields", tags: mergeTags }];
    }
    return [
      { label: "Contact", tags: contact },
      { label: "Company", tags: company },
      { label: "Scores", tags: scores },
      { label: "Outreach", tags: outreach },
    ].filter((g) => g.tags.length > 0);
  }, [mergeTags]);

  const filteredVariableGroups = useMemo(() => {
    const q = variableSearch.toLowerCase().trim();
    if (!q) return groupedMergeTags;
    return groupedMergeTags
      .map((g) => ({
        ...g,
        tags: g.tags.filter((variable) => variable.toLowerCase().includes(q)),
      }))
      .filter((g) => g.tags.length > 0);
  }, [groupedMergeTags, variableSearch]);

  const shiftInboxPreviewLead = useCallback(
    (delta: number) => {
      const n = localPreviewLeads.length;
      if (n <= 0) return;
      setInboxPreviewLeadIndex((i) => (i + delta + n * 10) % n);
    },
    [localPreviewLeads.length],
  );

  const previewLeadRecords = useMemo(
    () =>
      localPreviewLeads.map((lead) =>
        buildPreviewLeadRecordFromCampaignLead(lead, mergeTags),
      ),
    [localPreviewLeads, mergeTags],
  );

  const hasPreviewLeads = previewLeadRecords.length > 0;

  const inboxPreviewLead = useMemo(() => {
    if (hasPreviewLeads) {
      const idx = Math.min(
        inboxPreviewLeadIndex,
        previewLeadRecords.length - 1,
      );
      return previewLeadRecords[idx];
    }
    return buildCompositeLeadForPreview(inboxPreviewLeadIndex, mergeTags);
  }, [hasPreviewLeads, inboxPreviewLeadIndex, mergeTags, previewLeadRecords]);

  const inboxPreviewResolved = useMemo(
    () => ({
      subject: resolveMergeTagsAndSpintax(
        draftSubject,
        inboxPreviewLead,
        inboxPreviewLeadIndex,
      ),
      previewText: resolveMergeTagsAndSpintax(
        draftPreviewText,
        inboxPreviewLead,
        inboxPreviewLeadIndex,
      ),
      html: resolveMergeTagsAndSpintax(
        draftHtml || "",
        inboxPreviewLead,
        inboxPreviewLeadIndex,
        { htmlContext: true },
      ),
    }),
    [
      draftSubject,
      draftPreviewText,
      draftHtml,
      inboxPreviewLead,
      inboxPreviewLeadIndex,
    ],
  );

  const inboxPreviewBodySrcDoc = useMemo(() => {
    const emptyBody =
      '<p style="margin:0;padding:16px;font-size:13px;line-height:1.5;color:#94a3b8;font-family:system-ui,sans-serif;">No body content yet.</p>';
    const withFooter = (html: string) =>
      bodyAlreadyHasComplianceFooter(html)
        ? html
        : `${html}${campaignComplianceFooterPreviewHtml(unsubscribeLinkText)}`;
    if (hasPreviewLeads) {
      const html = inboxPreviewResolved.html.trim()
        ? inboxPreviewResolved.html
        : emptyBody;
      return wrapEmailPreviewDocument(withFooter(html), false);
    }
    return wrapEmailPreviewDocument(
      withFooter(draftHtml.trim() ? draftHtml : emptyBody),
      true,
      tokenSampleValues,
      localTokenCoverage,
    );
  }, [
    draftHtml,
    unsubscribeLinkText,
    hasPreviewLeads,
    inboxPreviewResolved.html,
    localTokenCoverage,
    tokenSampleValues,
  ]);

  useEffect(() => {
    setInboxPreviewLeadIndex(0);
  }, [localPreviewLeads.length]);

  useEffect(() => {
    if (!inboxPreviewOpen) {
      hideInboxCoverage();
      return;
    }
    const iframe = inboxPreviewIframeRef.current;
    if (!iframe) return;

    let doc: Document | null = null;
    let detach: (() => void) | null = null;

    const attach = () => {
      try {
        doc = iframe.contentDocument;
      } catch {
        doc = null;
      }
      if (!doc) return;

      const onOver = (event: MouseEvent) => {
        const target = event.target as HTMLElement | null;
        const chip = target?.closest<HTMLElement>("[data-merge-field]");
        if (!chip || !doc?.body.contains(chip)) return;
        const field = chip.getAttribute("data-merge-field") || "";
        if (!field) return;
        const map = tokenCoverageRef.current;
        const hasData = Boolean(map && Object.keys(map).length > 0);
        const r = chip.getBoundingClientRect();
        const frame = iframe.getBoundingClientRect();
        showInboxCoverage(
          {
            top: frame.top + r.top,
            left: frame.left + r.left,
            width: r.width,
            height: r.height,
            bottom: frame.top + r.bottom,
            right: frame.left + r.right,
          },
          {
            field,
            sample:
              chip.getAttribute("data-sample") ||
              lookupSampleValue(tokenSampleRef.current, field),
            coverage: hasData ? lookupTokenCoverage(map, field) : null,
            hasCoverageData: hasData,
            nameSplitAction: nameSplitActionRef.current,
          },
        );
      };

      const onOut = (event: MouseEvent) => {
        const related = event.relatedTarget as Node | null;
        const chip = (event.target as HTMLElement | null)?.closest(
          "[data-merge-field]",
        );
        if (chip && related && chip.contains(related)) return;
        hideInboxCoverage();
      };

      doc.addEventListener("mouseover", onOver);
      doc.addEventListener("mouseout", onOut);
      detach = () => {
        doc?.removeEventListener("mouseover", onOver);
        doc?.removeEventListener("mouseout", onOut);
      };
    };

    const onLoad = () => {
      detach?.();
      attach();
    };
    iframe.addEventListener("load", onLoad);
    attach();
    return () => {
      iframe.removeEventListener("load", onLoad);
      detach?.();
      hideInboxCoverage();
    };
  }, [
    inboxPreviewOpen,
    inboxPreviewBodySrcDoc,
    showInboxCoverage,
    hideInboxCoverage,
  ]);

  const effectiveCampaignId = campaignId || excludeCampaignId || null;

  const usedTestVariables = useMemo(
    () =>
      extractUsedMergeVariables(
        draftSubject,
        draftPreviewText,
        draftHtml || "",
      ),
    [draftSubject, draftPreviewText, draftHtml],
  );

  const openSendTestModal = useCallback(async () => {
    if (!effectiveCampaignId) {
      toast.error("Save the campaign before sending a test email");
      return;
    }
    if (!draftSubject.trim() || !(draftHtml || "").trim()) {
      toast.error("Add a subject and email body before sending a test");
      return;
    }

    const defaults = {
      ...(tokenSampleValues || {}),
      ...buildCompositeLeadForPreview(0, mergeTags),
    };
    const nextValues: Record<string, string> = {};
    for (const field of extractUsedMergeVariables(
      draftSubject,
      draftPreviewText,
      draftHtml || "",
    )) {
      nextValues[field] = sampleValueForVariable(field, defaults);
    }
    setTestVariableValues(nextValues);
    setSendTestOpen(true);
    setLoadingTestSenders(true);

    try {
      const [sendersRes, campaign] = await Promise.all([
        emailClient.get("/api/email-senders", {
          params: { page: 1, limit: 100 },
        }),
        getCampaignById(domainId, effectiveCampaignId).catch(() => null),
      ]);
      const all: Array<
        TestSenderOption & { verificationStatus?: string; status?: string }
      > = sendersRes.data?.data?.senders || [];
      const list = all
        .filter(
          (s) => s.status !== "error" && s.verificationStatus === "verified",
        )
        .map((s) => ({
          id: String(s.id),
          email: s.email,
          displayName: s.displayName,
          provider: s.provider,
        }));
      setTestSenders(list);

      const campaignSenderId =
        campaign?.senderId && String(campaign.senderId) !== "0"
          ? String(campaign.senderId)
          : "";
      const senderConfigIds = campaign?.senderConfig?.senderIds?.map(String);
      const preferred =
        (campaignSenderId && list.some((s) => s.id === campaignSenderId)
          ? campaignSenderId
          : null) ||
        senderConfigIds?.find((id) => list.some((s) => s.id === id)) ||
        list[0]?.id ||
        "";
      setTestSenderId(preferred);
    } catch (error: unknown) {
      toast.error(
        getEmailServiceErrorMessage(
          error,
          "Failed to load senders for test email",
        ),
      );
      setTestSenders([]);
      setTestSenderId("");
    } finally {
      setLoadingTestSenders(false);
    }
  }, [
    effectiveCampaignId,
    draftSubject,
    draftPreviewText,
    draftHtml,
    tokenSampleValues,
    mergeTags,
    domainId,
  ]);

  const handleSendTestEmail = useCallback(async () => {
    if (!effectiveCampaignId) {
      toast.error("Save the campaign before sending a test email");
      return;
    }
    const to = testEmailTo.trim();
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      toast.error("Enter a valid test email address");
      return;
    }
    if (!testSenderId) {
      toast.error("Select a sender to send the test from");
      return;
    }
    if (!draftSubject.trim() || !(draftHtml || "").trim()) {
      toast.error("Add a subject and email body before sending a test");
      return;
    }

    const selectedSender = testSenders.find((s) => String(s.id) === String(testSenderId));
    const senderProvider = String(selectedSender?.provider || "").toLowerCase();
    const hasFiles =
      draftAttachments.length > 0 ||
      extractInlineAssetIds(draftHtml).length > 0;
    if (hasFiles && (senderProvider === "outlook" || senderProvider === "zoho")) {
      toast.error(
        `${senderProvider === "outlook" ? "Outlook" : "Zoho"} cannot deliver attachments or inline images. Choose an SES or Gmail sender, or remove files first.`
      );
      return;
    }

    setSendingTestEmail(true);
    try {
      const variables: Record<string, string> = {};
      for (const field of usedTestVariables) {
        variables[field] = (testVariableValues[field] || "").trim();
      }
      const result = await sendTestEmail(domainId, effectiveCampaignId, {
        testEmail: to,
        senderId: testSenderId,
        variables,
        templateSubject: draftSubject,
        templateBody: normalizeEmailHtmlAssetSrcs(draftHtml),
        templatePreviewText: draftPreviewText || undefined,
        unsubscribeLinkText,
        templateAttachments: draftAttachments,
      });
      toast.success(result?.message || `Test email sent to ${to}`);
      setSendTestOpen(false);
    } catch (error: unknown) {
      toast.error(
        getEmailServiceErrorMessage(error, "Failed to send test email"),
      );
    } finally {
      setSendingTestEmail(false);
    }
  }, [
    effectiveCampaignId,
    testEmailTo,
    testSenderId,
    draftSubject,
    draftHtml,
    draftPreviewText,
    draftAttachments,
    usedTestVariables,
    testVariableValues,
    domainId,
    unsubscribeLinkText,
    testSenders,
  ]);

  useEffect(() => {
    if (!open) return;
    clearPendingInsertSelection();
    setDraftSubject(seedSubject || "");
    setDraftPreviewText(seedPreviewText || "");
    setDraftUseSpintax(seedUseSpintax);
    setDraftSpintaxPackId(seedSpintaxPackId || "general");
    setDraftStrictGrammarMode(seedStrictGrammarMode);

    setDraftAttachments(seedAttachments || []);

    const hasSeed = seedHtml.trim().length > 0;
    if (hasSeed || openDirectlyToEditor) {
      const html =
        seedHtml.trim().length > 0
          ? seedHtml
          : seedBodyEditor === "html"
          ? ""
          : "<p></p>";
      const shouldUseHtmlEditor =
        seedBodyEditor === "html" && isStructuredHtmlEmail(html);
      setDraftBodyEditor(shouldUseHtmlEditor ? "html" : "simple");
      setRightPanel(shouldUseHtmlEditor ? "html" : "simple");
      void hydrateEmailHtmlAssetSrcs(html).then((hydrated) => {
        setDraftHtml(hydrated || (shouldUseHtmlEditor ? "" : "<p></p>"));
      });
    } else {
      setDraftHtml("<p></p>");
      setDraftBodyEditor("simple");
      setRightPanel("simple");
    }
    setVariableSearch("");
    setShowVariablePanel(false);
  }, [
    open,
    openDirectlyToEditor,
    seedHtml,
    seedBodyEditor,
    seedSubject,
    seedPreviewText,
    seedUseSpintax,
    seedSpintaxPackId,
    seedStrictGrammarMode,
    seedAttachments,
    clearPendingInsertSelection,
  ]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        variablePanelRef.current &&
        !variablePanelRef.current.contains(event.target as Node)
      ) {
        setShowVariablePanel(false);
        clearPendingInsertSelection();
      }
    };
    if (showVariablePanel) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showVariablePanel, clearPendingInsertSelection]);

  const normalizeVariableToken = (variable: string) =>
    variable
      .replace(/^\{\{\s*/, "")
      .replace(/\s*\}\}$/, "")
      .trim();

  const toMergeTag = (variable: string) => {
    const inner = normalizeVariableToken(variable);
    if (!inner) return "";
    return `{{${inner}}}`;
  };

  const insertTokenIntoPlainField = (
    target: "subject" | "preview",
    token: string,
    successLabel: string,
  ) => {
    const inputId =
      target === "subject" ? "modal-email-subject" : "modal-email-preview";
    const current = target === "subject" ? draftSubject : draftPreviewText;
    const setValue = target === "subject" ? setDraftSubject : setDraftPreviewText;
    const snap = pendingPlainSelectionRangeRef.current;
    const start = snap?.start ?? current.length;
    const end = snap?.end ?? current.length;
    const next = current.slice(0, start) + token + current.slice(end);
    setValue(next);
    pendingPlainSelectionRangeRef.current = null;
    pendingReplaceSelectionRef.current = false;
    pendingComposerSelectionRef.current = "";
    pendingHtmlSelectionRangeRef.current = null;
    setTimeout(() => {
      const el = document.getElementById(inputId) as HTMLInputElement | null;
      if (!el) return;
      const pos = start + token.length;
      el.focus();
      el.setSelectionRange(pos, pos);
      lastComposerFieldRef.current = target;
      pendingInsertTargetRef.current = target;
    }, 0);
    toast.success(successLabel, { duration: 1500 });
  };

  const insertVariable = (variable: string) => {
    const token = toMergeTag(variable);
    if (!token) return;

    const target = pendingInsertTargetRef.current;
    if (target === "subject" || target === "preview") {
      insertTokenIntoPlainField(target, token, `Added ${token}`);
      return;
    }

    if (draftBodyEditor === "simple" || rightPanel === "simple") {
      const replaceSel = pendingReplaceSelectionRef.current;
      pendingReplaceSelectionRef.current = false;
      pendingHtmlSelectionRangeRef.current = null;
      pendingComposerSelectionRef.current = "";
      pendingPlainSelectionRangeRef.current = null;
      const detail =
        replaceSel && token.trim().length > 0
          ? { variable: token, replaceSelection: true as const }
          : token;
      window.dispatchEvent(
        new CustomEvent("totalads:insert-variable", { detail }),
      );
      toast.success(`Added ${token}`, { duration: 1500 });
      return;
    }
    const textarea = document.getElementById(
      "codeEditor",
    ) as HTMLTextAreaElement | null;
    if (textarea) {
      let start = textarea.selectionStart || 0;
      let end = textarea.selectionEnd || 0;
      const snap = pendingHtmlSelectionRangeRef.current;
      if (snap && pendingReplaceSelectionRef.current) {
        start = snap.start;
        end = snap.end;
      }
      pendingHtmlSelectionRangeRef.current = null;
      pendingReplaceSelectionRef.current = false;
      pendingComposerSelectionRef.current = "";
      pendingPlainSelectionRangeRef.current = null;
      const newContent =
        draftHtml.substring(0, start) + token + draftHtml.substring(end);
      setDraftHtml(newContent);
      setTimeout(() => {
        const pos = start + token.length;
        textarea.selectionStart = pos;
        textarea.selectionEnd = pos;
        textarea.focus();
        lastComposerFieldRef.current = "body";
        pendingInsertTargetRef.current = "body";
      }, 0);
      toast.success(`Added ${token}`, { duration: 1500 });
      return;
    }
    pendingReplaceSelectionRef.current = false;
    pendingComposerSelectionRef.current = "";
    pendingPlainSelectionRangeRef.current = null;
    setDraftHtml((draftHtml || "") + token);
  };

  const insertSpintax = (token: string) => {
    const target = pendingInsertTargetRef.current;
    if (target === "subject" || target === "preview") {
      insertTokenIntoPlainField(target, token, "Added spintax");
      return;
    }

    if (draftBodyEditor === "simple" || rightPanel === "simple") {
      const replaceSel = pendingReplaceSelectionRef.current;
      pendingReplaceSelectionRef.current = false;
      pendingHtmlSelectionRangeRef.current = null;
      pendingComposerSelectionRef.current = "";
      pendingPlainSelectionRangeRef.current = null;
      const detail =
        replaceSel && token.trim().length > 0
          ? { token, replaceSelection: true as const }
          : token;
      window.dispatchEvent(
        new CustomEvent("totalads:insert-spintax", { detail }),
      );
      toast.success("Added spintax", { duration: 1500 });
      return;
    }
    const textarea = document.getElementById(
      "codeEditor",
    ) as HTMLTextAreaElement | null;
    if (textarea) {
      let start = textarea.selectionStart || 0;
      let end = textarea.selectionEnd || 0;
      const snap = pendingHtmlSelectionRangeRef.current;
      if (snap && pendingReplaceSelectionRef.current) {
        start = snap.start;
        end = snap.end;
      }
      pendingHtmlSelectionRangeRef.current = null;
      pendingReplaceSelectionRef.current = false;
      pendingComposerSelectionRef.current = "";
      pendingPlainSelectionRangeRef.current = null;
      const newContent =
        draftHtml.substring(0, start) + token + draftHtml.substring(end);
      setDraftHtml(newContent);
      setTimeout(() => {
        const pos = start + token.length;
        textarea.selectionStart = pos;
        textarea.selectionEnd = pos;
        textarea.focus();
        lastComposerFieldRef.current = "body";
        pendingInsertTargetRef.current = "body";
      }, 0);
      toast.success("Added spintax", { duration: 1500 });
      return;
    }
    pendingReplaceSelectionRef.current = false;
    pendingComposerSelectionRef.current = "";
    pendingPlainSelectionRangeRef.current = null;
    setDraftHtml((draftHtml || "") + token);
  };

  const replaceTokenOccurrence = (
    source: string,
    oldToken: string,
    newToken: string,
    occurrenceIndex: number,
  ) => {
    let seen = 0;
    return source.replace(oldToken, (match) => {
      if (seen === occurrenceIndex) {
        seen += 1;
        return newToken;
      }
      seen += 1;
      return match;
    });
  };

  const openFallbackModal = (token?: string, occurrenceIndex: number = 0) => {
    if (token) {
      clearPendingInsertSelection();
      const inner = token.replace(/^\{\{\s*/, "").replace(/\s*\}\}$/, "");
      const [field, fallback] = inner.split("|").map((part) => part.trim());
      const fieldToken = `{{${
        field || normalizeVariableToken(mergeTags[0] || "firstName")
      }}}`;
      setFallbackVariable(fieldToken);
      setFallbackText(fallback || "there");
      setEditingFallbackToken({ token, occurrenceIndex });
    } else {
      const captured = pendingComposerSelectionRef.current.trim();
      pendingComposerSelectionRef.current = "";
      setFallbackVariable(mergeTags[0] || "{{firstName}}");
      setFallbackText(captured);
      setEditingFallbackToken(null);
    }
    setFallbackModalOpen(true);
  };

  const openSpintaxModal = (token?: string, occurrenceIndex: number = 0) => {
    if (token) {
      clearPendingInsertSelection();
      const options = token
        .replace(/^\{\s*/, "")
        .replace(/\s*\}$/, "")
        .split("|")
        .map((option) => option.trim())
        .filter(Boolean);
      setManualSpintaxOptions(options.length >= 2 ? options : ["Hi", "Hello"]);
      setEditingSpintaxToken({ token, occurrenceIndex });
    } else {
      const captured = pendingComposerSelectionRef.current;
      pendingComposerSelectionRef.current = "";
      const parts = splitCapturedTextIntoSpintaxOptions(captured);
      if (parts.length >= 2) {
        setManualSpintaxOptions(parts);
      } else if (parts.length === 1) {
        setManualSpintaxOptions([parts[0], ""]);
      } else {
        setManualSpintaxOptions(["Hi", "Hello", "Hey"]);
      }
      setEditingSpintaxToken(null);
    }
    setSpintaxModalOpen(true);
  };

  const handleEditorTokenClick = (
    type: "merge" | "spintax",
    token: string,
    occurrenceIndex: number,
  ) => {
    if (type === "merge") {
      openFallbackModal(token, occurrenceIndex);
      return;
    }
    openSpintaxModal(token, occurrenceIndex);
  };

  const handleInsertFallback = () => {
    const variable = normalizeVariableToken(fallbackVariable);
    const fallback = fallbackText.trim();
    if (!variable) {
      toast.error("Select a personalization field");
      return;
    }
    const newToken = fallback
      ? `{{${variable} | ${fallback}}}`
      : `{{${variable}}}`;
    if (editingFallbackToken) {
      setDraftHtml((current) =>
        replaceTokenOccurrence(
          current,
          editingFallbackToken.token,
          newToken,
          editingFallbackToken.occurrenceIndex,
        ),
      );
    } else {
      insertVariable(newToken);
    }
    setEditingFallbackToken(null);
    setFallbackModalOpen(false);
  };

  const handleRemoveFallbackToken = () => {
    if (!editingFallbackToken) return;
    setDraftHtml((current) =>
      replaceTokenOccurrence(
        current,
        editingFallbackToken.token,
        "",
        editingFallbackToken.occurrenceIndex,
      ),
    );
    setEditingFallbackToken(null);
    setFallbackModalOpen(false);
  };

  const handleInsertManualSpintax = () => {
    const options = manualSpintaxOptions
      .map((option) => option.trim())
      .filter(Boolean);
    if (options.length < 2) {
      toast.error("Add at least two spin options");
      return;
    }
    const newToken = `{${Array.from(new Set(options)).join("|")}}`;
    if (editingSpintaxToken) {
      setDraftHtml((current) =>
        replaceTokenOccurrence(
          current,
          editingSpintaxToken.token,
          newToken,
          editingSpintaxToken.occurrenceIndex,
        ),
      );
    } else {
      insertSpintax(newToken);
    }
    setEditingSpintaxToken(null);
    setSpintaxModalOpen(false);
  };

  const handleAISpintax = async () => {
    if (!draftSubject.trim() || !(draftHtml || "").trim()) {
      toast.error("Add a subject and email body before generating spintax");
      return;
    }
    setAiSpintaxLoading(true);
    try {
      const result = await generateAISpintax({
        subject: draftSubject,
        previewText: draftPreviewText,
        body: draftHtml,
      });
      const suggestions = (result?.suggestions || []).filter(
        (item) => item?.original && item?.spintax,
      );
      if (suggestions.length === 0) {
        toast.error("AI spintax came back empty");
        return;
      }
      setAiSpintaxSuggestions(
        suggestions.map((item, index) => ({
          ...item,
          id: `${item.field}-${index}-${item.original}`,
          applied: false,
        })),
      );
    } catch (error) {
      toast.error(
        getEmailServiceErrorMessage(error, "Failed to generate spintax"),
      );
    } finally {
      setAiSpintaxLoading(false);
    }
  };

  const applyAiSpintaxSuggestion = (id: string) => {
    const suggestion = aiSpintaxSuggestions.find((item) => item.id === id);
    if (!suggestion || suggestion.applied) return;
    const replaceOnce = (source: string) => {
      const index = source.indexOf(suggestion.original);
      if (index === -1) return null;
      return (
        source.slice(0, index) +
        suggestion.spintax +
        source.slice(index + suggestion.original.length)
      );
    };
    if (suggestion.field === "subject") {
      const next = replaceOnce(draftSubject);
      if (next == null) {
        toast.error("That phrase is no longer in the subject");
        return;
      }
      setDraftSubject(next);
    } else if (suggestion.field === "preview") {
      const next = replaceOnce(draftPreviewText);
      if (next == null) {
        toast.error("That phrase is no longer in the preview text");
        return;
      }
      setDraftPreviewText(next);
    } else {
      const next = replaceOnce(draftHtml || "");
      if (next == null) {
        toast.error("That phrase is no longer in the email");
        return;
      }
      setDraftHtml(next);
    }
    setAiSpintaxSuggestions((items) =>
      items.map((item) =>
        item.id === id ? { ...item, applied: true } : item,
      ),
    );
    toast.success("Added spintax", { duration: 1500 });
  };

  const handleRemoveSpintaxToken = () => {
    if (!editingSpintaxToken) return;
    setDraftHtml((current) =>
      replaceTokenOccurrence(
        current,
        editingSpintaxToken.token,
        "",
        editingSpintaxToken.occurrenceIndex,
      ),
    );
    setEditingSpintaxToken(null);
    setSpintaxModalOpen(false);
  };

  const startSimpleEditor = () => {
    switchEditorMode("simple");
  };

  const startHtmlEditor = () => {
    switchEditorMode("html", { useStarterWhenEmpty: true });
  };

  const switchEditorMode = (
    mode: BodyEditorMode,
    options?: { useStarterWhenEmpty?: boolean },
  ) => {
    if (mode === draftBodyEditor && rightPanel === mode) return;

    if (mode === "simple") {
      setDraftHtml(textToSimpleEditorHtml(draftHtml));
      setDraftBodyEditor("simple");
      setRightPanel("simple");
      return;
    }

    const trimmed = draftHtml.trim();
    if (options?.useStarterWhenEmpty && (!trimmed || trimmed === "<p></p>")) {
      setDraftHtml(HTML_STARTER);
    }
    setDraftBodyEditor("html");
    setRightPanel("html");
  };

  const handleImportTemplate = (payload: {
    content: string;
    bodyEditor: BodyEditorMode;
  }) => {
    const { content, bodyEditor } = payload;
    if (bodyEditor === "html") {
      setDraftHtml(content.trim() || HTML_STARTER);
      setDraftBodyEditor("html");
      setRightPanel("html");
      return;
    }
    setDraftHtml(textToSimpleEditorHtml(content));
    setDraftBodyEditor("simple");
    setRightPanel("simple");
  };

  const handleSelectAttach = (assets: EmailLibraryAsset[]) => {
    setDraftAttachments((prev) => {
      let next = [...prev];
      for (const asset of assets) {
        if (next.some((a) => a.assetId === asset.id)) continue;
        if (next.length >= MAX_EMAIL_ATTACHMENTS) {
          toast.error(`You can attach at most ${MAX_EMAIL_ATTACHMENTS} files`);
          break;
        }
        next.push({
          assetId: asset.id,
          fileName: asset.fileName,
          mimeType: asset.mimeType,
          size: asset.size,
        });
      }
      return next;
    });
  };

  const handleSelectInline = async (assets: EmailLibraryAsset[]) => {
    try {
      let html = draftHtml || "";
      const existingIds = extractInlineAssetIds(html);

      for (const asset of assets) {
        if (!existingIds.includes(asset.id) && existingIds.length >= 10) {
          toast.error("You can insert at most 10 unique images");
          break;
        }
        const src = await getEmailAssetPreviewUrl(asset.id);
        if (draftBodyEditor === "html") {
          html += `<img data-asset-id="${asset.id}" src="${src}" alt="${asset.fileName.replace(/"/g, "")}" />`;
          if (!existingIds.includes(asset.id)) existingIds.push(asset.id);
        } else {
          window.dispatchEvent(
            new CustomEvent("totalads:insert-email-image", {
              detail: { assetId: asset.id, src, alt: asset.fileName },
            })
          );
        }
      }

      if (draftBodyEditor === "html") {
        setDraftHtml(html);
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to insert image");
    }
  };

  const handleApplyToCampaign = () => {
    if (!draftHtml.trim()) {
      toast.error("Add email content first");
      return;
    }
    onApply({
      subject: draftSubject.trim(),
      previewText: draftPreviewText.trim(),
      htmlContent: normalizeEmailHtmlAssetSrcs(draftHtml),
      bodyEditor: draftBodyEditor,
      useSpintax: draftUseSpintax,
      spintaxPackId: draftSpintaxPackId,
      strictGrammarMode: draftStrictGrammarMode,
      attachments: draftAttachments,
    });
    onOpenChange(false);
    toast.success("Email saved to campaign");
  };

  const handleSaveTemplate = async () => {
    const name = saveTemplateName.trim();
    if (!name) {
      toast.error("Enter a template name");
      return;
    }
    if (!draftHtml.trim()) {
      toast.error("Add email content before saving");
      return;
    }
    setSavingTemplate(true);
    try {
      await emailClient.post(`/api/domains/${domainId}/email-templates`, {
        name,
        htmlContent: draftHtml,
      });
      toast.success("Template saved");
      setSaveTemplateOpen(false);
      setSaveTemplateName("");
    } catch {
      toast.error("Could not save template");
    } finally {
      setSavingTemplate(false);
    }
  };

  const editorModeToggle = (
    <div
      className="inline-flex h-8 shrink-0 items-center rounded-md border border-slate-200/80 bg-white p-0.5"
      role="tablist"
      aria-label="Editor mode"
    >
      <button
        type="button"
        role="tab"
        aria-selected={rightPanel === "simple"}
        title="Rich text editor"
        onClick={() => switchEditorMode("simple")}
        className={cn(
          "inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors",
          rightPanel === "simple"
            ? "bg-brand-main text-white"
            : "text-slate-500 hover:text-slate-800",
        )}
      >
        <FileText className="h-3 w-3" />
        Text
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={rightPanel === "html"}
        title="HTML editor with live preview"
        onClick={() => switchEditorMode("html", { useStarterWhenEmpty: true })}
        className={cn(
          "inline-flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors",
          rightPanel === "html"
            ? "bg-brand-main text-white"
            : "text-slate-500 hover:text-slate-800",
        )}
      >
        <Code2 className="h-3 w-3" />
        HTML
      </button>
    </div>
  );

  const editorTopBar = (
    <div className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
          >
            <FileText className="h-3.5 w-3.5" />
            Create from scratch
            <ChevronDown className="h-3.5 w-3.5 opacity-70" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-[280px] p-1"
          sideOffset={6}
        >
          <DropdownMenuItem
            className="flex cursor-pointer flex-col items-start gap-0.5 py-3"
            onClick={startSimpleEditor}
          >
            <span className="flex items-center gap-2 font-semibold text-text-100">
              <FileText className="h-4 w-4" />
              Build email in editor
            </span>
            <span className="text-xs text-text-200">
              Rich text with formatting and merge variables.
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex cursor-pointer flex-col items-start gap-0.5 py-3"
            onClick={startHtmlEditor}
          >
            <span className="flex items-center gap-2 font-semibold text-text-100">
              <Code2 className="h-4 w-4" />
              As HTML editor
            </span>
            <span className="text-xs text-text-200">
              Full HTML with live preview side by side.
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 gap-1.5 border-brand-main/30 bg-white text-brand-main hover:bg-brand-main/5"
        onClick={() => setTemplatePickerOpen(true)}
      >
        <LayoutTemplate className="h-3.5 w-3.5" />
        Use template
      </Button>
    </div>
  );

  const composerSetupBar = (
    <div className="flex-shrink-0 border-b border-slate-200 bg-gradient-to-r from-slate-50 via-white to-blue-50/60 px-4 py-2">
      <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="space-y-1">
          <Label
            htmlFor="modal-email-subject"
            className="text-[11px] font-medium text-text-300"
          >
            Subject
          </Label>
          <MergeHighlightInput
            id="modal-email-subject"
            value={draftSubject}
            onChange={setDraftSubject}
            placeholder="Add subject line"
            tokenCoverage={localTokenCoverage}
            tokenSampleValues={tokenSampleValues}
            nameSplitAction={nameSplitAction}
            onFocus={(e) =>
              rememberPlainFieldFocus("subject", e.currentTarget)
            }
            onSelect={(e) =>
              rememberPlainFieldFocus("subject", e.currentTarget)
            }
          />
        </div>
        <div className="space-y-1">
          <Label
            htmlFor="modal-email-preview"
            className="text-[11px] font-medium text-text-300"
          >
            Preview text
          </Label>
          <MergeHighlightInput
            id="modal-email-preview"
            value={draftPreviewText}
            onChange={setDraftPreviewText}
            placeholder="Inbox preview (optional)"
            maxLength={100}
            tokenCoverage={localTokenCoverage}
            tokenSampleValues={tokenSampleValues}
            nameSplitAction={nameSplitAction}
            onFocus={(e) =>
              rememberPlainFieldFocus("preview", e.currentTarget)
            }
            onSelect={(e) =>
              rememberPlainFieldFocus("preview", e.currentTarget)
            }
          />
        </div>
        <div
          className="relative flex flex-wrap items-end justify-end gap-1.5"
          ref={variablePanelRef}
        >
          {editorModeToggle}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 border-blue-200 bg-white text-blue-700 hover:bg-blue-50"
            onPointerDownCapture={captureComposerSelection}
            onClick={() => setShowVariablePanel(!showVariablePanel)}
          >
            <Plus className="h-3.5 w-3.5" />
            Personalize
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 border-blue-200 bg-white text-blue-700 hover:bg-blue-50"
            onPointerDownCapture={captureComposerSelection}
            onClick={() => openFallbackModal()}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Fallback
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 border-violet-200 bg-white text-violet-700 hover:bg-violet-50"
            onPointerDownCapture={captureComposerSelection}
            onClick={() => openSpintaxModal()}
          >
            <Dices className="h-3.5 w-3.5" />
            Spintax
          </Button>
          {showVariablePanel && (
            <div className="absolute right-0 top-full z-50 mt-1 flex max-h-[22rem] w-[min(28rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
              <div className="shrink-0 border-b border-border px-2.5 py-2">
                <p className="mb-0.5 text-[11px] font-semibold text-text-100">
                  Personalization fields
                </p>
                <p className="mb-1.5 text-[9px] leading-snug text-text-300">
                  Hover for how many campaign leads have this value (warning
                  only — not required). Click to insert.
                </p>
                {nameSplitAction ? (
                  <div className="group/name-split relative mb-2">
                    <button
                      type="button"
                      onClick={() => {
                        requestDeriveNames();
                        setShowVariablePanel(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-2 py-1.5 text-left transition-colors hover:bg-blue-100"
                    >
                      <span className="min-w-0">
                        <span className="block text-[10px] font-semibold text-blue-800">
                          Create first & last name
                        </span>
                        <span className="block text-[9px] leading-snug text-blue-700/80">
                          From full name ·{" "}
                          {nameSplitAction.eligibleCount.toLocaleString()} lead
                          {nameSplitAction.eligibleCount === 1 ? "" : "s"}
                        </span>
                      </span>
                      <span className="shrink-0 rounded border border-blue-200 bg-white px-1.5 py-0.5 text-[9px] font-semibold text-blue-700">
                        Create
                      </span>
                    </button>
                    <div
                      role="tooltip"
                      className="pointer-events-none absolute left-0 right-0 top-full z-[60] mt-1 hidden rounded-lg border border-slate-200 bg-white p-2 shadow-xl group-hover/name-split:block"
                    >
                      <p className="mb-1.5 text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                        Split preview (first 5)
                      </p>
                      {nameSplitPreviewExamples.length > 0 ? (
                        <ul className="space-y-1">
                          {nameSplitPreviewExamples.map((ex) => (
                            <li
                              key={ex.fullName}
                              className="rounded-md border border-slate-100 bg-slate-50 px-1.5 py-1 text-[10px] leading-snug text-slate-700"
                            >
                              <span className="font-medium text-slate-900">
                                {ex.fullName}
                              </span>
                              <span className="mt-0.5 block text-slate-500">
                                → first: {ex.firstName}
                                {ex.lastName ? ` · last: ${ex.lastName}` : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[10px] text-slate-500">
                          No preview examples available.
                        </p>
                      )}
                    </div>
                  </div>
                ) : null}
                <div className="relative">
                  <Search
                    size={12}
                    className="absolute left-2 top-1/2 -translate-y-1/2 text-text-300"
                  />
                  <input
                    type="text"
                    value={variableSearch}
                    onChange={(e) => setVariableSearch(e.target.value)}
                    placeholder="Search…"
                    className="w-full rounded-md border border-border bg-bg-100 py-1 pl-7 pr-2 text-[11px] focus:outline-none focus:ring-1 focus:ring-brand-main"
                    autoFocus
                  />
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {filteredVariableGroups.length > 0 ? (
                  <div className="space-y-2">
                    {filteredVariableGroups.map((group) => (
                      <div key={group.label}>
                        <p className="px-1 pb-1 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          {group.label}
                        </p>
                        <div className="grid grid-cols-2 gap-0.5 sm:grid-cols-3">
                          {group.tags.map((variable) => {
                            const field = variable
                              .replace(/^\{\{\s*/, "")
                              .replace(/\s*\}\}$/, "")
                              .split("|")[0]
                              .trim();
                            const sample = lookupSampleValue(
                              tokenSampleValues,
                              field,
                            );
                            const coverage = lookupTokenCoverage(
                              localTokenCoverage,
                              field,
                            );
                            const hasCoverageData = Boolean(
                              localTokenCoverage &&
                                Object.keys(localTokenCoverage).length > 0,
                            );
                            const status = hasCoverageData
                              ? getCoverageStatus(coverage)
                              : "ok";
                            const label = field.replace(/[_-]+/g, " ");
                            return (
                              <PersonalizationHoverTrigger
                                key={variable}
                                field={field}
                                sample={sample}
                                coverage={coverage}
                                hasCoverageData={hasCoverageData}
                                nameSplitAction={nameSplitAction}
                                className="w-full"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    insertVariable(variable);
                                    setShowVariablePanel(false);
                                    setVariableSearch("");
                                  }}
                                  className={cn(
                                    "group w-full rounded-md border border-transparent px-1.5 py-1 text-left transition-colors hover:border-blue-200 hover:bg-blue-50",
                                    status === "missing" &&
                                      "hover:border-red-200 hover:bg-red-50",
                                    status === "warning" &&
                                      "hover:border-amber-200 hover:bg-amber-50",
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "block truncate text-[10px] font-semibold leading-tight",
                                      status === "missing"
                                        ? "text-red-700"
                                        : status === "warning"
                                        ? "text-amber-800"
                                        : "text-blue-700",
                                    )}
                                  >
                                    {label}
                                  </span>
                                  {coverage && coverage.total > 0 ? (
                                    <span className="mt-0.5 block truncate text-[8px] leading-tight text-slate-500">
                                      {coverage.withValue}/{coverage.total}{" "}
                                      leads
                                      {status === "missing"
                                        ? " · missing"
                                        : status === "warning"
                                        ? " · low coverage"
                                        : ""}
                                    </span>
                                  ) : sample ? (
                                    <span className="mt-0.5 block truncate text-[8px] leading-tight text-slate-500 opacity-70">
                                      {sample}
                                    </span>
                                  ) : null}
                                </button>
                              </PersonalizationHoverTrigger>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-4 text-center text-[11px] text-text-300">
                    No variables
                  </div>
                )}
              </div>
              <div className="shrink-0 border-t border-border bg-bg-100/80 px-2.5 py-1 text-[9px] text-text-300">
                Use Fallback for safe greetings like “First name · there”.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const openAttachLibrary = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    setAssetLibraryMode("attach");
    setAssetLibraryOpen(true);
  };

  const openImageLibrary = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    setAssetLibraryMode("insert");
    setAssetLibraryOpen(true);
  };

  const composerFooter = (
    <div className="flex flex-shrink-0 flex-col border-t border-border bg-bg-200">
      {draftAttachments.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 px-2.5 py-1.5">
          <span className="text-[11px] font-medium text-slate-500">Attachments:</span>
          {draftAttachments.map((att) => (
            <span
              key={att.assetId}
              className="inline-flex max-w-[180px] items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
            >
              <span className="truncate">{att.fileName || `File ${att.assetId}`}</span>
              <button
                type="button"
                className="rounded-full p-0.5 hover:bg-slate-200"
                onClick={() =>
                  setDraftAttachments((prev) =>
                    prev.filter((a) => a.assetId !== att.assetId)
                  )
                }
                aria-label="Remove attachment"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <UnsubscribeLinkEditor
        domainId={domainId}
        campaignId={effectiveCampaignId}
        onTextChange={setUnsubscribeLinkText}
        onAcknowledged={onUnsubscribeAcknowledged}
      />
      <div className="flex flex-wrap items-center justify-end gap-2 px-2.5 py-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {SHOW_EMAIL_TEMPLATE_CONTROLS ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={() => setSaveTemplateOpen(true)}
          >
            <Save className="h-3.5 w-3.5" />
            Save as template
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1 border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          onClick={() => setInboxCheckOpen((open) => !open)}
        >
          <ShieldCheck className="h-3.5 w-3.5 text-violet-600" />
          Inbox check
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1"
          onClick={() => {
            setInboxPreviewLeadIndex(0);
            setInboxPreviewOpen(true);
          }}
        >
          <Eye className="h-3.5 w-3.5" />
          Preview
        </Button>
        {effectiveCampaignId ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1"
            onClick={() => void openSendTestModal()}
          >
            <Send className="h-3.5 w-3.5" />
            Send test
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          className="bg-brand-main px-4"
          onClick={handleApplyToCampaign}
        >
          Save to campaign
        </Button>
      </div>
      </div>
    </div>
  );

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          // Keep Create email open while the file library is showing.
          if (!next && assetLibraryOpen) return;
          onOpenChange(next);
        }}
      >
        <DialogContent
          className="flex h-[92vh] max-h-[940px] w-[98vw] max-w-[1320px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1320px]"
          onInteractOutside={(e) => {
            if (assetLibraryOpen) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (assetLibraryOpen) e.preventDefault();
          }}
          onFocusOutside={(e) => {
            if (assetLibraryOpen) e.preventDefault();
          }}
          onEscapeKeyDown={(e) => {
            if (assetLibraryOpen) e.preventDefault();
          }}
        >
          <DialogHeader className="flex-shrink-0 border-b border-border bg-bg-200 px-6 py-2 text-left">
            <DialogTitle className="text-xl font-bold tracking-tight text-text-100">
              {openDirectlyToEditor && seedHtml.trim()
                ? "Edit email"
                : "Create email"}
            </DialogTitle>
          </DialogHeader>

          <section className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
            {SHOW_EMAIL_TEMPLATE_CONTROLS ? editorTopBar : null}
            {rightPanel === "simple" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  {composerSetupBar}
                  <div
                    className="min-h-0 flex-1 overflow-y-auto bg-bg-200"
                    onFocusCapture={() => {
                      lastComposerFieldRef.current = "body";
                      pendingInsertTargetRef.current = "body";
                    }}
                  >
                    <DesignEditor
                      htmlContent={draftHtml}
                      onHtmlContentChange={setDraftHtml}
                      onTokenClick={handleEditorTokenClick}
                      tokenSampleValues={tokenSampleValues}
                      tokenCoverage={localTokenCoverage}
                      nameSplitAction={nameSplitAction}
                      onAttachFile={openAttachLibrary}
                      onAddImage={openImageLibrary}
                    />
                  </div>
                </div>
                {composerFooter}
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  {composerSetupBar}
                  <div
                    className="flex min-h-0 flex-1 flex-col overflow-hidden"
                    onFocusCapture={() => {
                      lastComposerFieldRef.current = "body";
                      pendingInsertTargetRef.current = "body";
                    }}
                  >
                    <HtmlEditorWithPreview
                      htmlContent={draftHtml}
                      onHtmlContentChange={setDraftHtml}
                      onTokenClick={handleEditorTokenClick}
                      tokenSampleValues={tokenSampleValues}
                      tokenCoverage={localTokenCoverage}
                      nameSplitAction={nameSplitAction}
                      onAttachFile={openAttachLibrary}
                      previewFooterHtml={
                        bodyAlreadyHasComplianceFooter(draftHtml)
                          ? ""
                          : campaignComplianceFooterPreviewHtml(unsubscribeLinkText)
                      }
                    />
                  </div>
                </div>
                {composerFooter}
              </div>
            )}
            {inboxCheckOpen ? (
              <div className="absolute right-3 top-2 z-40">
                <EmailQualityPanel
                  subject={draftSubject}
                  bodyHtml={draftHtml}
                  onClose={() => setInboxCheckOpen(false)}
                />
              </div>
            ) : null}
          </section>
        </DialogContent>
      </Dialog>

      <EmailAssetLibraryModal
        open={assetLibraryOpen}
        onOpenChange={setAssetLibraryOpen}
        mode={assetLibraryMode}
        onSelectAttach={handleSelectAttach}
        onSelectInline={(assets) => {
          void handleSelectInline(assets);
        }}
      />

      {SHOW_EMAIL_TEMPLATE_CONTROLS ? (
        <EmailTemplatePickerModal
          open={templatePickerOpen}
          onOpenChange={setTemplatePickerOpen}
          domainId={domainId}
          excludeCampaignId={excludeCampaignId}
          onImport={handleImportTemplate}
        />
      ) : null}

      <Dialog open={inboxPreviewOpen} onOpenChange={setInboxPreviewOpen}>
        <DialogContent className="flex max-h-[min(88vh,640px)] w-[min(100vw-1.25rem,28rem)] max-w-md flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
          <DialogTitle className="sr-only">Email preview</DialogTitle>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3 pt-3">
            {!hasPreviewLeads ? (
              <div className="flex min-h-[220px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-6 py-10 text-center">
                <Eye className="mb-3 h-8 w-8 text-slate-300" />
                <p className="text-sm font-medium text-slate-700">
                  Please add a lead before viewing the preview.
                </p>
                <p className="mt-1.5 max-w-[16rem] text-xs leading-relaxed text-slate-500">
                  Add leads to this campaign from the Leads tab, then return
                  here to preview personalization with real data.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <Label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    From
                  </Label>
                  <Input
                    readOnly
                    tabIndex={-1}
                    className="h-9 cursor-default border-slate-200 bg-slate-50 text-xs text-slate-600"
                    value="Your verified sender (LeadSnipper)"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    To
                  </Label>
                  <div className="flex gap-1.5">
                    <Select
                      value={String(inboxPreviewLeadIndex)}
                      onValueChange={(v) => setInboxPreviewLeadIndex(Number(v))}
                    >
                      <SelectTrigger className="h-9 min-w-0 flex-1 text-xs">
                        <SelectValue placeholder="Recipient" />
                      </SelectTrigger>
                      <SelectContent>
                        {previewLeadRecords.map((record, i) => (
                          <SelectItem
                            key={localPreviewLeads[i]?.id ?? i}
                            value={String(i)}
                          >
                            {getPreviewLeadDisplayLabel(record)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="flex shrink-0 rounded-md border border-slate-200">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 rounded-none rounded-l-md"
                        aria-label="Previous lead"
                        onClick={() => shiftInboxPreviewLead(-1)}
                        disabled={previewLeadRecords.length <= 1}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 rounded-none rounded-r-md border-l border-slate-200"
                        aria-label="Next lead"
                        onClick={() => shiftInboxPreviewLead(1)}
                        disabled={previewLeadRecords.length <= 1}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  {previewLeadRecords.length > 1 ? (
                    <p className="text-[10px] text-slate-500">
                      Lead {inboxPreviewLeadIndex + 1} of{" "}
                      {previewLeadRecords.length}
                    </p>
                  ) : null}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white">
                  <div className="border-b border-slate-100 px-3 py-2.5">
                    <p className="text-xs leading-snug text-slate-800">
                      <span className="text-slate-400">To </span>
                      <span className="font-medium text-slate-900">
                        {formatPreviewRecipientLine(inboxPreviewLead)}
                      </span>
                    </p>
                    <p className="mt-1.5 text-sm font-semibold leading-snug text-slate-900">
                      <span className="mr-1.5 text-xs font-normal text-slate-400">
                        Subject{" "}
                      </span>
                      {inboxPreviewResolved.subject.trim() || "(no subject)"}
                    </p>
                    {draftPreviewText.trim() ? (
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        <span className="text-slate-400">Preheader </span>
                        {inboxPreviewResolved.previewText}
                      </p>
                    ) : null}
                  </div>
                  <div className="bg-slate-50 p-1.5">
                    <iframe
                      ref={inboxPreviewIframeRef}
                      title="Email body preview"
                      className="h-[min(38vh,320px)] w-full min-h-[160px] rounded-md bg-white [scrollbar-width:thin]"
                      sandbox="allow-same-origin"
                      srcDoc={inboxPreviewBodySrcDoc}
                    />
                  </div>
                </div>

                <p className="text-center text-[10px] text-slate-500">
                  Reply &quot;Stop&quot; to opt out.
                </p>
              </>
            )}
          </div>

          <DialogFooter className="border-t border-slate-100 px-4 py-2 sm:justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setInboxPreviewOpen(false)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {inboxCoveragePortal}

      <Dialog
        open={sendTestOpen}
        onOpenChange={(next) => {
          if (sendingTestEmail) return;
          setSendTestOpen(next);
        }}
      >
        <DialogContent className="max-h-[min(90vh,720px)] w-[min(100vw-1.25rem,32rem)] max-w-lg overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-5 w-5 text-brand-main" />
              Send test email
            </DialogTitle>
            <DialogDescription>
              Send this draft to your inbox with sample personalization values
              so you can check how it looks.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-2">
              <Label htmlFor="test-email-to">Send sample to</Label>
              <Input
                id="test-email-to"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                className="bg-bg-100"
              />
            </div>

            <div className="space-y-2">
              <Label>From sender</Label>
              {loadingTestSenders ? (
                <p className="text-xs text-slate-500">Loading senders…</p>
              ) : testSenders.length === 0 ? (
                <p className="text-xs text-amber-700">
                  No verified senders found. Connect a sender in Sending
                  Accounts first.
                </p>
              ) : (
                <Select value={testSenderId} onValueChange={setTestSenderId}>
                  <SelectTrigger className="bg-bg-100">
                    <SelectValue placeholder="Select sender" />
                  </SelectTrigger>
                  <SelectContent>
                    {testSenders.map((sender) => (
                      <SelectItem key={sender.id} value={sender.id}>
                        {sender.displayName
                          ? `${sender.displayName} <${sender.email}>`
                          : sender.email}
                        {sender.provider ? ` · ${sender.provider}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {usedTestVariables.length > 0 ? (
              <div className="space-y-2">
                <Label>Sample values for variables</Label>
                <p className="text-[11px] text-slate-500">
                  These replace {"{{variables}}"} in the subject and body for
                  this test only.
                </p>
                <div className="max-h-56 space-y-2.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
                  {usedTestVariables.map((field) => (
                    <div key={field} className="space-y-1">
                      <Label
                        htmlFor={`test-var-${field}`}
                        className="font-mono text-[11px] text-slate-600"
                      >
                        {`{{${field}}}`}
                      </Label>
                      <Input
                        id={`test-var-${field}`}
                        value={testVariableValues[field] || ""}
                        onChange={(e) =>
                          setTestVariableValues((prev) => ({
                            ...prev,
                            [field]: e.target.value,
                          }))
                        }
                        placeholder={`Sample for ${field}`}
                        className="h-9 bg-white text-sm"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="rounded-md border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                No personalization variables in this email — the test will send
                the draft as written.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={sendingTestEmail}
              onClick={() => setSendTestOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-brand-main"
              disabled={
                sendingTestEmail ||
                loadingTestSenders ||
                !testSenderId ||
                testSenders.length === 0
              }
              onClick={() => void handleSendTestEmail()}
            >
              {sendingTestEmail ? "Sending…" : "Send test"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={saveTemplateOpen} onOpenChange={setSaveTemplateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="tpl-name-modal">Template name</Label>
            <Input
              id="tpl-name-modal"
              value={saveTemplateName}
              onChange={(e) => setSaveTemplateName(e.target.value)}
              placeholder="e.g. Monthly newsletter"
              className="bg-bg-100"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSaveTemplateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSaveTemplate}
              disabled={savingTemplate}
            >
              {savingTemplate ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={fallbackModalOpen}
        onOpenChange={(nextOpen) => {
          setFallbackModalOpen(nextOpen);
          if (!nextOpen) {
            setEditingFallbackToken(null);
            pendingReplaceSelectionRef.current = false;
            pendingHtmlSelectionRangeRef.current = null;
          }
        }}
      >
        <DialogContent className="max-w-xl border-slate-200 bg-white p-0 sm:max-w-xl">
          <DialogHeader className="border-b border-slate-100 px-6 py-5">
            <DialogTitle className="flex items-center gap-2 text-2xl font-bold text-slate-900">
              <Sparkles className="h-6 w-6 text-blue-600" />
              {editingFallbackToken
                ? "Edit Fallback Text"
                : "Add Fallback Text"}
            </DialogTitle>
            <DialogDescription className="text-left text-base leading-relaxed text-slate-600">
              Choose what should appear if a recipient is missing this field.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 px-6 py-5">
            <div className="space-y-2">
              <Label htmlFor="fallback-variable">Personalization field</Label>
              <p className="text-[11px] text-slate-500">
                Pick a merge field — same chips as Personalize.
              </p>
              <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
                <div className="flex flex-wrap gap-1.5">
                  {mergeTags.map((variable) => {
                    const selected = fallbackVariable === variable;
                    const label = variable
                      .replace(/^\{\{\s*/, "")
                      .replace(/\s*\}\}$/, "")
                      .replace(/[_-]+/g, " ");
                    return (
                      <button
                        key={variable}
                        type="button"
                        id={selected ? "fallback-variable" : undefined}
                        onClick={() => setFallbackVariable(variable)}
                        className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                          selected
                            ? "border-blue-400 bg-blue-600 text-white shadow-sm"
                            : "border-blue-200 bg-white text-blue-700 hover:bg-blue-50"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="fallback-text">Fallback text</Label>
              <Input
                id="fallback-text"
                value={fallbackText}
                onChange={(e) => setFallbackText(e.target.value)}
                placeholder="Optional, e.g. there"
                className="h-11 border-slate-200 bg-white text-base"
              />
            </div>
            <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
              Preview:{" "}
              <span className="inline-flex rounded-full border border-blue-200 bg-white px-2 py-1 font-semibold text-blue-700">
                {fallbackVariable
                  .replace(/^\{\{\s*/, "")
                  .replace(/\s*\}\}$/, "")
                  .replace(/[_-]+/g, " ")}{" "}
                · {fallbackText || "fallback"}
              </span>
            </div>
          </div>
          <DialogFooter className="border-t border-slate-100 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setFallbackModalOpen(false)}
            >
              Cancel
            </Button>
            {editingFallbackToken ? (
              <Button
                type="button"
                variant="outline"
                className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                onClick={handleRemoveFallbackToken}
              >
                Remove
              </Button>
            ) : null}
            <Button
              type="button"
              className="bg-blue-600 text-white hover:bg-blue-700"
              onClick={handleInsertFallback}
            >
              {editingFallbackToken ? "Update" : "Add"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deriveNamesOpen}
        onOpenChange={(nextOpen) => {
          if (deriveNamesSubmitting) return;
          setDeriveNamesOpen(nextOpen);
        }}
      >
        <DialogContent
          className="max-w-md border-slate-200 bg-white p-0 sm:max-w-md"
          overlayClassName="z-[110]"
          style={{ zIndex: 110 }}
        >
          <DialogHeader className="border-b border-slate-100 px-6 py-5">
            <DialogTitle className="text-xl font-bold text-slate-900">
              Create first & last names
            </DialogTitle>
            <DialogDescription className="text-left text-sm leading-relaxed text-slate-600">
              Split each lead&apos;s full name on spaces and save{" "}
              <span className="font-medium text-slate-800">first_name</span> /{" "}
              <span className="font-medium text-slate-800">last_name</span> for{" "}
              {nameSplitEligibleLeads.length.toLocaleString()} lead
              {nameSplitEligibleLeads.length === 1 ? "" : "s"} missing those
              fields.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 px-6 py-4 text-[12px] leading-relaxed text-slate-600">
            <p className="font-medium text-slate-800">How names are split</p>
            <ul className="list-disc space-y-1 pl-4">
              <li>
                <span className="font-mono text-[11px]">John</span> → first=
                John, last empty
              </li>
              <li>
                <span className="font-mono text-[11px]">John Doe</span> → first=
                John, last= Doe
              </li>
              <li>
                <span className="font-mono text-[11px]">John Middle Doe</span> →
                first= John Middle, last= Doe
              </li>
            </ul>
            <p className="pt-1 text-[11px] text-slate-500">
              Leads that already have a first or last name are left unchanged.
            </p>
          </div>
          <DialogFooter className="border-t border-slate-100 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              disabled={deriveNamesSubmitting}
              onClick={() => setDeriveNamesOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-blue-600 text-white hover:bg-blue-700"
              disabled={
                deriveNamesSubmitting || nameSplitEligibleLeads.length === 0
              }
              onClick={() => void handleConfirmDeriveNames()}
            >
              {deriveNamesSubmitting ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Creating…
                </>
              ) : (
                `Create for ${nameSplitEligibleLeads.length.toLocaleString()} lead${
                  nameSplitEligibleLeads.length === 1 ? "" : "s"
                }`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={spintaxModalOpen}
        onOpenChange={(nextOpen) => {
          setSpintaxModalOpen(nextOpen);
          if (!nextOpen) {
            setEditingSpintaxToken(null);
            setAiSpintaxSuggestions([]);
            pendingReplaceSelectionRef.current = false;
            pendingHtmlSelectionRangeRef.current = null;
          }
        }}
      >
        <DialogContent className="max-w-2xl border-slate-200 bg-white p-0 sm:max-w-2xl">
          <DialogHeader className="border-b border-slate-100 px-6 py-5">
            <DialogTitle className="flex items-center gap-2 text-2xl font-bold text-slate-900">
              <Dices className="h-6 w-6 text-violet-600" />
              {editingSpintaxToken ? "Edit Spintax" : "Add Spintax"}
            </DialogTitle>
            <DialogDescription className="text-left text-base leading-relaxed text-slate-600">
              Add alternate phrases yourself, or let AI point out a few places
              to vary.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[min(62vh,560px)] space-y-4 overflow-y-auto px-6 py-5">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800">
                    <Braces className="h-4 w-4" />
                    AI Spintax
                  </p>
                  <p className="mt-0.5 text-sm text-emerald-700">
                    Suggest a few spots to spin, then add the ones you want.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5 rounded-full border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-100"
                  disabled={aiSpintaxLoading}
                  onClick={() => void handleAISpintax()}
                >
                  {aiSpintaxLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Braces className="h-3.5 w-3.5" />
                  )}
                  {aiSpintaxLoading ? "Finding spots…" : "Generate"}
                </Button>
              </div>
              {aiSpintaxSuggestions.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {aiSpintaxSuggestions.map((suggestion) => (
                    <div
                      key={suggestion.id}
                      className="rounded-lg border border-emerald-100 bg-white px-3 py-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            {suggestion.field === "preview"
                              ? "Preview text"
                              : suggestion.field === "subject"
                                ? "Subject"
                                : "Email body"}
                          </p>
                          <p className="mt-1 text-sm text-slate-800">
                            <span className="text-slate-500">
                              {suggestion.original}
                            </span>
                            <span className="mx-1.5 text-slate-300">→</span>
                            <span className="font-semibold text-emerald-800">
                              {suggestion.spintax}
                            </span>
                          </p>
                          <p className="mt-1 text-xs leading-snug text-slate-500">
                            {suggestion.reason}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="shrink-0 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          disabled={suggestion.applied}
                          onClick={() => applyAiSpintaxSuggestion(suggestion.id)}
                        >
                          {suggestion.applied ? "Added" : "Add"}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
            <p className="text-sm font-semibold text-slate-800">
              Or write the options yourself
            </p>
            {manualSpintaxOptions.map((option, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  value={option}
                  onChange={(e) =>
                    setManualSpintaxOptions((items) =>
                      items.map((item, itemIndex) =>
                        itemIndex === index ? e.target.value : item,
                      ),
                    )
                  }
                  placeholder={`Option ${index + 1}`}
                  className="h-11 border-slate-200 bg-white text-base"
                />
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10 w-10 px-0 text-slate-400 hover:text-slate-700"
                  onClick={() =>
                    setManualSpintaxOptions((items) =>
                      items.length > 2
                        ? items.filter((_, itemIndex) => itemIndex !== index)
                        : items,
                    )
                  }
                  aria-label="Remove spintax option"
                >
                  ×
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="ghost"
              className="px-0 font-semibold text-slate-800 hover:bg-transparent hover:text-violet-700"
              onClick={() => setManualSpintaxOptions((items) => [...items, ""])}
            >
              + Add Spin
            </Button>
            <div className="rounded-xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm text-violet-900">
              Preview:{" "}
              <span className="inline-flex rounded-full border border-violet-200 bg-white px-2 py-1 font-semibold text-violet-700">
                spin{" "}
                {manualSpintaxOptions.filter(Boolean).join(" · ") ||
                  "Option A · Option B"}
              </span>
            </div>
          </div>
          <DialogFooter className="border-t border-slate-100 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSpintaxModalOpen(false)}
            >
              Cancel
            </Button>
            {editingSpintaxToken ? (
              <Button
                type="button"
                variant="outline"
                className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                onClick={handleRemoveSpintaxToken}
              >
                Remove
              </Button>
            ) : null}
            <Button
              type="button"
              className="bg-violet-600 text-white hover:bg-violet-700"
              onClick={handleInsertManualSpintax}
            >
              {editingSpintaxToken ? "Update" : "Insert"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
