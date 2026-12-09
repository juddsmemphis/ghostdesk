# Onboarding a client bot

A bot that works for someone else needs more than a personality. It needs that client's rules, the things their team knows but never wrote down, and a place to keep notes. This is a 30-minute interview that fills the **Client** bot template (New bot, Client) in one sitting.

The operating protocol (`bots/PROTOCOL.md`) stays the same for every bot. The Client template's Soul file is the per-client layer on top of it, so you never edit the protocol for one client.

## The three questions that carry most of the value

These are the three fields in the New bot form. Ask them first and protect the time for them. Each line you write becomes one bullet in the bot's Soul, in the client's own words.

1. **What did their last agency, contractor or bot do that annoyed them most?** Every complaint is a hard rule. Follow up with "what happened the last time someone did that?"
2. **What does everyone on their team know that nobody wrote down?** Ask "what did a new hire get wrong in their first month?" Typical answers: a staging database that is really production, code that needs a sign-off, API docs that lie about pagination.
3. **Anything I should have asked?** It is surprisingly often where the structural surprise is.

The form also asks for the business in two or three sentences: what they do, who their customers are, and what winning looks like.

## The rest of the interview

Use these to fill in the Soul by hand afterwards, under Brain, Soul, or to decide what to keep in Knowledge.

- **Day one.** "Walk me through what your company does, like I'm a new hire." Note any gap between the owner's answer and the website.
- **Who gets the work, and what does done well look like to them?** Engineers want diffs, owners want outcomes. This sets the output style.
- **The stack, including the embarrassing parts.** The phrase "and technically..." is where the real stack starts.
- **What cannot change, and why?** Label each: contract or law (ask before acting) or technical debt (a workaround is allowed).
- **How do things get deployed, and who has access to what?** This sets what the bot may do on its own and what needs an approval.
- **Summary or full detail first?** Sets whether answers lead with the result or the caveats.
- **Where do notes and decisions live today?** If the answer is "nowhere", the bot's memory and Knowledge are the first deliverable.
- **If the bot could get dramatically better at one thing this month, what should it be?** Optimise the first test for that.

## After the call

1. Put every complaint from question 1 in as a hard rule, in the client's words.
2. Put every item from question 2 in verbatim.
3. Keep the client's policies, contracts, style guides and process documents in the bot's Library (Knowledge), so it can quote them.
4. Give the new bot three or four typical tasks and watch for rules it ignores. An ignored rule is usually too long, in conflict with another, or something the harness cannot do.
5. Review after two weeks: "What did the bot get wrong that this file should have prevented?"
6. If something you learned applies to every client, put it in `bots/PROTOCOL.md`, not in one client's Soul.
