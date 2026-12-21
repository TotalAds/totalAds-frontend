export interface AgencyCampaignTemplateStep {
  subject: string;
  body: string;
  /** Delay after the preceding email. The first email always sends immediately. */
  delayDays: number;
}

export interface AgencyCampaignTemplate {
  id: string;
  name: string;
  description: string;
  agencyTypes: string[];
  acquisitionGoals: string[];
  recommendedProspectProfile: string;
  prospectResearchGuidance: string;
  requiredVariables: string[];
  optionalVariables: string[];
  sendingRecommendation: string;
  steps: AgencyCampaignTemplateStep[];
}

type TemplateSeed = Omit<AgencyCampaignTemplate, "steps"> & {
  offer: string;
  observation: string;
};

const TEMPLATE_ANGLES: Record<string, { opener: string; value: string; proof: string; close: string }> = {
  "web-redesign": { opener: "I was on {{companyName}}'s site and {{websiteObservation}}.", value: "For a redesign, we start by mapping the pages that explain the offer and the path a prospective customer takes to enquire.", proof: "I can send a three-point teardown of that journey, with screenshots, so you can decide whether it is worth discussing.", close: "Would it be useful if I sent that over?" },
  "web-maintenance": { opener: "While reviewing {{companyName}}'s public site, {{websiteObservation}}.", value: "We work as an extension of in-house teams: routine fixes, content changes, performance work, and a prioritised improvement backlog.", proof: "Rather than pitch a rebuild, I can point out the one or two public-facing items I would put on a maintenance list first.", close: "Should I send those notes?" },
  "app-mvp": { opener: "I came across {{companyName}} and {{productObservation}}.", value: "We help founders turn a defined first release into a build plan: core workflow, technical choices, scope trade-offs, and a realistic route to a testable product.", proof: "I can share how we would reduce the first release to the smallest useful version without guessing at your roadmap.", close: "Open to a short scope conversation?" },
  "app-modernization": { opener: "I found {{companyName}}'s app and {{appObservation}}.", value: "Our modernisation work focuses on the customer journey first—where people get stuck, what must stay stable, and what can be improved in phases.", proof: "I can send a concise review of the public flow and the questions I would validate before changing it.", close: "Worth sending?" },
  "seo-technical-audit": { opener: "I reviewed a few public pages for {{companyName}} and {{seoObservation}}.", value: "We run technical SEO audits that separate visible symptoms from the fixes most likely to help discovery, crawlability, and useful page structure.", proof: "I can send the exact checks behind that observation; no access to Analytics or Search Console needed for the initial note.", close: "Would that be useful to your team?" },
  "seo-local": { opener: "I was checking how {{companyName}} appears for local searches and {{localSearchObservation}}.", value: "We help location-based businesses align location pages, Google Business profiles, and local proof so prospective customers can choose the right branch or service area.", proof: "I can share the first local-search opportunity I would investigate, based only on public information.", close: "Would you like me to send it?" },
  "marketing-audit": { opener: "I was looking at {{companyName}}'s marketing and {{marketingObservation}}.", value: "Our audits connect message, channel, landing page, and follow-up—then identify the few experiments worth running before increasing spend.", proof: "I can send a one-page audit outline with the questions we would use to prioritise opportunities.", close: "Is that relevant this quarter?" },
  "paid-advertising": { opener: "I came across {{companyName}}'s campaign page and {{campaignObservation}}.", value: "We help teams make paid acquisition easier to measure by aligning the offer, landing page, tracking, and the next action a prospect should take.", proof: "I can send the landing-page and measurement questions we would resolve before recommending a budget increase.", close: "Would a short review be helpful?" },
  "cold-email-appointments": { opener: "I noticed {{businessObservation}} at {{companyName}}.", value: "We build narrow outbound programmes around one buyer, one relevant problem, and a reply path your team can genuinely fulfil—not volume for its own sake.", proof: "I can share the targeting and personalisation brief we would use before contacting a single prospect.", close: "Would you like to see it?" },
  "cold-email-management": { opener: "I was looking at {{companyName}} and {{businessObservation}}.", value: "We manage the operational side of outbound: audience definition, research QA, copy testing, sender health, and reply handoff to sales.", proof: "I can send the operating checklist we use to make sure outbound does not become a black box.", close: "Useful to compare with your current process?" },
  "linkedin-founder": { opener: "I saw {{linkedinObservation}} from {{companyName}}.", value: "We help founders turn an informed point of view into relevant LinkedIn conversations, without scripted connection spam or outsourced pretending.", proof: "I can share a simple weekly content-to-conversation workflow tailored to the topic you are already speaking about.", close: "Would you be open to seeing it?" },
  "linkedin-prospecting": { opener: "I noticed {{prospectingObservation}} at {{companyName}}.", value: "We design LinkedIn prospecting around a clear buyer hypothesis, relevant research, and human follow-up—so connection requests have a reason to exist.", proof: "I can send an example prospecting brief for your buyer profile.", close: "Should I send it over?" },
  "staffing-dedicated-devs": { opener: "I saw {{hiringObservation}} at {{companyName}}.", value: "We provide dedicated engineers who join an existing product rhythm with defined ownership, overlap hours, and transparent delivery management.", proof: "I can send the capability profile and onboarding plan we would use for the type of role you are hiring.", close: "Would that help with planning?" },
  "staffing-augmentation": { opener: "I came across {{teamObservation}} at {{companyName}}.", value: "Our augmentation model is for specific gaps—an experienced engineer, a product pod, or a specialist—not a generic bench of CVs.", proof: "I can outline how we would define the role, evaluate fit, and avoid adding coordination overhead.", close: "Relevant to your team?" },
  "recruitment-employer": { opener: "I saw {{hiringObservation}} and thought it might be relevant to reach out.", value: "We recruit in this market by qualifying for the real role requirements first, then presenting a small, accountable shortlist rather than a volume of speculative CVs.", proof: "I can share how we would map and approach the candidate market for this hire.", close: "Would a brief call be worthwhile?" },
  "recruitment-reengagement": { opener: "I am getting in touch because {{roleObservation}}.", value: "I have a role that may be relevant to the direction you previously indicated. If it is not, a quick no is completely fine.", proof: "I can send the role summary, company context, and salary range before asking for a conversation.", close: "May I send the details?" },
  "design-branding": { opener: "I was looking at {{companyName}} and {{brandObservation}}.", value: "We help teams turn a changing product or market position into a brand system their sales, product, and marketing teams can actually use.", proof: "I can send a short point of view on the first brand decision I would clarify, based on what is public.", close: "Would that be useful?" },
  "design-uiux": { opener: "I tried {{companyName}}'s public journey and {{uxObservation}}.", value: "Our UX work starts with the highest-value user journey, then uses evidence to simplify the decisions customers have to make.", proof: "I can send a brief, respectful walkthrough of the one journey I reviewed and the questions I would test.", close: "Open to that?" },
  "video-product": { opener: "I came across {{companyName}} and {{productObservation}}.", value: "We produce product videos that help a specific buyer understand what changes for them—not generic brand films with a feature list.", proof: "I can send a treatment outline for a 60–90 second video based on the public story you are already telling.", close: "Would you like to see it?" },
  "video-short-form": { opener: "I saw {{contentObservation}} from {{companyName}}.", value: "We help teams turn real expertise, launches, and customer stories into a repeatable short-form series rather than one-off posts.", proof: "I can send three content angles that build on that public signal, with no need to invent a new content pillar.", close: "Worth sharing?" },
};

