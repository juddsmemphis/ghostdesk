/**
 * The connector gallery: services a bot can plug into, with what each costs and how it connects. Plain data, no
 * imports, so the browser and the tests can both read it. Fees and sign-in behaviour were checked against each
 * vendor's own documentation on CHECKED; vendors change these, so every tile links to the page it came from.
 *
 * Only services that cost nothing beyond a normal free account, and that an app which is not registered with
 * the vendor can connect to, are tiles. The rest are listed in UNAVAILABLE with the reason.
 */
export const CHECKED = "2026-12-09";

export type Connector = {
  id: string;
  name: string;
  blurb: string;
  /** signin: "Allow access" in the browser. none: no account needed. token: paste a free personal token. google/microsoft: guided setup. */
  how: "signin" | "none" | "token" | "google" | "microsoft";
  /** What it costs, in plain words. */
  fee: string;
  /** Something to know before connecting. */
  note?: string;
  url?: string;
  /** token: the header to send and where the person gets the token. */
  token?: { header: string; prefix: string; label: string; where: string; link: string };
  /** google: which official Google server. */
  scopes?: string;
  docs: string;
};

export const CONNECTORS: Connector[] = [
  // One tap: sign in with the browser, free account, registers itself automatically.
  { id: "notion", name: "Notion", blurb: "Search and edit your pages and databases.", how: "signin", fee: "Free account", url: "https://mcp.notion.com/mcp", docs: "https://developers.notion.com/docs/mcp" },
  { id: "linear", name: "Linear", blurb: "Read and update issues and projects.", how: "signin", fee: "Free account", url: "https://mcp.linear.app/mcp", docs: "https://linear.app/docs/mcp" },
  { id: "sentry", name: "Sentry", blurb: "Look into errors and issues.", how: "signin", fee: "Free account", url: "https://mcp.sentry.dev/mcp", docs: "https://mcp.sentry.dev/" },
  { id: "cloudflare", name: "Cloudflare", blurb: "Manage sites, DNS and workers.", how: "signin", fee: "Free account", note: "Can change real settings; every action asks you first.", url: "https://mcp.cloudflare.com/mcp", docs: "https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/" },
  { id: "canva", name: "Canva", blurb: "Create and export designs.", how: "signin", fee: "Free account", note: "Resizing, autofill and brand kits need Canva Pro.", url: "https://mcp.canva.com/mcp", docs: "https://www.canva.dev/docs/apps/mcp/access/" },
  { id: "monday", name: "monday.com", blurb: "Read and update boards and items.", how: "signin", fee: "Free account", note: "Your workspace admin may need to allow it.", url: "https://mcp.monday.com/mcp", docs: "https://developer.monday.com/api-reference/docs/integrate-with-monday-mcp" },
  { id: "airtable", name: "Airtable", blurb: "Read and update your bases.", how: "signin", fee: "Free account", url: "https://mcp.airtable.com/mcp", docs: "https://support.airtable.com/articles/9897799762" },
  { id: "stripe", name: "Stripe", blurb: "Look up customers, payments and invoices.", how: "signin", fee: "Free account", note: "It can move money. Every action asks you first. Sign-in lasts 14 days.", url: "https://mcp.stripe.com", docs: "https://docs.stripe.com/mcp" },
  // No account needed.
  { id: "deepwiki", name: "DeepWiki", blurb: "Ask questions about any public GitHub project.", how: "none", fee: "Free, no account", url: "https://mcp.deepwiki.com/mcp", docs: "https://docs.devin.ai/work-with-devin/deepwiki-mcp" },
  { id: "mslearn", name: "Microsoft Learn", blurb: "Search Microsoft's official documentation.", how: "none", fee: "Free, no account", url: "https://learn.microsoft.com/api/mcp", docs: "https://learn.microsoft.com/en-us/training/support/mcp" },
  { id: "context7", name: "Context7", blurb: "Up-to-date documentation for code libraries.", how: "none", fee: "Free, no account", url: "https://mcp.context7.com/mcp", docs: "https://github.com/upstash/context7" },
  // A free personal token you paste in.
  {
    id: "github",
    name: "GitHub",
    blurb: "Read repositories, issues and pull requests.",
    how: "token",
    fee: "Free account",
    note: "Make the token read-only unless you want changes.",
    url: "https://api.githubcopilot.com/mcp/",
    token: { header: "Authorization", prefix: "Bearer ", label: "GitHub personal access token", where: "github.com, Settings, Developer settings, Personal access tokens", link: "https://github.com/settings/personal-access-tokens/new" },
    docs: "https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp/set-up-the-github-mcp-server",
  },
  // Guided: free, about ten minutes, your own client from Google or Microsoft.
  { id: "gmail", name: "Gmail", blurb: "Read, search and draft email.", how: "google", fee: "Free", note: "Google needs a one-time setup in your own Google account.", url: "https://gmailmcp.googleapis.com/mcp/v1", scopes: "Gmail", docs: "https://developers.google.com/workspace/guides/configure-mcp-servers" },
  { id: "gdrive", name: "Google Drive", blurb: "Find and read your documents.", how: "google", fee: "Free", note: "Google needs a one-time setup in your own Google account.", url: "https://drivemcp.googleapis.com/mcp/v1", scopes: "Drive", docs: "https://developers.google.com/workspace/guides/configure-mcp-servers" },
  { id: "gcal", name: "Google Calendar", blurb: "See and add events.", how: "google", fee: "Free", note: "Google needs a one-time setup in your own Google account.", url: "https://calendarmcp.googleapis.com/mcp/v1", scopes: "Calendar", docs: "https://developers.google.com/workspace/guides/configure-mcp-servers" },
  { id: "m365", name: "Outlook, OneDrive and Microsoft 365", blurb: "Mail, calendar and files from Microsoft.", how: "microsoft", fee: "Free (a personal account is free; a work account uses your own Microsoft 365 licence)", note: "Runs a small helper program on this computer. Work accounts may need their admin to allow it.", docs: "https://github.com/softeria/ms-365-mcp-server" },
];

/** Not tiles, and why: they cost money, or only work for apps the vendor has approved. */
export const UNAVAILABLE: { name: string; why: string }[] = [
  { name: "Slack", why: "Slack only allows apps it has approved or your own workspace's apps, with an admin's approval." },
  { name: "Asana", why: "Needs credentials you register with Asana yourself." },
  { name: "HubSpot", why: "Needs a HubSpot connector set up by an admin." },
  { name: "Box", why: "A Box admin has to switch it on." },
  { name: "Figma", why: "Only approved apps can connect, and a free plan allows 20 uses a month." },
  { name: "Dropbox", why: "Only approved apps can connect." },
  { name: "Square", why: "Only approved addresses can connect." },
  { name: "Vercel", why: "Only approved apps can connect." },
  { name: "Atlassian (Jira, Confluence)", why: "Searching uses paid credits, and the free plan's terms are not clear." },
];

/** Microsoft's helper: run once in a terminal to sign in, then it runs from here. */
export const M365 = { command: "npx", args: ["-y", "@softeria/ms-365-mcp-server@0.202.0"], orgFlag: "--org-mode", login: "npx -y @softeria/ms-365-mcp-server@0.202.0 --login" };
