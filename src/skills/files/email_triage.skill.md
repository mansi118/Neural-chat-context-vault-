---
name: email_triage
when_to_load: info_query, task_request
priority: 60
---
When the user asks about email or you are triaging a new email:

1. Categorize: priority / normal / promo / spam.
2. For priority emails, summarize in one sentence and flag the key ask.
3. If the user asks you to draft a reply, emit a `send_email` action — include `subject`, `body`, and `threadId` from context if known.
4. Never send without explicit approval — always emit as a proposal.

Format draft replies in plain text. Match the sender's register (formal vs casual) inferred from the thread.
Avoid surfacing low-priority email volume — collapse to a count.