const email = (subject: string, body: string, delayDays: number): AgencyCampaignTemplateStep => ({
  subject,
  body,
  delayDays,
});

const makeThreeStepTemplate = (seed: TemplateSeed): AgencyCampaignTemplate => ({
  ...seed,
  requiredVariables: [
    "firstName",
    "companyName",
    ...Array.from(seed.observation.matchAll(/{{\s*([^}\s]+)\s*}}/g), (match) => match[1]),
    "senderName",
  ],
  steps: [
    email(
      `Quick idea for {{companyName}}`,
      `<p>Hi {{firstName}},</p><p>${TEMPLATE_ANGLES[seed.id].opener}</p><p>${TEMPLATE_ANGLES[seed.id].value}</p><p>${TEMPLATE_ANGLES[seed.id].close}</p><p>Regards,<br>{{senderName}}</p>`,
      0,
    ),
    email(
      `Re: Quick idea for {{companyName}}`,
      `<p>Hi {{firstName}},</p><p>A useful next step might be more concrete than a call: ${TEMPLATE_ANGLES[seed.id].proof}</p><p>${TEMPLATE_ANGLES[seed.id].close}</p><p>Regards,<br>{{senderName}}</p>`,
      3,
    ),
    email(
      `Re: Quick idea for {{companyName}}`,
      `<p>Hi {{firstName}},</p><p>I’ll leave this here for now. If ${seed.offer} becomes a priority, I’m happy to share the notes when the timing is better.</p><p>Thanks for considering it,<br>{{senderName}}</p>`,
      5,
    ),
  ],
});

