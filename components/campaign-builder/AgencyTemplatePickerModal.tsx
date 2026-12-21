"use client";

import { CheckCircle2, Mail, Search, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import {
  AGENCY_CAMPAIGN_TEMPLATES,
  AGENCY_TEMPLATE_FILTERS,
  type AgencyCampaignTemplate,
} from "@/lib/agencyCampaignTemplates";

interface AgencyTemplatePickerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUseTemplate: (template: AgencyCampaignTemplate) => void;
}

export function AgencyTemplatePickerModal({
  open,
  onOpenChange,
  onUseTemplate,
}: AgencyTemplatePickerModalProps) {
  const [filter, setFilter] = useState<(typeof AGENCY_TEMPLATE_FILTERS)[number]>("All");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(AGENCY_CAMPAIGN_TEMPLATES[0]?.id || "");

  const templates = useMemo(() => {
    const term = query.trim().toLowerCase();
    return AGENCY_CAMPAIGN_TEMPLATES.filter((template) => {
      const matchesFilter = filter === "All" || template.agencyTypes.includes(filter);
      const haystack = `${template.name} ${template.description} ${template.agencyTypes.join(" ")} ${template.acquisitionGoals.join(" ")}`.toLowerCase();
      return matchesFilter && (!term || haystack.includes(term));
    });
  }, [filter, query]);

  const selected = templates.find((template) => template.id === selectedId) || templates[0];

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button aria-label="Close templates" className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={() => onOpenChange(false)} />
      <section role="dialog" aria-modal="true" aria-labelledby="agency-template-title" className="relative flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">Campaign templates</p>
            <h2 id="agency-template-title" className="mt-1 text-xl font-semibold text-slate-900">Find a campaign designed for your agency</h2>
            <p className="mt-1 text-sm text-slate-500">Curated, editable sequences that prompt genuine personalisation.</p>
          </div>
          <button type="button" onClick={() => onOpenChange(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
        </header>

        <div className="border-b border-slate-100 px-6 py-3">
          <div className="flex flex-wrap gap-2">
            {AGENCY_TEMPLATE_FILTERS.map((item) => (
              <button key={item} type="button" onClick={() => setFilter(item)} className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${filter === item ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{item === "Web development" ? "Web Dev" : item === "Digital marketing" ? "Marketing" : item}</button>
            ))}
          </div>
          <label className="relative mt-3 block max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search templates" className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20" />
          </label>
        </div>

        <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.85fr)]">
          <div className="grid max-h-[54vh] grid-cols-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2">
            {templates.map((template) => (
              <button key={template.id} type="button" onClick={() => setSelectedId(template.id)} className={`rounded-xl border p-4 text-left transition-all ${selected?.id === template.id ? "border-blue-400 bg-blue-50 ring-1 ring-blue-200" : "border-slate-200 hover:border-slate-300 hover:shadow-sm"}`}>
                <p className="text-sm font-semibold text-slate-900">{template.name}</p>
                <p className="mt-1 min-h-10 text-xs leading-relaxed text-slate-500">{template.description}</p>
                <div className="mt-3 flex items-center gap-2 text-[11px] font-medium text-slate-500"><Mail className="h-3.5 w-3.5" />{template.steps.length} emails · {template.requiredVariables.length} required fields</div>
              </button>
            ))}
            {!templates.length && <p className="col-span-full py-10 text-center text-sm text-slate-500">No templates match that search.</p>}
          </div>

          <aside className="max-h-[54vh] overflow-y-auto border-l border-slate-200 bg-slate-50 p-5">
            {selected && <>
              <p className="text-lg font-semibold text-slate-900">{selected.name}</p>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{selected.recommendedProspectProfile}</p>
              <TemplateSection title="Research before sending"><p>{selected.prospectResearchGuidance}</p></TemplateSection>
              <TemplateSection title="Required personalisation"><div className="flex flex-wrap gap-1.5">{selected.requiredVariables.map((variable) => <code key={variable} className="rounded bg-white px-2 py-1 text-[11px] text-slate-700">{`{{${variable}}}`}</code>)}</div></TemplateSection>
              <TemplateSection title="Full sequence">{selected.steps.map((step, index) => <article key={`${step.subject}-${index}`} className="mb-3 overflow-hidden rounded-lg border border-slate-200 bg-white"><div className="border-b border-slate-100 px-3 py-2"><p className="text-xs font-semibold text-slate-800">Email {index + 1}{index > 0 ? ` · ${step.delayDays} days later` : " · Day 0"}</p><p className="mt-1 text-xs text-slate-500"><span className="font-medium text-slate-600">Subject:</span> {step.subject}</p></div><div className="prose prose-sm max-w-none p-3 text-xs leading-relaxed text-slate-700" dangerouslySetInnerHTML={{ __html: step.body }} /></article>)}</TemplateSection>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900"><CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />{selected.sendingRecommendation}</div>
            </>}
          </aside>
        </div>
        <footer className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4"><button type="button" onClick={() => onOpenChange(false)} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button><button type="button" disabled={!selected} onClick={() => selected && onUseTemplate(selected)} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50">Use template</button></footer>
      </section>
    </div>
  );
}

function TemplateSection({ title, children }: { title: string; children: ReactNode }) {
  return <div className="mt-5"><h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</h3><div className="text-xs leading-relaxed text-slate-600">{children}</div></div>;
}
