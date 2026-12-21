// Provider navigation only. Record values are supplied by the existing health API.
export const DNS_PROVIDER_GUIDES = {
  Cloudflare: {
    dashboard: "https://dash.cloudflare.com/",
    documentation: "https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/",
    navigation: "Select your domain, then open DNS → Records.",
    instruction: "Find the existing record by name and type. Edit it when appropriate, or create a record only if it is missing.",
  },
  GoDaddy: {
    dashboard: "https://dcc.godaddy.com/",
    documentation: "https://www.godaddy.com/help/add-a-txt-record-19232",
    navigation: "Open your Domain Portfolio, choose the domain and select DNS.",
    instruction: "Locate the existing record in the DNS list or use Add New Record if it is missing. Choose the record type supplied in the guide.",
  },
  Namecheap: {
    dashboard: "https://ap.www.namecheap.com/",
    documentation: "https://www.namecheap.com/support/knowledgebase/article.aspx/434/2237/how-do-i-set-up-host-records-for-a-domain/",
    navigation: "Open Domain List → Manage for the domain → Advanced DNS.",
    instruction: "In Host Records, edit the matching record or add a new record if it is missing. Use a relative host name, not the full domain. If Host Records is unavailable, check the authoritative DNS provider.",
  },
  "AWS Route 53": {
    dashboard: "https://console.aws.amazon.com/route53/",
    documentation: "https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-creating.html",
    navigation: "Open Hosted zones and select the existing public hosted zone for this domain.",
    instruction: "Select the matching record to edit, or choose Create record for a missing record. Do not create a second hosted zone.",
  },
} as const;