const makeTwoStepTemplate = (seed: TemplateSeed): AgencyCampaignTemplate => ({
  ...seed,
  requiredVariables: [
    "firstName",
    "companyName",
    ...Array.from(seed.observation.matchAll(/{{\s*([^}\s]+)\s*}}/g), (match) => match[1]),
    "senderName",
  ],
  steps: [
    email(
      `A question about {{companyName}}`,
      `<p>Hi {{firstName}},</p><p>${TEMPLATE_ANGLES[seed.id].opener}</p><p>${TEMPLATE_ANGLES[seed.id].value}</p><p>${TEMPLATE_ANGLES[seed.id].close}</p><p>Regards,<br>{{senderName}}</p>`,
      0,
    ),
    email(
      `Re: A question about {{companyName}}`,
      `<p>Hi {{firstName}},</p><p>${TEMPLATE_ANGLES[seed.id].proof}</p><p>${TEMPLATE_ANGLES[seed.id].close}</p><p>Best,<br>{{senderName}}</p>`,
      4,
    ),
  ],
});

const common = {
  requiredVariables: ["firstName", "companyName", "observation", "senderName"],
  optionalVariables: ["website", "role", "industry"],
  sendingRecommendation:
    "Review every observation before sending. Keep the audience narrow, send from an identified sender, and use the campaign’s existing unsubscribe footer.",
};

