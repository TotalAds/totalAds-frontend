import type { AgencyOnboardingProgress } from "../../lib/agencyOnboarding";

export const milestones = {
  mailbox: "first_mailbox_connected",
  leads: "first_prospects_imported",
  campaign: "first_campaign_created",
  launched: "first_campaign_launched",
  reply: "first_reply_received",
};
export type Milestone = keyof typeof milestones;
export type Lesson = "accounts" | "leads" | "campaigns" | "editor" | "inbox";
export type Saved = Partial<Record<Lesson, boolean>> & {
  tour?: { status: "skipped" | "paused" | "completed"; step: number };
  checklist?: "open" | "collapsed" | "hidden";
  reviewedHealth?: boolean;
  milestones?: Milestone[];
};
export type Snapshot = Record<Milestone, boolean> & {
  profile?: AgencyOnboardingProgress;
  draft?: string;
  saved: Saved;
};
export type Tip = [title: string, text: string, target?: string];
export const routes = {
  accounts: "/email/sending-accounts",
  leads: "/email/leads",
  campaigns: "/email/campaigns",
  inbox: "/email/inbox",
};
export function lessonAt(path: string): Lesson | undefined {
  if (/^\/email\/campaigns\/\d+$/.test(path)) return "editor";
  return (Object.keys(routes) as (keyof typeof routes)[]).find(
    (k) => routes[k] === path,
  );
}

