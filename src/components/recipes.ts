/** Ready-made scheduled jobs. `needs` names an app the job reads from; it is matched against the names of the apps connected to the bot. */
export type Recipe = {
  id: string;
  title: string;
  blurb: string;
  name: string;
  when: "daily" | "weekdays" | "weekly";
  time: string;
  day?: number;
  prompt: string;
  needs?: { label: string; match: RegExp };
};

export const RECIPES: Recipe[] = [
  {
    id: "brief",
    title: "Morning brief",
    blurb: "A short summary of what it remembers and what is in its files, every weekday. Its computer needs to be awake to list the files.",
    name: "Morning brief",
    when: "weekdays",
    time: "08:00",
    prompt: "Give me a short morning brief: what is in /workspace, anything I asked you to remember that is due soon, and what to focus on today.",
  },
  {
    id: "email",
    title: "Email check",
    blurb: "Looks through new email and lists what needs a reply. It asks you to approve reading your mail each time, and won't send anything without asking you.",
    name: "Email check",
    when: "weekdays",
    time: "08:00",
    prompt: "Look at my unread email from the last day. List the ones that need a reply, with one line on why. Do not send, move or delete anything.",
    needs: { label: "Gmail or Outlook", match: /gmail|outlook/i },
  },
  {
    id: "calendar",
    title: "Today's calendar",
    blurb: "Lists today's events in order and points out any that overlap.",
    name: "Today's calendar",
    when: "weekdays",
    time: "07:30",
    prompt: "List today's calendar events in time order and point out any that overlap. Do not change anything.",
    needs: { label: "Google Calendar or Outlook", match: /calendar|outlook/i },
  },
  {
    id: "watch",
    title: "Watch a web page",
    blurb: "Checks a page every day and tells you what changed. It asks before saving its notes each time. Replace the address in the text before saving.",
    name: "Page watch",
    when: "daily",
    time: "09:00",
    prompt: "Read https://example.com. Compare it with what you saved last time in /workspace/page-watch.txt, tell me what changed, then save a short summary of the page there.",
  },
  {
    id: "tidy",
    title: "Weekly memory tidy",
    blurb: "Looks over what it remembers and suggests what is out of date. It only suggests, it changes nothing.",
    name: "Memory tidy",
    when: "weekly",
    time: "18:00",
    day: 0,
    prompt: "Read through what you remember about me and my work. List any notes that look out of date or repeated, and suggest what to keep. Do not change anything.",
  },
];

/** Whether the app a recipe needs is already connected (names come from the bot's switched-on connections). */
export const recipeReady = (r: Recipe, connected: string[]) => !r.needs || connected.some((n) => r.needs!.match.test(n));
