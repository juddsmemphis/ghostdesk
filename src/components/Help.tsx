"use client";

import { useEscape } from "./useEscape";

/** Plain answers to what a new person wonders first. Kept short, and only things the app really does. */
const ANSWERS: { q: string; a: string }[] = [
  {
    q: "What is each part?",
    a: "Chat is where you talk to a bot. In the panel on the right, Activity holds its scheduled jobs, what wakes it up, the apps connected to it and its computer. Library holds the files and documents it keeps. Personality holds who it is, what it remembers, its schedule and the house rules. Vault (bottom left) keeps passwords, cards and details, and Settings shows your model key and whether Telegram and the nightly digest are on.",
  },
  {
    q: "Why did it ask me?",
    a: "Reading and looking things up happen by themselves. Changing things asks first: running a command that changes files, using a connected app, using the Vault, typing a code for you, and clicking or submitting on a web page. You see what it wants to do, and nothing happens until you approve it. Reject it and the bot is told you said no. Opening and reading a page does not ask, so remember that for sites its computer is signed in to.",
  },
  {
    q: "What can it see?",
    a: "Its own chat, notes and files, the apps you connected to it, and the open web through its own private computer, including any site you sign in to there. That computer is sandboxed, so it cannot see the rest of your machine. A Vault entry is used only by bots you allowed (entries made before that setting count as all bots), and the password never enters the chat: it is typed into the page for the bot.",
  },
  {
    q: "How do I stop it?",
    a: "Press Stop under the message box to stop a chat turn. Switch a scheduled job off with its toggle, or remove it. Open its screen and press 'Put to sleep' to stop its computer. Scheduled jobs, triggers and Telegram keep working for as long as the GhostDesk server runs, even with its window closed: stop the server (Ctrl+C in its window) to stop everything.",
  },
  {
    q: "Is it free?",
    a: "The app is free and open source. Models are the only cost: free ones cost nothing, and the paid ones in the model menu use your own OpenRouter credit. Some connected apps need an account with that service, and a few services charge for their own features. The Connected apps list says which.",
  },
];

export function HelpDialog({ onClose }: { onClose: () => void }) {
  useEscape(onClose);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-card bg-surface p-6" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Help">
        <div className="flex items-center">
          <h2 className="text-[20px] font-semibold">Help</h2>
          <button autoFocus onClick={onClose} className="btn-ghost ml-auto h-8 text-[13px]">
            Close
          </button>
        </div>
        <div className="mt-3 divide-y divide-rule">
          {ANSWERS.map((x) => (
            <details key={x.q} className="group py-3">
              <summary className="cursor-pointer text-[14px] font-medium marker:text-faint">{x.q}</summary>
              <p className="mt-2 text-[13px] leading-relaxed text-muted">{x.a}</p>
            </details>
          ))}
        </div>
        <p className="mt-3 text-[12px] text-faint">The Getting started card on a new bot walks through the first steps.</p>
      </div>
    </div>
  );
}

/** A small "?" that opens one plain sentence beside a heading. Uses the native <details> so it works with the keyboard and screen readers. */
export function Hint({ text, about }: { text: string; about: string }) {
  return (
    <details className="ml-1 inline align-baseline">
      <summary className="inline cursor-pointer list-none px-1 text-[13px] text-faint hover:text-muted [&::-webkit-details-marker]:hidden" aria-label={`About ${about}`}>
        ?
      </summary>
      <span className="mt-1 block text-[12px] font-normal normal-case text-muted">{text}</span>
    </details>
  );
}