export function buildGuide(
  d: Snapshot,
  first: string,
  canEdit: boolean,
  admin: boolean,
) {
  const p = d.profile;
  const goal = p?.goal || "agency";
  const monitor = goal === "monitor";
  const market = p?.markets?.[0];
  const service = p?.services?.[0];
  const region = ["United Kingdom", "United States", "UAE"].includes(
    market || "",
  )
    ? "the " + market
    : market;
  const where = region ? " in " + region : "";
  const audience =
    goal === "recruitment"
      ? "employers or candidates"
      : goal === "clients"
        ? "your client’s prospects"
        : "potential clients";
  const subject =
    goal === "recruitment" ? "Hiring conversations" : service || "New business";
  const suggestion = [subject, market].filter(Boolean).join(" · ");
  const intro = monitor
    ? "Check which mailboxes can send and spot issues before they interrupt delivery."
    : "Reach " +
      audience +
      where +
      ", schedule follow-ups and keep replies together.";
  const account: Tip = [
    "Sending Accounts",
    d.mailbox
      ? "Your mailbox is connected. Open it to check its daily limit and resolve any sending issues."
      : "Connect the mailbox you want recipients to see. You can use Google, Microsoft, Zoho or SMTP.",
    "sending-accounts",
  ];
  const health: Tip = [
    "Spot delivery problems",
    "Check for unhealthy mailboxes and active incidents. Open an account to see what needs attention.",
    "health",
  ];
  const tour: Tip[] = [
    [
      first ? "Welcome, " + first + "!" : "Welcome to LeadSnipper",
      canEdit
        ? intro
        : "Follow your team’s outreach and see where conversations need attention.",
    ],
    [
      "Your dashboard",
      monitor
        ? "Start with mailbox health. You can monitor delivery without creating a campaign."
        : "Follow contacts from their first email to a reply or meeting. These numbers fill in as your team sends.",
      "dashboard",
    ],
  ];
  if (goal === "clients" && admin)
    tour.push([
      "Keep clients separate",
      "Choose the right workspace before importing a client’s list or connecting a sender.",
      "workspaces",
    ]);
  if (canEdit) tour.push(account);
  if (!monitor)
    tour.push(
      [
        "Leads",
        canEdit
          ? "Bring your own list of " +
            audience +
            where +
            ". Start with a few contacts so you can check every detail."
          : "See the contacts your team has added.",
        "leads",
      ],
      [
        "Campaigns",
        canEdit
          ? "Group your outreach under a name like “" +
            suggestion +
            "”. Add a first email and a follow-up for people who haven’t replied."
          : "Open a campaign to review its results.",
        "campaigns",
      ],
      [
        "Inbox",
        "Read replies from connected accounts. Open a conversation to see the original email and the response.",
        "inbox",
      ],
    );
  tour.push(health);
  const lessons: Record<Lesson, Tip[]> = {
    accounts: [
      d.mailbox
        ? [
            "Your mailbox is connected",
            "Open a mailbox to check how it’s performing. Choose Add account if you want to connect another address.",
            "account-list",
          ]
        : [
            "Connect your mailbox",
            "Choose Add account, select your provider and authorize the address you want to send from.",
            "connect",
          ],
      [
        "Review account health",
        "Open a mailbox to check its connection, sending limits and domain health. Review any warnings before sending.",
        "account-list",
      ],
      [
        "Check your domain",
        "SPF and DKIM help providers check who sent your email. If a check fails, review the recommended DNS changes with your domain administrator.",
        "account-list",
      ],
    ],
    leads: [
      [
        "Prepare a small list",
        "Create a CSV or Excel file with an email column. Include first name and company if you want to personalize the message.",
        "upload",
      ],
      [
        "Check the import",
        "Choose Bulk Upload, select the email column and check for duplicates. Review the imported contacts before adding them to a campaign.",
        "upload",
      ],
    ],
    campaigns: [
      [
        "Name your campaign",
        "Choose New Campaign. Try “" +
          suggestion +
          "” so you can recognize this audience later.",
        "new",
      ],
      [
        "Build a draft",
        "Open the draft to add leads, write your sequence and choose a sender. Creating the draft sends nothing.",
        "new",
      ],
    ],
    editor: [
      [
        "Choose your audience",
        "Open Leads to add the people you want to contact. Check the list belongs to this campaign.",
        "tab-leads",
      ],
      [
        "Write your sequence",
        goal === "recruitment"
          ? "Mention the role and ask one clear question. Add a follow-up for people who haven’t replied."
          : "Start with a specific problem you can solve. Ask one question and add a short follow-up for a few days later.",
        "tab-sequence",
      ],
      [
        "Set sending hours",
        "Choose weekdays and hours that suit your audience." +
          (p?.timezone ? " Your setup timezone is " + p.timezone + "." : ""),
        "tab-schedule",
      ],
      [
        "Choose your sender",
        "In Options, check the sending accounts and daily limits. Make sure the reply address is correct.",
        "tab-options",
      ],
      [
        "Review before launch",
        "Check the audience, message, schedule and sender together. Only choose Launch Campaign when you’re ready to send.",
        "launch",
      ],
    ],
    inbox: [
      [
        "Find replies",
        "Select a conversation to read the thread. Use the filters to narrow down your inbox.",
        "inbox-header",
      ],
      [
        "Decide what comes next",
        "Review the reply category and opportunity status. Open the reply editor when you’re ready to respond.",
        "inbox-header",
      ],
    ],
  };
  const tasks: [boolean, string, string, string][] = canEdit
    ? [
        [
          d.mailbox,
          "Connect a mailbox",
          "Choose the address your recipients will see.",
          routes.accounts,
        ],
      ]
    : [];
  if (monitor && canEdit)
    tasks.push([
      !!d.saved.reviewedHealth,
      "Review mailbox health",
      "Open a connected mailbox and review its checks.",
      routes.accounts,
    ]);
  if (!monitor && canEdit)
    tasks.push(
      [
        d.leads,
        "Import your first leads",
        "Upload a CSV or Excel list of " + audience + where + ".",
        routes.leads,
      ],
      [
        d.campaign,
        "Create a campaign",
        "Start a draft called “" + suggestion + "”.",
        routes.campaigns,
      ],
      [
        d.launched,
        "Review and launch",
        "Check recipients, follow-ups, schedule and sender.",
        d.draft ? routes.campaigns + "/" + d.draft : routes.campaigns,
      ],
    );
  return { goal, monitor, suggestion, tour, lessons, tasks };
}