/** Curated templates intentionally prompt the sender for a verifiable observation. */
export const AGENCY_CAMPAIGN_TEMPLATES: AgencyCampaignTemplate[] = [
  makeThreeStepTemplate({ ...common, id: "web-redesign", name: "Website redesign outreach", description: "For businesses with a clear, verifiable website improvement opportunity.", agencyTypes: ["Web development"], acquisitionGoals: ["Website redesign"], recommendedProspectProfile: "Established businesses whose public site no longer reflects their offering or makes enquiries difficult.", prospectResearchGuidance: "Review a public page and record one factual, helpful observation. Never invent conversion or performance issues.", offer: "website redesigns that make it easier for visitors to understand and enquire", observation: "{{websiteObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "web-maintenance", name: "Website maintenance services", description: "For agencies offering ongoing website support.", agencyTypes: ["Web development"], acquisitionGoals: ["Maintenance retainers"], recommendedProspectProfile: "Teams with content-heavy or business-critical public websites.", prospectResearchGuidance: "Refer only to visible maintenance needs, such as outdated public information or a clearly broken journey.", offer: "ongoing website maintenance and improvement", observation: "{{websiteObservation}}" }),
  makeThreeStepTemplate({ ...common, id: "app-mvp", name: "MVP development partnership", description: "Start conversations with founders validating a software product.", agencyTypes: ["App development"], acquisitionGoals: ["MVP development"], recommendedProspectProfile: "Founders with a defined product concept, pilot, or funding signal.", prospectResearchGuidance: "Use public product announcements or job posts; do not imply knowledge of private plans.", offer: "MVP planning and product development", observation: "{{productObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "app-modernization", name: "Mobile app modernization", description: "For product teams with a public app that needs a considered refresh.", agencyTypes: ["App development"], acquisitionGoals: ["App modernization"], recommendedProspectProfile: "Businesses with an existing mobile app or customer portal.", prospectResearchGuidance: "Mention a public app-store listing, release note, or user-flow observation—not assumed technical debt.", offer: "mobile app modernization and UX improvements", observation: "{{appObservation}}" }),
  makeThreeStepTemplate({ ...common, id: "seo-technical-audit", name: "Technical SEO audit", description: "Offer a focused, evidence-led technical SEO review.", agencyTypes: ["SEO"], acquisitionGoals: ["SEO audit"], recommendedProspectProfile: "Companies with search-dependent acquisition and a multi-page public site.", prospectResearchGuidance: "Use an observable search or site issue and phrase it as an invitation to review, not a guarantee.", offer: "technical SEO audits and prioritised fixes", observation: "{{seoObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "seo-local", name: "Local SEO visibility", description: "For location-based businesses seeking more qualified local discovery.", agencyTypes: ["SEO"], acquisitionGoals: ["Local SEO"], recommendedProspectProfile: "Multi-location or service-area businesses with a clear local customer base.", prospectResearchGuidance: "Check public local listings and location pages. Avoid claims about rankings unless you can substantiate them.", offer: "local search visibility and location-page optimisation", observation: "{{localSearchObservation}}" }),
  makeThreeStepTemplate({ ...common, id: "marketing-audit", name: "Marketing audit", description: "A practical audit offer for growing B2B teams.", agencyTypes: ["Digital marketing"], acquisitionGoals: ["Marketing audit"], recommendedProspectProfile: "Businesses investing in growth with a public marketing footprint.", prospectResearchGuidance: "Anchor the note in a specific campaign, landing page, or messaging observation.", offer: "marketing audits that identify practical growth opportunities", observation: "{{marketingObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "paid-advertising", name: "Paid advertising services", description: "For teams where paid acquisition is a visible fit.", agencyTypes: ["Digital marketing"], acquisitionGoals: ["Paid media management"], recommendedProspectProfile: "Companies with clear offers, conversion paths, and capacity to handle demand.", prospectResearchGuidance: "Do not claim to see ad performance. Use public messaging or campaign landing pages only.", offer: "paid advertising strategy and campaign management", observation: "{{campaignObservation}}" }),
  makeThreeStepTemplate({ ...common, id: "cold-email-appointments", name: "Appointment setting", description: "For B2B companies that need a consistent pipeline of qualified conversations.", agencyTypes: ["Cold email agency"], acquisitionGoals: ["Appointment setting"], recommendedProspectProfile: "B2B firms with a defined ideal customer and consultative sales motion.", prospectResearchGuidance: "Personalise around their market, offer, or public growth initiative—not fabricated pipeline problems.", offer: "thoughtful outbound appointment setting", observation: "{{businessObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "cold-email-management", name: "Outbound management", description: "Offer managed outbound operations for an established sales team.", agencyTypes: ["Cold email agency"], acquisitionGoals: ["Outbound management"], recommendedProspectProfile: "Teams that already have a proven offer and sales follow-up process.", prospectResearchGuidance: "Reference a verifiable sales or positioning detail before offering help.", offer: "managed outbound programmes with transparent reporting", observation: "{{businessObservation}}" }),
  makeThreeStepTemplate({ ...common, id: "linkedin-founder", name: "Founder-led lead generation", description: "For founders who want a credible, repeatable LinkedIn motion.", agencyTypes: ["LinkedIn marketing"], acquisitionGoals: ["Founder-led lead generation"], recommendedProspectProfile: "Founder-led B2B businesses where the founder’s point of view is a differentiator.", prospectResearchGuidance: "Use a recent public post or company announcement as context; avoid pretending to follow them closely.", offer: "founder-led LinkedIn outreach and relationship building", observation: "{{linkedinObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "linkedin-prospecting", name: "B2B LinkedIn prospecting", description: "A targeted prospecting offer for B2B teams.", agencyTypes: ["LinkedIn marketing"], acquisitionGoals: ["B2B prospecting"], recommendedProspectProfile: "Sales-led B2B companies with a well-defined buyer role.", prospectResearchGuidance: "Tie the message to a public positioning or audience signal, not inferred LinkedIn activity.", offer: "relevant B2B prospecting on LinkedIn", observation: "{{prospectingObservation}}" }),
  makeThreeStepTemplate({ ...common, id: "staffing-dedicated-devs", name: "Dedicated developers", description: "For product teams considering flexible engineering capacity.", agencyTypes: ["IT staffing"], acquisitionGoals: ["Dedicated developers"], recommendedProspectProfile: "Software teams with public hiring signals or a visible product roadmap.", prospectResearchGuidance: "Mention only public hiring or product information. Do not assume internal delivery pressure.", offer: "dedicated engineering capacity for product teams", observation: "{{hiringObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "staffing-augmentation", name: "Team augmentation", description: "Offer specialist capacity to an existing engineering organisation.", agencyTypes: ["IT staffing"], acquisitionGoals: ["Team augmentation"], recommendedProspectProfile: "Companies with in-house engineering teams and intermittent specialist needs.", prospectResearchGuidance: "Base personalisation on role advertisements or public product needs.", offer: "flexible team augmentation", observation: "{{teamObservation}}" }),
  makeThreeStepTemplate({ ...common, id: "recruitment-employer", name: "Employer acquisition", description: "For recruitment firms introducing a specialist hiring partnership.", agencyTypes: ["Recruitment"], acquisitionGoals: ["Employer acquisition"], recommendedProspectProfile: "Companies actively hiring in the recruiter’s niche.", prospectResearchGuidance: "Use a live, public vacancy or growth announcement and never misrepresent candidate availability.", offer: "specialist hiring support", observation: "{{hiringObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "recruitment-reengagement", name: "Candidate re-engagement", description: "For agencies reconnecting candidates with a relevant opportunity.", agencyTypes: ["Recruitment"], acquisitionGoals: ["Candidate re-engagement"], recommendedProspectProfile: "Candidates with prior consent or an appropriate legitimate-contact basis.", prospectResearchGuidance: "Reference the candidate’s actual prior interaction or stated interests. Keep the message transparent and easy to opt out of.", offer: "relevant career opportunities", observation: "{{roleObservation}}" }),
  makeThreeStepTemplate({ ...common, id: "design-branding", name: "Branding refresh", description: "For brands whose public identity no longer matches their product or audience.", agencyTypes: ["Design"], acquisitionGoals: ["Branding"], recommendedProspectProfile: "Growing businesses with a changing offer, audience, or market position.", prospectResearchGuidance: "Point to a concrete public brand touchpoint; describe it respectfully as an opportunity.", offer: "brand strategy and identity design", observation: "{{brandObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "design-uiux", name: "UI/UX improvement", description: "For product teams with an observable user journey worth refining.", agencyTypes: ["Design"], acquisitionGoals: ["UI/UX improvement"], recommendedProspectProfile: "SaaS or digital-product teams with a live public flow.", prospectResearchGuidance: "Use a direct, public user journey and avoid asserting usability findings as facts.", offer: "UI/UX improvements for clearer customer journeys", observation: "{{uxObservation}}" }),
  makeThreeStepTemplate({ ...common, id: "video-product", name: "Product video outreach", description: "Offer product storytelling to teams with a complex offer to explain.", agencyTypes: ["Video production"], acquisitionGoals: ["Product videos"], recommendedProspectProfile: "B2B or technical businesses with an offering that benefits from demonstration.", prospectResearchGuidance: "Reference a public product page, launch, or feature—not assumed content gaps.", offer: "product videos that clarify a complex offer", observation: "{{productObservation}}" }),
  makeTwoStepTemplate({ ...common, id: "video-short-form", name: "Short-form content", description: "For brands with a credible public content angle to develop.", agencyTypes: ["Video production"], acquisitionGoals: ["Short-form content"], recommendedProspectProfile: "Brands with frequent launches, expertise, or customer stories to share.", prospectResearchGuidance: "Personalise from a recent public campaign or content asset. Never claim familiarity you do not have.", offer: "short-form video content for distribution", observation: "{{contentObservation}}" }),
];

export const AGENCY_TEMPLATE_FILTERS = ["All", "Web development", "SEO", "Digital marketing", "Recruitment", "App development", "Cold email agency", "LinkedIn marketing", "IT staffing", "Design", "Video production"] as const;
