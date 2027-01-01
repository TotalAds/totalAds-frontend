import { useState } from "react";

const leads = ["Maya", "Arjun", "Sara"];

function examples(
  target: string,
  name: string,
  hiring: boolean,
): [string, string][] {
  switch (target) {
    case "dashboard":
      return [
        ["Contacted", "20 people received your first email."],
        ["Replied", "4 of those 20 replied. That’s a 20% reply rate."],
        [
          "Meetings",
          "1 person booked a meeting. That’s 5% of the people contacted.",
        ],
      ];
    case "sending-accounts":
    case "connect":
    case "tab-options":
      return [
        [
          "Gmail",
          "Choose Google and approve the account you want to send from.",
        ],
        ["Outlook", "Choose Microsoft and sign in with your work mailbox."],
        ["SMTP", "Use your provider’s outgoing mail settings."],
      ];
    case "workspaces":
      return [
        ["Studio A", "Studio A · 12 leads · Website audits"],
        ["Studio B", "Studio B · 8 leads · Hiring outreach"],
      ];
    case "leads":
    case "upload":
    case "tab-leads":
      return leads.map((person) => [
        person,
        person.toLowerCase() +
          "@example.com · Hi " +
          person +
          ", thanks for connecting!",
      ]);
    case "campaigns":
    case "new":
    case "tab-sequence":
    case "tab-schedule":
    case "launch":
      return [
        [
          "Day 1",
          "Hi " +
            name +
            (hiring
              ? ", are you still hiring for your design team?"
              : ", I noticed your booking form is hard to use on mobile. Can I send two ideas?"),
        ],
        [
          "Day 4",
          hiring
            ? "Would a shortlist of available designers help?"
            : "Would a quick screen recording help?",
        ],
        [
          "Reply",
          name +
            " replied. Review the conversation in Inbox before following up.",
        ],
      ];
    case "inbox":
    case "inbox-header":
      return [
        ["Read reply", name + " wrote “Sounds good. Can we talk on Friday?”"],
        [
          "Interested",
          "Marked interested in this example. Next, suggest a time.",
        ],
        ["Reply draft", "Hi " + name + ", would Friday at 11 am work for you?"],
      ];
    case "health":
    case "account-list":
      return [
        ["Healthy", "Mailbox connected. Keep an eye on sending volume."],
        [
          "Needs attention",
          "Connection expired. Reconnect the account before sending again.",
        ],
        [
          "DNS",
          "If DKIM fails, ask your domain administrator to check the signing record.",
        ],
      ];
    default:
      return [];
  }
}

export function Practice({
  target,
  person,
  select,
  hiring,
  onPractice,
}: {
  target: string;
  person: number;
  select: (i: number) => void;
  hiring: boolean;
  onPractice: () => void;
}) {
  const [tab, setTab] = useState(0);
  const choices = examples(target, leads[person], hiring);
  if (!choices.length) return null;
  const audience = ["leads", "upload", "tab-leads"].includes(target);
  const active = audience ? person : tab;
  return (
    <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/70 p-3 text-sm dark:border-slate-700 dark:bg-slate-800">
      <div className="text-xs font-medium text-blue-800 dark:text-blue-200">
        {audience ? "Pick a sample lead" : "Try an example"} · Nothing is sent
      </div>
      <div className="my-2 flex flex-wrap gap-1.5">
        {choices.map(([label], i) => (
          <button
            key={label}
            aria-pressed={active === i}
            className={
              "rounded-lg px-2.5 py-2 text-xs font-semibold " +
              (active === i
                ? "bg-blue-600 text-white"
                : "bg-white text-slate-700 shadow-sm hover:text-blue-700 dark:bg-slate-700 dark:text-white")
            }
            onClick={() => {
              if (audience) select(i);
              else setTab(i);
              onPractice();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="min-h-[60px] leading-5">
        {choices[active][1]}
      </p>
    </div>
  );
}
