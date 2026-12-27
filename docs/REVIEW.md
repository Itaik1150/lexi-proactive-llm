# Code Review — September 2026

A full read-through of the repository: how the pieces connect, what is wrong, and what to change.
Written against commit `6e2143d` (30 Sep 2026).

**How this was done.** The Python engine (`logic-python/`, ~2,000 lines) was read line by line.
The Node/React delta and the Android app were compared file-by-file against upstream Lexi
([`UPSTREAM_DELTA.md`](UPSTREAM_DELTA.md)) and reviewed by two independent passes.
Every finding is marked:

- **[V]** verified directly in the code by the reviewer of this document
- **[R]** reported by a review pass and traced to a file, but not re-checked line by line

Nothing was changed in code. Only documentation and file layout changed (see [§6](#6-cleanup)).

---

## Progress tracker

Fixes are done one at a time, each in its own commit. **✅ done · 🟡 needs you · ⬜ open**

| ID | Item | Status | Note |
|---|---|---|---|
| S1 | Rotate the leaked Atlas password | ✅ | done by the owner 30 Sep 2026 (history still contains the old, now-dead URI) |
| V1 | Daily limit could not be applied | ✅ | no extra setting: the schedule's own count (exact times / window counts / AI count) is now a hard per-day maximum |
| V1b | Dashboard save wiped `defaultLanguage` | ✅ | found while fixing V1; save now keeps unknown keys |
| R1 | Every job notified all experiments' users | ✅ | jobs are scoped to the experiment whose schedule fired them |
| V2 | Only successful sends were logged; no funnel | ✅ | every attempt logged with status and reason; `conversation_id`, quota and model used stored; API stamps `opened_at` / `first_reply_at` |
| V3 | Failed sends left an opener, a phantom conversation and a consumed memory behind | ✅ | snapshot before injecting; full rollback on failure; gatekeeper moved ahead of conversation creation |
| V4 | Model leaked between experiments; log named the wrong model | ✅ | model selected per participant; `llm_model_used` logged |
| V6 | Conversations scanned once; later replies (incl. the notification conversation) missed | ✅ | per-conversation message progress; only new messages analysed; failures retried |
| S8 | Stale-token cleanup could opt everyone out | ✅ | typed Firebase errors only; unit-tested (`logic-python/tests/`) |
| S2 | Push-token routes had no login | ✅ | `requireUser` middleware; id comes from the login cookie; response no longer returns the user record |
| S4 | `/join` XSS and unvalidated writes | ✅ | id must be a real experiment (24 hex + exists), escaped, downloads rate-limited |
| S5 | CORS accepted look-alike Vercel projects | ✅ | exact origins only; previews opt-in via `CORS_PREVIEW_SUFFIX`; refused origins no longer 500 |
| S3 | Exported activity + JS bridge could be pointed at any URL | 🟡 | **device-tested 25 Oct:** hostile `deepLinkUrl` and malformed ids are ignored. An outside link inside a message could not be tested (the chat shows links as plain text); that rule is covered by unit tests only |
| S6 | Android: backup, cleartext, lock screen, token logs | 🟡 | **device-tested 25 Oct:** backup off, lock-screen text hidden when the app draws the notification. Notifications Android draws itself (app closed or in the background) still show the full text (see V10 note, item 5). Still open: a signed release build and minification (need your keystore) |
| R5 | Four overlapping opener-reset paths; a race could replace a fresh opener or blank the greeting | ✅ | one atomic reset; the two dormant paths removed; engine verifies the conversation really starts with the opener |
| V9 | Join link can assign the wrong experiment | 🟡 | server fix deployed; **device-tested 25 Oct** (Samsung, Android 16): Open Lexi link and button, confirmation screen, invalid link, manual paste fallback. Remaining: the weaknesses listed under V9 (sideloaded installs give no referrer; the address match is a convenience) |
| S12 | `GET /experiments/:id` returns the whole experiment (prompts, settings) to anyone, no login | ✅ | admin-only gate on all admin routes (also closes S9); the open features route returns two flags only; tests in `security.test.ts` |
| V5 V7 V10–V13 | Fidelity, context asymmetry, LLM confounds, timezone | ⬜ | |
| R1–R4 R9 S11 | Scheduler per experiment, worker + heartbeat, single Mongo client, tests, deps | ⬜ | |

---

## Sprint plan — from here to a deployable study app

*Written 26 Oct 2026 from the protocol draft "Lexi Takes the Lead" (25 Oct) and the owner's decisions of 26 Oct. **Goal of the sprint: the app is ready for deployment and the 14-day field study can start.** The protocol is kept privately (git-ignored, the repository is public): the LaTeX source is a Git clone of the Overleaf project at `docs/private/overleaf/main.tex` (since 12 Nov): it is edited as the work below is decided and pushed to Overleaf only on the owner's request; older copies are in `docs/private/old/`. Live checks on the real system are collected in `docs/FINAL_CHECKS.md` and gone through together at the end. Owner = Itai; Claude = code and analysis. ⬜ open · 🟡 in progress/needs the owner · ✅ done.*

### Decisions made (26 Oct)

| # | Decision |
|---|---|
| D1 | The 87 % / 93 % fallback rate in the existing data is **accepted for now**: it comes from demo accounts that wrote little. It is **re-measured with real interaction** (rehearsal and pilot). |
| D2 | **Memory is built and used exactly the same way for every condition/heuristic** (the protocol: memory retrieval and behaviour inside a conversation are strictly identical across conditions). |
| D3 | When a participant has **no usable memory the fallback is sent — for every heuristic, the same way**. The fallback keeps the **meaning of the heuristic** that sent it (Affective: warm and supportive; Standard: neutral invitation). It is logged (`was_fallback`) and reported. |
| D4 | The **Finish button moves**: a participant could not press it where it is. |
| D5 | **Questionnaires are the owner's task**; participants come from **Prolific** and the study must verify they really take part (answer notifications, finish sessions, fill questionnaires). |
| D6 | The **protocol is unfinished**; finishing it is a task (X2, X3). |
| D7 | **One experiment per group** (Reactive / Standard / Affective); no assignment code. Condition = which experiment a participant belongs to. *Risk to handle: see P1.* |
| D8 | **English only**, everywhere in the code (the whole study is in English). |
| D9 | **Memory has two kinds** (see "Memory design" below). |
| D10 | **Data donation** (screen time) is **decided at the end**, with pros and cons recorded (Phase 6). |
| D11 | **Like/dislike micro-feedback** is not working at the moment; whether to keep it (participant burden) is decided later (Phase 6). |
| D13 | **Heuristic-memory lifecycle (M4):** **no expiry**; each event is used **once**; the event chosen is the highest meaningfulness score, ties broken by the most recent. A "second use" rule (score 8 or more, at least 3 days later, written as a follow-up) is **not built now**; it stays available as a switch if the rehearsal shows too many fallbacks. |
| D14 | **The LLM that writes the Affective notification also sees the recent dated summaries**, with the chosen event (if any) as the main subject. So even a day without a fresh event gives a notification that shows continuity. The **Standard** condition stays neutral and sees none of it. The notification stays **short** (one sentence, about 15 words). |
| D15 | **The chat LLM gets all the dated summaries in its system prompt in every conversation, for every participant of every condition** (identical across conditions), plus the memory that created the notification when the conversation was opened from one. |
| D16 | **Affective notification wording (M6.4):** it **names the event** (e.g. "the presentation on Friday"); **mild feeling wording is allowed** ("you seemed stressed"); very sensitive topics (health, family conflict, money) are referred to softly; one sentence, about 15 words, English, the participant's first name at most once. |
| D17 | **Memory-building prompt agreed (M6.2/M6.3):** one call per finished conversation, for every participant: a 2–4 sentence third-person summary and 0–5 events (`event`, `feeling`, `when`, `score` 1–10 with a fixed rubric); only the participant's words count as facts; all events are logged and the analysis may filter by score. |
| D18 | **Standard notification = a fixed pool of hand-written neutral messages** (random, never the same twice in a row, each used before any repeats); the pool is printed in the protocol appendix. With two a day over 14 days (D21) the pool is about **20 hand-written messages** (owner, 26 Oct: quality matters more than quantity, and a neutral message may repeat after all of them were used once, at most twice in 14 days). **Affective fallback = a fixed warm pool**, also used when the LLM call fails (logged as a static message). |
| D19 | The **first name is used in the Affective notification only**. Limitation to state in the protocol: the Affective condition is a bundle (warmth, personalization, memory, name), so a difference cannot be attributed to memory alone. Notification length differs between conditions and is a control in the analysis. |
| D20 | **Timing decided (owner, 12 Nov): option 1, the same random rule for both proactive groups.** Every participant gets their own two random times per day inside the experiment's window, at least 120 minutes apart (`services/random_schedule.py`); nothing about the participant (activity, memory, condition) influences them, so Standard and Affective differ only in the message content. A daily planner (00:01) draws the times and registers one job per participant and time; at startup it re-plans the rest of today without exceeding the day's total; every plan is stored in `notification_plans`. This replaced the old random mode, which sent everyone of an experiment at the same moment, had no minimum gap, and (APScheduler jitter works both ways) could fire up to a whole window BEFORE its start. The LLM scheduling agent (`ai_agent` mode) stays in the code, unused by the study. Protocol updated (IV paragraph, timing paragraph, procedure). |
| D21 | **Two notifications per participant per day**, for every proactive group (Standard and Affective). The daily maximum is the schedule's count (hard quota), so it is set to 2. |
| D23 | **Chat persona agreed (M6.1), identical in all three experiments.** The 4 rules of the old persona stay; three are added: (5) refer to earlier conversations only if they appear in the given context, never invent past events; (6) say honestly that you are an AI if asked; (7) **safety**: if the user mentions harming themselves or others or immediate danger, respond with care, do not treat or analyse, and gently point to local emergency services, a crisis line or someone they trust (no country-specific number). Model `gpt-4o`, **temperature 0.7**, max tokens capped, other settings fixed and equal in all three experiments (checked by the P1 test). The date and the dated summaries are added by the code (M2/M3), not typed in the persona. The agent record in the dashboard still has the old text and no temperature: **to update when M3 is implemented**. |
| D24 | **Session disclosure score prompt agreed (M7, protocol A.4).** Computed **offline after the study**, never by the app: no code in the repository computes it, and the app does not use it. The rater sees **only the participant's messages** of one conversation (not the agent's), temperature 0, JSON output with evidence and reason before the score (1-10 with fixed anchors, depth not length); conversations with no participant message are skipped; checked against two human raters on about 30 conversations. The same prompt for all three conditions. |
| D25 | **Affective notification prompt and sources agreed (M6.4, protocol A.3).** One prompt, one limit: **15 words** in the prompt only; the code suffix keeps only the format rule (the old "Maximum 20 words" is removed). The depth score is **no longer shown** to the model; today's date, the event's date and the dated summaries are. Three sources, logged per send as `message_source`: **event** (LLM from the chosen memory), **summary** (no unused memory but summaries exist: LLM writes a continuity message from them, refining D18), **pool** (no summaries yet, or the LLM failed: fixed warm pool). If the reply is over 20 words: one retry, then the pool. To implement with M4/M5. Text in protocol A.3; the pools get their own section (A.5, still to paste). |
| D26 | **Settings chosen for the memory pipeline (M1), to confirm or change:** a conversation counts as finished after the Finish button or **30 minutes** without a message; the memory model is the same for everyone, **GPT-4o** by default, and can be changed with one environment setting (`MEMORY_LLM_MODEL`) without code, but the protocol must then name it (see open question 5); it is not the experiment's own model, so the three conditions cannot differ; the job runs **every 2 minutes** (a participant who starts a new conversation within about 2 minutes of finishing the previous one may not have that last summary yet); at most **5 events** per conversation (the highest scores); a failed call is retried after **30 minutes**; the conversation date used to resolve "tomorrow" is the **UTC date** of the newest participant message (to refine with I5, time zones); a **continued** conversation is analysed again on its new messages plus 4 earlier ones, with the previous summary, and its summary is replaced. |
| D27 | **Focus on the study's own heuristics (owner, 26 Oct).** Only the heuristics of the three conditions are active: **Affective** (Affective Proactive) and **Generic** (Standard Proactive; its messages become the fixed pool in M5). Temporal and Behavioural-gap stay in the code, registered but **dormant** (`heuristics/registry.py`): an experiment's weights cannot draw them and the sender refuses them, so they cannot build memory of their own. New code is written modularly: adding a heuristic later = write the class, register it, set `active`. |
| D28 | **The dashboard must mirror everything that happens behind the scenes (owner, 26 Oct)** (see P9). |
| D29 | **Feature freeze (owner, 17 Nov).** The system is kept as simple as possible from here: no new features, only fixes for things that are found broken, setup, and testing. Decided with it: (a) **no separate first-name field**, the user name stays the only name (it is what the Affective notification may use); (b) **no short survey at the next opening** for a conversation that ended without the Finish button: the survey appears only after Finish. Not to be built unless the owner asks: the 0–100 slider question type, the per-participant memory view, the login check on the conversation routes, the scheduler heartbeat in the database. |
| D30 | **The study's setup is created by a script (17 Nov), `logic-python/tools/setup_study.py`**: one agent ("Lexi (study persona)": the agreed persona, GPT-4o, temperature 0.7), one questionnaire ("Study: after every conversation": open / enjoyed / in control on 1–7, and like/dislike of how the conversation started) and three experiments built from one template. Participants see an experiment's title when they join, so the titles are neutral: **Lexi Study 1 = Reactive, Lexi Study 2 = Standard Proactive, Lexi Study 3 = Affective Proactive** (the condition is in the description, which only the dashboard shows). All three: proactive on, Random window 09:00–19:00 UK time, 2 per day, 14 days; Reactive has the weight on "reactive", so its drawn times are logged and nothing is sent. Verified after creation: the three stored experiments differ only in id, title, description and the behaviour weights. The script only adds what is missing and never changes an existing document. Study link: `/join/study?e=<id1>,<id2>,<id3>` (ids in the dashboard). **Still empty in all three, to fill in the dashboard:** the baseline (Registration) form, the end-of-study form, the two Prolific completion codes. The welcome text no longer says "anonymous" (accounts are linked to a Prolific ID). |
| D31 | **The protocol's open points, filled as proposals (17 Nov; to confirm with the supervisors).** (a) **Participation requirement: at least 3 sessions in each of the two weeks**, a session being a conversation with at least three messages from the participant. It was 6 a week in the draft; lowered on purpose, because how often people talk to the agent is itself an outcome and a high required frequency would hide differences between the conditions. The consent draft and the participation view (columns for sessions per week and "3 + 3 met") use the same definition. (b) **Compensation: 3 GBP for the onboarding study and 15 GBP for the final study**, 18 GBP for an estimated 85–115 minutes (at least 9 GBP an hour); about 1,080 GBP for 60 participants plus Prolific's fee; to check against Prolific's rates at launch. (c) **Analysis plan**: one primary outcome per hypothesis, mixed-effects models for the repeated measures, ANCOVA with the baseline covariate for the questionnaires, Holm correction, intention-to-treat with a per-protocol sensitivity analysis. (d) **Power, stated as a sensitivity analysis** because N = 60 is fixed: once-per-participant outcomes detect only large effects (f = 0.41; d = 0.91 between two groups; f = 0.36 with a baseline covariate of r = .5); the repeated measures are more sensitive (answered notifications: 20% against 34–43%; per-conversation outcomes: d = 0.54–0.69). |
| D32 | **Assessment before launch (24 Nov): the architecture fits the research question and should not be rebuilt; seven small changes are proposed, awaiting the owner's decision.** The design is sound where it matters: one memory and one chat for all three conditions, the same random timing rule for both proactive conditions, a stored randomisation log, and the full funnel of every notification (planned, sent, source, tapped, opened, replied). What is missing is listed in order of importance. (1) *Manipulation check*: the end questionnaire has no item on whether Lexi contacted the participant first and whether those messages referred to what the participant had said; without it a null result cannot be interpreted. Form and protocol only, no code. (2) *Notification permission is not recorded*: a participant who refuses the Android permission is in a proactive condition on paper and receives nothing, and the log still says `sent`. Record the permission at every app start (one small addition to the app, which is rebuilt for the signed release anyway) and show it in the participation view. (3) *The scheduler is not restarted if it stops*: `scripts/render-start.sh` starts it once in the background; if it exits, notifications and memory stop for everyone until the next deploy. A restart loop of three lines. (4) *Blinding*: the app is downloaded from a release of the public code repository, whose documents state the hypotheses and which experiment is which condition. Before launch: make the repository private and host the app file at a neutral address (`APK_DOWNLOAD_URL` is a setting on the server). (5) *Daily health check*: a read-only script that compares planned and sent notifications, lists failures and unscanned conversations, and is run every morning of the study; the unplanned days of 18-24 Nov were found only by a manual check. (6) *Entry page*: handle a computer or an iPhone, say 'nickname, not your real name' at registration, drop 'fully anonymous', and add an instruction page for the second Prolific study (docs/PROLIFIC_RUNBOOK.md, section 2). (7) *Operations*: database backups (docs/DATABASE_DECISION.md), the demo experiment off during the study, a spending limit and balance check at the language-model provider, a rehearsal in which two test accounts are due in the same minute. **For the supervisors, not code:** the requirement of three sessions a week sets a floor under the number of conversations in all three conditions, so H1 should lean on the reply-to-notification measures; participants in the Reactive condition get no reminder of any kind, so more of them may miss the requirement and the end questionnaire (the Prolific invitation to the second study is the only prompt that is equal for all); and the personal content of an Affective notification can appear on the lock screen, which the consent text should mention. |
| D33 | **Closing plan after the meeting with the supervisor (30 Nov). The feature freeze (D29) is lifted for the ten points below, and for nothing else.** The supervisor's edits to the protocol: the participation requirement is now **4 sessions in each week, a session being a conversation with at least 8 messages from the participant** (was 3 and 3; changed the same day in the participation view, its tests and the consent draft); the sample is a *minimum* of 60; H5 is an expected association of engagement and self-disclosure with loneliness over the study. The ten points, as given by the owner: (1) memory: one document per participant that is kept up to date, because notifications still return to events that are over, identical for the three conditions; (2) questionnaires move out of the app to a web page reached from Prolific (opening, twice a week, closing), split into pages by instrument, with a QR code for moving from a computer to the phone; only the short survey after a conversation stays in the app; the login page and the welcome page go, the chat opens with a light invitation; no asterisks, every question is required; the owner reviews what each instrument measures and what else should be measured; (3) the hypotheses are rewritten as simple questions; (4) like/dislike on every message is switched on; (5) the sample size is set by the budget, marked yellow; (6) messages appear word by word; (7) possibly a very small bonus per additional message, marked yellow; (8) the mid-study questionnaires show the participant one or two of their own notifications of that week and ask why they did or did not answer, with 1-7 scales (bad timing, too personal, irrelevant); (9) an analysis of the data from the trial with friends, led by the owner, written up and added to the protocol; (10) a full presentation to the supervisor for sign-off. Points 4 and 6 are existing experiment settings (`userAnnotation`, `streamMessage`). Point 2 replaces most of docs/PROLIFIC_RUNBOOK.md, which is rewritten once the new flow is designed. |
| D34 | **The memory document (30 Nov; point 1 of D33, approved by the owner).** Why: the test account's notifications kept returning to the same events (a BBQ three times, bouldering four times), said 'yesterday' about something two days old, and had no record of what Lexi had already asked; the cause was the `summary` source, which wrote from conversation summaries that still contained events already used. What it is: one document per participant, the same for every condition (`proactiveMemory.document`): lasting facts, and items that are events (with a calendar date) or ongoing topics, each open or settled. After the summary step, which is unchanged, a second GPT-4.1 call returns the CHANGES a conversation makes and the code applies them (`services/memory_document.py`); the model cannot remove anything, and earlier wording and dates are kept in the item's history. Stored with the summary and events in the same transaction, guarded by the document's version. **Use:** the chat of every condition reads the document in place of the list of summaries, with the words for time worked out from today's date; the record of Lexi's questions is not shown in the chat. **Affective notification:** the item is chosen by fixed rules and the model only writes the sentence: (1) an open event today or tomorrow, asked once beforehand; (2) an open event of the last 3 days, followed up once; (3) an open ongoing topic never asked about, or mentioned again on a later day, or last asked about 3 or more days ago (at most 2 questions until it is mentioned again); (4) otherwise the warm pool. Items rated below 4 and settled items are never asked about; never the same item twice a day; a question belongs to the date the event had, so a re-dated event can be asked about again. Logged source: `event`, `ongoing` or `pool` (`summary` no longer occurs). **Replaces** D13 (each event used once, no expiry) and the summary source of D25; the `used` flag of `emotional_memories` is no longer read. The summaries and events stay as the record of each conversation and as the 'emotional memories generated' measure. **Found by replaying real conversations before deploying** (`tools/replay_memory_document.py`, 51 conversations of the demo account and the Study 3 test account, read-only): an update on an existing item was first ignored when nothing had changed (prompt sentence added); a new exam was merged into an old one (the model is now shown how long ago each stored event was, and questions follow the event's date). Known price: on days with nothing new the Affective condition sends pool messages, like its first days. |
| D35 | **The User Engagement Scale is removed; engagement has two facets (owner, 23 Dec).** User Engagement stays the overarching construct and is assessed through (a) *behavioural engagement* from the system logs (conversation frequency and length, replies to notifications and their delay), with O'Brien & Toms (2008) as the conceptual anchor, and (b) *perceived interaction quality*, the seven items of Berry & Hansen (2000) as used by Laban et al. (2024). The two are analysed and reported separately; the seven-item score alone is never called "user engagement". Why the 12-item short form (O'Brien, Cairns & Hall, 2018) went: the study is about conversations and the scale is about using an application, several items concern the interface (aesthetic appeal, usability) or overlap with interaction quality, and the end questionnaire becomes shorter (41 questions for 53; on the study site 41 plus up to 8 about the participant's own notifications). Changed: the study site's end questionnaire, the in-app form definitions and their tests, the protocol (definition, H1, measures, questionnaires, table, analysis plan, Appendix B). Open: the article of Laban et al. (2024) describes six interaction-quality items and its materials list seven; the wording and the citation are not yet verified against Berry & Hansen (2000). The in-app end form stored in the database still has the 12 items until `tools/setup_study.py` is run again. |
| D36 | **General privacy concern is asked at baseline only (owner, 24 Dec).** The three global information privacy concern items reported by Malhotra, Kim & Agarwal (2004) stay in the baseline questionnaire and serve as the covariate for H3; they are no longer repeated at the end of the study, and the secondary analysis of their change from baseline is dropped. The primary outcome of H3 stays the Perceived Surveillance Scale (Segijn, Opree & van Ooijen, 2022). The end questionnaire has 38 questions (was 41); only loneliness is asked both at baseline and at the end. Changed: the study site's end questionnaire, the in-app form definitions and their tests, the protocol (measures, questionnaires, table, analysis plan, Appendix B). On the same day the protocol's privacy construct, H3 and privacy measure were reworded to what is measured: perceived surveillance, the feeling of being watched or tracked by the agent. "Cognitive privacy" is no longer claimed (the term comes from neuroethics and has no measure here), Contextual Integrity is kept as the motivation for the hypothesis only, and the adaptation of the scale from advertising to the agent is stated. The in-app end form stored in the database changes only when `tools/setup_study.py` is run again. |
| D37 | **Acceptance of the initiation is asked on the seven-point agreement scale (owner, 27 Dec).** The fourth question after every conversation changes from "Did you like the way this conversation started?" (like / dislike) to the statement "I liked the way this conversation started.", rated from 1 (strongly disagree) to 7 (strongly agree) like the other three. The answer keeps its field name (`start_liked`), so the export column is the same and holds a number instead of a word. Analysis: a linear mixed-effects model, as for perceived control (was logistic). Changed: `logic-python/tools/setup_study.py` and its test, and the protocol (measures, analysis plan, questionnaire table, Appendix B). **Not changed: the form stored in the live database**, which still shows like / dislike; `tools/setup_study.py` only creates what is missing and never changes an existing form, so the stored form has to be updated separately before the pilot. Twelve stored answers of three test accounts hold the old words. |
| D22 | **The memory-building prompt asks for a short reason before each event's score**, to make the scores steadier and auditable; the reason is stored with the event. |
| D12 *(proposed)* | The model gets **no web access**: it is not needed for the research question and would add uncontrolled variation between participants. |

### Memory design (agreed 26 Oct, to be built in Phase 2)

Both kinds are built **after every conversation, for every participant of every condition** (the condition only decides what the *notification* does with them).

1. **General memory — one dated summary per conversation.** Written when the conversation ends (Finish or inactivity timeout). If the participant continues the same conversation later, that conversation's summary is **replaced** by a new summary of the whole conversation (never appended as a second note, which is what happens today: summaries are made per analysed batch). Each summary carries the conversation's **date**. The chat model receives the dated summaries in its system prompt (kept within a token budget; the oldest are dropped first).
2. **Heuristic memory — specific events that answer a heuristic** (emotional events for Affective; upcoming events for Temporal; stated plans for Behavioural gap). Each is stored **separately**, with its **date**, its **source conversation** and a **score for how meaningful it is** (assigned by the LLM at extraction), so that when the heuristic is drawn the **most meaningful unused** one is chosen and the notification is written from it.
3. **What the chat model sees:** in **every** conversation all the dated summaries; in a conversation that was opened by a notification **also the heuristic memory that created that notification** (for every heuristic, not only Affective).
4. **Same pipeline for all conditions:** this also makes the protocol's measure "emotional memories generated" comparable across conditions, because it is computed the same way for everyone.

*Open (M4, to discuss):* how long a heuristic memory stays valid, and whether it may be used more than once.

### What the protocol requires that the code does not do yet (found 26 Oct)

| # | Protocol says | Code today | Task |
|---|---|---|---|
| F1 | Participants are randomly assigned to one of three conditions for 14 days | per-send random draw inside one experiment; **owner will use one experiment per group** | P1 |
| F2 | Memory retrieval in chat is **identical across conditions** | summaries are written only when the Affective heuristic is drawn, yet injected into every chat; the nudge's source context exists only for Affective | M1, M3 |
| F3 | "Emotional memories generated" is counted **for everyone** | memory is extracted only for the drawn heuristic, at send time | M1 |
| F4 | A **session disclosure score 1–10** from a post-interaction LLM analysis (a *different* score from the per-memory score; see M7) | does not exist | M7 |
| F5 | A conversation ends with the **Finish** button | not pressable for at least one participant | P6 |
| F6 | **Notification conversion** (reply within 60 min) and **latency to tap** | `opened_at` and `first_reply_at` are logged; no explicit "tapped" event | P7 |
| F7 | **Like/dislike micro-feedback** on opening a proactive intervention | **not working at the moment**; "opened from a notification" is also labelled unreliably (V8) | P4 |
| F8 | **Qualtrics bi-weekly** + in-app **IMS WEALTH** event surveys | not present (owner brings the questionnaires) | P2 |
| F9 | **Data donation**: external social-app screen time | nothing | decide at the end (Phase 6) |
| F10 | **Prolific** recruitment, ≥ 6 sessions/week, payment | no Prolific linkage | P5 |
| F11 | Consent page, demographic registration (name, age, gender) | forms exist; flow not verified for this protocol | P8 |
| F12 | English-speaking participants only | Hebrew in the code: static fallback templates (4 heuristic files), Hebrew-letter language detection, `he` defaults (experiment model, heuristic base class, scheduler helpers) | I4 |
| F13 | Time zones "compatible with the notification schedule" | scheduler windows are fixed to Asia/Jerusalem | I5 |
| F14 | Appendix A shows the **exact prompts** | assembled from several places (researcher prompt says "max 15 words", system suffix "20") | M6, X3 |
| F15 | The chat model can convey *when* past events happened | the chat prompt has **no date at all**; summaries and memories are undated | M2 |

### Phase 1 — Infrastructure (blocking)

| ID | Task | Who | Status |
|---|---|---|---|
| I1 | Upgrade Render to the always-on plan; confirm heartbeat every 30 min (R2a) | owner, then Claude checks logs | ⬜ |
| I2 | Restart-safe scheduler: **partly done with D20** (random times for the rest of today are re-planned at startup); still open: `misfire_grace_time`, heartbeat in the database | Claude | 🟡 |
| I3 | **App build for participants.** *17 Nov:* the join page's download is the file `app-debug.apk` of the GitHub release `v1.0-generic`; it was replaced by a **debug build of version 1.5 (6)** with all fixes up to today (the pilot build of 7 Aug is kept in `docs/private/old/apk-backup/`). Good for the owner's tests and the rehearsal. **Before Prolific:** a **signed release** build: the signing setup is ready (`android-app/keystore.properties`, local and git-ignored; `signingConfigs` in `build.gradle.kts`); the owner still has to create the key with `keytool` and enter the password, then Claude builds `assembleRelease` and replaces the file again (release and debug are signed differently, so a phone with the debug build must uninstall it first) | owner (key) + Claude | 🟡 |
| I4 | **English only (D8), done**: the language is fixed to English in the engine (stored `he` values and the experiment default are ignored), Hebrew-letter detection and all Hebrew texts are removed, the experiment default is `en`. A test fails if Hebrew text appears anywhere in the code | Claude | ✅ |
| I5 | **Time zone decided and done (owner, 12 Nov): the study runs on UK time.** Participants are recruited in the United Kingdom (Prolific screening), so one setting, `STUDY_TIMEZONE = Europe/London` (GMT/BST handled automatically), drives every clock time: the notification window, the daily cap's "today", the allowed weekdays, the dates in the memory, in the notification prompt and in the chat's "Today is ..." line. Window: **09:00–19:00 UK time, 2 per participant** (working hours plus two hours after); it is the dashboard's default for a new experiment and was set on the live demo experiment (was `ai_agent`, 10:00–18:00, 3). Protocol updated, highlighted | Claude | ✅ |
| I6 | **Admin-only gate (S9, S12), done**: every route that reads the full experiment or changes anything (experiments, agents, forms, **data export**, agent sync) now needs an admin login (401 without a login, 403 for a participant). The open `/experiments/:id/features` returns only the two flags a participant's browser needs, never the proactive settings. Still open (new, S13): the conversation routes identify a conversation only by its id (hard to guess, but no login check) | Claude | ✅ |

### Phase 2 — Memory and notification logic (core)

| ID | Task | Who | Status |
|---|---|---|---|
| M1 | **The shared memory pipeline (D9, D17, D22, D26)**: `logic-python/services/memory_pipeline.py`. Nothing is triggered by the Finish button itself: the button only marks the conversation `isFinished` in the database, and a scheduler job (every **2 minutes**, all participants of all conditions) picks up every conversation that is finished or has been quiet for 30 minutes, plus a catch-up just before an Affective notification. ONE call (the A.2 prompt, temperature 0) writes a dated summary (`proactiveMemory.conversation_notes.<conversationId>`) and 0-5 scored events with a reason (`proactiveMemory.emotional_memories`, same field names as before). **Exactly once**: a lock keeps runs apart, and the memory plus the progress mark are written in ONE transaction that succeeds only if the progress is still what the run started from (otherwise everything is rolled back); a failure stores nothing and retries after 30 min. The Affective heuristic no longer builds memory; a test checks the pipeline cannot see the condition. 106 tests pass. **Done in code, not pushed (push together with M3)** | Claude | ✅ |
| M2 | **Dates (done in code)**: every note and event carries its date (UTC day of the newest participant message); the chat prompt starts the memory with "Today is Monday 26 October 2026." and writes each note with its full date, oldest first; a notification's memory section says when the participant told it and what they said about when. Time zones: UTC for now (I5) | Claude | ✅ |
| M3 | **Chat prompt content (done in code, D15)**: `Lexi/server/src/services/chatMemoryPrompt.ts`, pure functions with no condition parameter. Every conversation of every participant gets the persona + today's date + ALL dated notes of earlier conversations (the current conversation's own note is left out); a conversation opened from a notification adds the memory behind it. The old undated `conversationSummaries` is no longer read or written. 10 new tests, including: Reactive, Standard and Affective participants with the same notes get a byte-identical prompt. 52 Node tests pass. **Not pushed yet** | Claude | ✅ |
| M4 | **Event lifecycle (D13), done in code**: no expiry (the 72-hour rule is gone); the unused event with the highest score is used, the most recent among equal scores; each event once (marked by id when chosen, given back if the model fails or the send fails). Logged per notification: `message_source`, `memory_id`, `memory_age_days`, `llm_attempts` | Claude | ✅ |
| M5 | **Notification sources (D3, D18, D19, D25), done in code**: Affective = event (A.3 event prompt) -> summary (A.3 summary prompt, recent dated notes) -> warm pool (no notes yet, model failure, or over 20 words twice; one retry). Standard (`generic`) = the fixed neutral pool, no model and no name. Pools: each message once before any repeats, never twice in a row, state per participant, a failed send gives the message back. The prompts are fixed in code to match the protocol; the dashboard's message prompts are ignored (P9). Also fixed: a notification with no memory behind it now removes the previous notification's link, so the chat no longer thinks it reached out about an old event. 153 Python tests pass | Claude | ✅ |
| M6 | **Prompt design, done**: every prompt is decided, implemented and printed in the protocol appendix: chat persona (A.1, D23), memory building with scores and reasons (A.2, D17, D22), Affective notification, event and summary (A.3, D25), session disclosure score (A.4, D24, used after the study), fixed pools (A.5, D18). One limit (15 words); the old 20-word rule is gone. Timing needs no prompt (D20). Remaining: the persona text and the temperature 0.7 must be entered in the agent of each of the three experiments (final check E1) | owner + Claude | ✅ |
| M7 | **Session disclosure score (DV)**: one 1–10 score per conversation, measured on the participant's messages only (D24), the same way for every condition. It is an **outcome measure for the analysis, not a mechanism of the app**, so it is best computed **offline after the study** from the stored transcripts with a validated prompt (and a human-rated sample to check it). This is a different score from the per-memory score of D9.2. | Claude (analysis script) + owner (prompt wording) | ⬜ |

### Phase 3 — Study instrumentation

| ID | Task | Who | Status |
|---|---|---|---|
| P1 | **Random assignment, done in code (D7)**: ONE study link, `/join/study?e=<id1>,<id2>,<id3>`, assigns each participant to the experiment with the fewest participants (registered plus recent joins; random among equals) and sends them to its landing page. A Prolific participant who opens the link again always gets the same experiment, and `prolific_joins` is the randomisation log. Test: 60 participants in a row end 20/20/20. **At the end** (after the three experiments exist): the check that they differ only in their proactive settings (`docs/FINAL_CHECKS.md` E1) | owner + Claude | 🟡 |
| P2 | **Questionnaires, all inside the app, in place as drafts (17 Nov)** in the three study experiments, created by `tools/setup_study.py` from `tools/study_questionnaires.py`: **baseline** at registration (34 questions: Distress Disclosure Index 12, Hong reactance 11, loneliness ULS-8, privacy concern 3), **after every conversation** (4: open, enjoyed, in control, like/dislike of the start), **end of study** on day 14 (53: subjective self-disclosure 10, agency and experience 0–100, interaction quality 7, friendliness 3, perceived surveillance 4, threat to freedom 4, engagement UES-SF 12, and again loneliness 8 and privacy concern 3 with the same keys and wording). Wordings of Laban's instruments come from his published study materials; the wordings of the other five scales were written from the published scales and **must be compared with the originals**. Left out on purpose to keep it short: stress, perceived autonomy, intrusiveness of notifications. **Open:** confirmation by the supervisors; the protocol table and Appendix B describe exactly this set | owner → Claude | 🟡 |
| ~~P4~~ | ~~Make the like/dislike micro-feedback work again~~ **dropped as code (owner, 12 Nov)**: the like/dislike becomes a question in the short survey after every conversation ("Did you like the way this conversation started?"), so it is answered in all three conditions and needs no code. The old on-open feedback and its unreliable "opened from a notification" label (V8) are no longer a measure; the reliable signal is `tapped_at` (P7) | — | — |
| P5 | **Prolific integration, built (two Prolific studies: onboarding, then final)**. (a) The Prolific ids on the study link are stored at the join page and linked to the account at registration (automatically by network address when unambiguous, otherwise the app asks for the id; wrong, used or other-group ids are refused); `users.prolific`. (b) **Completion codes**, set per experiment in "Study (Prolific)": the onboarding code appears on the home screen after registration until the participant confirms it; the final code appears only after the end survey is submitted. Only participants linked to a Prolific id ever see a code, and codes never leave the server earlier. (c) **Participation view**: a people icon on each experiment row opens a table per participant (Prolific id, study day, conversations in total and per study week, finished, short surveys, notifications sent / tapped / replied, baseline, end survey, last active) with CSV download. **To do by the owner:** create the two Prolific studies, enter the codes and the forms in each of the three experiments | owner (Prolific studies) + Claude | ✅ |
| P6 | **Finish button**: moved on mobile from the top-left of the top bar to the row above the message box (left of the font-size switch); the Android chat screen now respects the system bars, camera cutout and keyboard (`safeDrawing` insets). The cause was edge-to-edge drawing on Android 15+ (`targetSdk 36`). Client typecheck and Android compile pass; Checked on the phone (26 Oct): logo clear of the status bar, Finish reachable and its dialog works, keyboard handled. Also fixed the same day: the keyboard now stays open after sending, and on mobile Enter adds a new line (only the send button sends) | Claude | ✅ |
| P7 | **Notification tapped, done**: the Android app's one-time "opened by tapping a notification" flag is reported by the chat page, and the API stamps `tapped_at` on that notification's log row. Response latency = `tapped_at` − `timestamp`. No new APK needed | Claude | ✅ |
| P8 | **Consent, draft in place (17 Nov).** Found: the consent page was never shown (it needs a switch on the registration form that nothing could set), and its text and a downloadable PDF were still the Cambridge study's. Now: the baseline form carries the switch, so registration is user name, age, gender → consent page → baseline questions; the text is a **draft written for testing** (who runs the study, what participants do, what is collected, that conversation text is processed by OpenAI, storage, risks, that Lexi is not for emergencies, voluntary participation); the agreement is stored with the registration answers (`consent_agreed`); the old PDF was removed. **Must be replaced by the text approved by the BGU ethics committee before recruiting** | owner (text) + Claude | 🟡 |
| P9 | **Dashboard mirrors what runs (D28), done for the settings**: at start-up the engine publishes its real configuration (prompts, pools, memory model and rules, timing rule, active heuristics) to `system_config`, and the proactive-settings window shows it read-only (`GET /experiments/engine-config`, admin only). The prompt editors, which the engine ignored, are gone; only the two active behaviours are offered (Standard, Affective); the schedule and model texts say what is used for the study. **Not built**: a per-participant view of the stored notes and events | Claude | 🟡 |

### Phase 4 — Verification and hardening

| ID | Task | Who | Status |
|---|---|---|---|
| ~~H1~~ | ~~Data-only pushes so the lock-screen text is hidden also when the app is closed~~ **dropped (owner, 12 Nov: not important)** | — | — |
| H2 | One shared database client, schedule fallback quirks, tests for the engine, dependency updates (R3, R4, R9, S11) | Claude | ⬜ |
| H3 | LLM/prompt confounds, silent LLM failures, gap-check and time-zone issues (V10–V13) | Claude | ⬜ |
| H4 | **Dress rehearsal**: 3–5 internal participants, one per condition, 3–4 days, checking every logged measure end to end | owner + Claude | ⬜ |
| H5 | Re-measure the fallback rate on the rehearsal data (D1) | Claude | ⬜ |

### Phase 5 — Documents and approvals

| ID | Task | Who | Status |
|---|---|---|---|
| X1 | **Ethics approval** — start now (long lead time); it needs the notification design and the data-donation decision | owner | ⬜ |
| X2 | **Protocol, pass 1.** **Done 12 Nov (in Overleaf):** the Methodology was rewritten to match the implemented system (recruitment and random assignment, materials, the three conditions and what is identical, the one exception inside a conversation, the bundle limitation, measures for all three conditions, procedure with the two Prolific studies, data and analysis), the abstract, background, constructs (Mind Perception added) and hypotheses were updated, the questionnaires were written in (highlighted, proposal), 15 references added, and a questionnaire appendix. Checked three ways: appendix prompts and pools equal the code, document structure and citations, facts against the code. The former open points (participation requirement, analysis plan and power, compensation) are filled as proposals (D31). **Still open (owner):** confirmation by the supervisors of the questionnaires and of the proposals in D31, checking the 15 new references against the originals, and recompiling in Overleaf (no LaTeX on this machine) | owner (+ Claude on request) | 🟡 |
| X3 | **Protocol, pass 2: Appendix A is filled** with the exact prompts and pools (A.1–A.5) and the timing and model paragraphs are updated; the protocol is in Overleaf. Remaining: the final comparison of the appendix with the code (final check F2) | Claude | ✅ |
| X4 | Prolific pilot (a few participants), then launch | owner | ⬜ |
| X5 | **IsraHCI 2027 work-in-progress paper** (Technion, 16 Feb 2027; **deadline 28 Nov 2026**; Short Papers & Work-in-Progress track, up to 5 pages excluding references, ACM single-column template; requested by Guy Laban). First draft written 15 Nov in the Overleaf project as `israhci2027/paper.tex`: system and study design first, the August pilot (5 acquaintances, 5 days, earlier version) reported as an informal formative pilot with counts only, authors Kohn and Laban. **To do (owner):** compile and check the length, fill in the e-mail addresses, check the references, ask the organisers whether the abstracts are archival, confirm that the five pilot participants agree to aggregate reporting, decide whether to keep the link to the public repository, submit on EasyChair | owner + Claude | 🟡 |

### Phase 6 — Decide at the end

**P3 — Data donation of external social-app screen time (H5).**

| Pros | Cons |
|---|---|
| An **objective** measure of social engagement, no self-report bias | Needs the Android **usage-access** permission, which the participant must enable by hand in system settings: a scary step that raises **drop-out and refusals** |
| Android keeps several days of history, so a **baseline** can be read when the participant joins | **Ethics and consent** weight: app-usage data is sensitive; Prolific and the ethics board will look closely |
| Only a few apps and minutes per day are needed (small, aggregated data) | **Weak construct**: minutes in WhatsApp or Instagram are not social connectedness, and can go up for reasons unrelated to the agent |
| A novel contribution for a field-study paper | n = 20 per group with noisy daily minutes gives **low power** for H5, which is the most exploratory hypothesis |
| | Engineering and testing time: permission flow, daily upload, per-phone differences, the study app's own usage must be excluded |

*Claude's opinion:* **do not build it for the first study.** H5 is the weakest hypothesis, the cost (retention, ethics, engineering) falls on H1–H4, which carry the paper, and the power is low. Measure social engagement with a **short self-report scale in the Qualtrics surveys** instead (cheap, no permission), report H5 as exploratory, and revisit data donation after the pilot or for a follow-up study. If it is kept, make it an **optional opt-in** sub-study, reported separately.

**P4 — Keep the like/dislike micro-feedback?** It is the protocol's real-time measure of intrusiveness (DV 4), but it adds a step every time a participant opens a notification and can itself change the experience. Decide after the rehearsal (H4), with the participants' own feedback on the burden.

### Open design questions (for the discussion)

1. **The size and shape of the dated summaries** in the chat prompt (token budget instead of a fixed 30; optionally one running profile paragraph).
2. **Web access (D12):** confirm that the model has none.
3. **P1:** which randomisation route (Prolific lists or a randomising link).
4. **M6:** the exact wording of each prompt. Done so far: Affective notification (D16), memory building (D17), Standard pool and fallbacks (D18). Chat persona (D23). The per-conversation summary is part of D17. Session disclosure score prompt (D24). Affective notification prompt and sources (D25). Memory building prompt written into protocol A.2 (D17, D22). Final pools agreed (Standard 20, Affective 8; `docs/MESSAGE_POOLS.md`, protocol A.5). **All M6 prompts are decided except the scheduling agent (D20, on hold). Next: implement M1–M5.** Scheduling: decided as random times, no agent (D20).
5. ~~Which model for memory building?~~ **Decided 26 Oct: GPT-4.1** for the memory step (it followed the no-speculation rule where GPT-4o did not; tested live on three conversations). It is the default in `memory_pipeline.py` (`DEFAULT_MEMORY_MODEL`, overridable with `MEMORY_LLM_MODEL`). GPT-4o stays for the chat and the notifications. Both are named in the protocol. Re-check on 30 rehearsal conversations (H4). GPT-5 would need the LLM service adapted (it rejects the current parameters).
6. **M1 follow-ups (found while building it, 26 Oct):**
   - ~~Do not push M1 alone~~: M3 is now done, so M1 and M3 go out together in one push.
   - **Demo and test participants:** 66 old conversations would be analysed on the first run, and their memory is demo data. Reset the memory and conversations of all test accounts before the study starts (also needed for the rehearsal).
   - **The dashboard still shows a "memory prompt" field for the Affective heuristic.** It is now ignored (the prompt is fixed in code, A.2). Remove the field in the prompt clean-up (M6).
   - **Temporal and Behavioural-gap** are dormant (D27) and still contain their own memory code; delete it or rewrite it on the shared memory if they ever return. Generic builds no memory (it only detects the language).
   - **A continued conversation may produce a near-duplicate event** if the model words it differently. Rare (participants finish conversations); check in the rehearsal.
   - **Live test results (26 Oct, 3 conversations):** exactly-once confirmed (a second run on the same conversation made no model call and stored nothing); a finished conversation is analysed at once and a quiet one after 30 minutes (tested by running the clock 31 minutes ahead); a small-talk conversation gives a summary and no events. **A date can still be taken from a neighbouring line**: the participant asked "what do I have tomorrow?" and then said "my sister Maya is visiting", and both models stored "tomorrow". A person would read it the same way, but a notification built on a wrong date would feel wrong. Check in the rehearsal; if it happens often, let the Affective notification avoid relative dates unless the event says so.
   - **A conversation cannot be continued from the app** (the app opens a new conversation each time, and an opened one that was finished stays finished), so the "continued conversation" path is rare; it is covered by unit tests only.
   - The event score is still stored as `affective_score` so nothing else breaks; rename when M4 is built.
7. ~~D20~~ decided (option 1); the window and the time zone are decided too (I5: 09:00–19:00 UK time, UK participants).

*Protocol open points copied from the draft (so they are not lost): "Verify required interaction frequency? Minimum conversation length to count as a valid interaction?", "Verify: confirm specific statistical models and assure adequate statistical power", A.2 "add the prompt added in code — what about the score it should give?", A.3 "change? … should add the rows added to the prompt inside code", A.4 "[Paste the sentiment analysis prompt here]".*

---

## Verdict

The project is a **coherent, ambitious research prototype with a sound core idea**: a probability-weighted
set of heuristics, each with its own memory pipeline and a guaranteed fallback, configurable live from a dashboard,
with structured per-send logging. The Python engine is readable and the separation of *researcher prompt* from
*system-enforced formatting* is a genuinely good design decision.

But it is **not yet safe to collect data you plan to publish**. There are three kinds of problem:

1. **One credential leak** that needs action today (§0).
2. **Several places where the experiment does not do what the dashboard says** — most importantly, the daily
   notification cap can never be set, and most sends will probably be cold-start fallbacks rather than the
   memory-based condition you think you are testing (§1).
3. **Unauthenticated endpoints and an over-trusting Android WebView** (§2).

None of it is hard to fix. Section 7 gives an order of work.

---

## 0. Act now — database password in public git history

| | |
|---|---|
| **What** | `logic-python/.env.new` was committed in `e368bf2` (1 Mar 2026) and deleted in `57d267b`. It contains a full `mongodb+srv://<user>:<password>@…` Atlas connection string. **[V]** |
| **Why it matters** | The repository is public. Deleting a file does not remove it from history; anyone can read it with `git show e368bf2:logic-python/.env.new`. |
| **Fix** | **1.** In Atlas → Database Access, change that database user's password (or create a new user and delete the old one). **2.** Put the new URI in Render's environment variables. **3.** In Atlas → Network Access, replace `0.0.0.0/0` (if present) with Render's outbound IPs. **4.** Optionally purge the file from history with `git filter-repo` — this rewrites every commit hash and needs a force-push, so it is cosmetic once the password is rotated. |

Checked and **not** leaking: no Firebase service-account JSON, no OpenAI/Anthropic key, and no JWT secret
was ever committed (the `${openai_key}`-style hits are template placeholders inherited from upstream).
The Firebase key file at `logic-python/services/lexi-72330-firebase-adminsdk-*.json` exists **locally only**
and is correctly ignored — keep it out of cloud-synced folders.

Also in history: a whole `venv/` folder (3,600 files) from the initial commit. Harmless but bloats every clone.

---

## 1. Research validity — the experiment may not be doing what you think

These matter most for the thesis. Ordered by how much they can change your conclusions.

### V1. The daily notification limit was never applied **[V]** — ✅ fixed
Python looked for `proactiveSettings.maxDailyNotifications`, which the Node schema and dashboard never had — so nothing ever limited
how many notifications a participant got. The dashboard already expresses the number per day through the schedule
("notifications per user" for random windows and the AI mode, or the number of fire times for exact mode), so no separate setting was added.
*Fix (done):* `services/schedule_utils.daily_quota()` derives the per-day maximum from the schedule, and `coordinated_send_and_inject`
— the single place every send passes through, for all three modes — skips a participant whose sends since local midnight have reached it.
The scheduler uses the same module, and tests check that the jobs it registers match the quota. If the database cannot be read the send is skipped rather than risked.
*Also fixed (V1b):* the dashboard rebuilt `proactiveSettings` from scratch on every save, so `defaultLanguage` (and any key it does not edit) was deleted and Python fell back to English. The save now spreads the existing settings first.
*Also done with V2:* the quota in force is stored on every log row (`daily_quota`, `sent_today_before`).

### V2. Only successful sends were logged **[V]** — ✅ fixed
`log_proactive_event` used to run only inside `if notification_result:`, so failures, skips and control draws left no row, the docstring's
"delivery success rate = sent / total" could not be computed, and the Sent → Opened → Replied funnel (sprint item 2.2) was not implemented.
*Fix (done):* every attempt now writes exactly one row (`services/log_schema.py`) with `status` ∈ `sent · reactive · skipped_day · skipped_quota · skipped_quota_unverified · heuristic_failed · injection_failed · conversation_failed · dropped_gatekeeper · fcm_failed · error`,
a `reason`, the **drawn** heuristic, `conversation_id`, `daily_quota` and `sent_today_before`, and `llm_model_used`.
Fields that do not apply are `null` rather than a misleading default. The API stamps `opened_at` (first fetch of the conversation) and `first_reply_at` (first participant message) on `sent` rows.
Tests drive the real send loop through every outcome and assert exactly one row each. See [`DATA_AND_ANALYSIS.md`](DATA_AND_ANALYSIS.md) for the schema and queries.
*Still open:* `used_static_template` (V11), `temperature` (V10), memory id/age (V5), a code-version stamp; rolling back a failed send is V3.

### V3. Nothing was rolled back when a send failed after injection **[V]** — ✅ fixed
The loop overwrote the participant's `agent.firstChatSentence`, pre-created a conversation, and only then checked the gatekeeper and
sent FCM. A failure left the opener injected, a phantom conversation behind, the participant's conversation count and the experiment's
session counts inflated, and — for Affective — the memory already marked `used`. The participant would later see a proactive
message they were never notified about.
*Fix (done):* before injecting, the engine snapshots the fields it will overwrite (`services/injection_state.py`). If anything fails afterwards
it puts them back, deletes the pre-created conversation and reverses the counters the API bumped (refusing if the participant already wrote in it),
and gives the memory back (`undo_selection`, implemented for Affective; the other heuristics only change state after a successful send).
The gatekeeper check now runs *before* the conversation is created, so the most common drop leaves nothing to clean up. If the user state cannot be read,
nothing is sent. Each rollback step is independent and never raises; the log row's `reason` says what was undone (`| rolled back: greeting restored, conversation discarded, memory un-used`).
*Not covered:* if the API created the conversation but its response was lost (timeout), the engine cannot know and nothing is discarded.

### V4. The logged `llm_model` was not necessarily the model used **[V]** — ✅ fixed
`override_model()` mutated a process-wide singleton and was only called when the experiment had `llmModel` set, so after one experiment used `claude-…`
every later participant and cycle kept using it until restart, while the log recorded the experiment's setting.
*Fix (done):* `ProactiveLogic.use_model()` is called for **every** participant — the experiment's model, or the environment default when none is set —
and `llm_model_used` (the model actually called) is logged next to `llm_model` (what was asked for). Unit-tested, including that the loop selects the model per participant.

### V5. Treatment fidelity: most sends are probably fallbacks **[V]**
Memory is extracted **only when that heuristic is drawn** for that user, at send time:

| Heuristic | Needs at send time | Chance a given cycle qualifies |
|---|---|---|
| Temporal | an event whose `when_iso` is **6–24 h** away | low — the event must be extracted earlier *and* Temporal must be drawn in that window |
| Behavioural gap | an intent whose age is **24–48 h**, measured from **extraction time**, not from when the user said it | low — same reason; intents past 48 h are silently discarded |
| Affective | an unused emotional memory younger than **72 h** (again from extraction) | moderate |

With 1–3 sends a day and weights like 25 % each, a large share of Temporal and Gap sends will take the
cold-start path (`was_fallback = true`) and read like a slightly-warmer Generic message. Then the "conditions" you
compare are not the conditions you defined.
*Fix:* (a) **measure it first** — the query in [`DATA_AND_ANALYSIS.md`](DATA_AND_ANALYSIS.md#fallback-rate-per-heuristic) takes seconds;
(b) decouple memory extraction from selection (run it on a timer for all users); (c) use the timestamp of the user's
message, not extraction time; (d) choose among heuristics that currently have material, or declare fallback part of the
treatment and analyse intention-to-treat.

*Measured on 25 Oct 2026* (read-only query on `proactive_logs`; 263 sent rows, 7 Aug – 14 Oct, one experiment, 6 participants, all written before the V2 logger so only successful sends exist):

| Heuristic | Sends | Fallback (no usable memory) | Memory-based |
|---|---:|---:|---:|
| Affective | 203 | **176 (87 %)** | 27 |
| Temporal | 28 | **26 (93 %)** | 2 |
| Generic | 32 | 0 | 32 (by definition) |
| Behavioural gap | 0 | — | — |

The cause is supply versus demand, not a bug in one heuristic: the participants wrote 109, 18, 10, 18, 11 and 31 messages in total against 130, 43, 31, 26, 20 and 13 sends, and each nudge creates a new conversation, so most conversations never contain a participant message. The 36 emotional memories that were extracted were **all used once** (none expired unused), and only 5 future events were ever mentioned. A memory can fire a nudge only once, so with a nudge per day the fallback rate is set by how much participants write. Caveats: this is a small demo/friends experiment, one account sent 130 nudges (probably development testing), and V6 (replies in already-scanned conversations were missed) was fixed after these rows were written, so the rate may be lower with the current code. The weights of that experiment are currently 100 % Affective, so it has no between-condition comparison at all.

### V6. Conversations were scanned once and never again **[V]** — ✅ fixed
Affective and Gap marked a conversation as scanned after the first pass, even if it was empty. So an ongoing chat analysed at message 3 never had
messages 4+ read, and the **pre-created notification conversation has no participant messages when the next cycle runs**, so it was marked scanned
and the participant's later reply in exactly that conversation was never analysed. Failed LLM calls were also marked scanned, losing that data for good.
Temporal had the opposite problem: it re-read its newest 5 conversations on every cycle (cost, and `future_mentions` growth).
*Fix (done):* every memory-building heuristic now tracks progress **per conversation** as the highest participant `messageNumber` analysed
(`proactiveMemory.affective_scan_progress`, `gap_scan_progress`, `temporal_scan_progress`; `services/scan_progress.py`).
A conversation that grew is analysed again for its **new** messages only; one with no participant messages yet stays pending until the participant replies;
progress advances only after a successful extraction, so a failed LLM call is retried next cycle. Conversations the old scheme had already scanned
(`*_scanned_conversation_ids`) are migrated on first sight without re-extracting, to avoid duplicate memories. Affective also skips a memory it already extracted
for that conversation and no longer loses a whole conversation to a malformed score such as "7/10". At most 3 conversations (5 for Temporal) are analysed per cycle,
newest first; the rest wait for the next cycle.
*Side effect to know:* conversation summaries (Affective) are now produced per analysed batch of new messages, so a long conversation can yield several summaries in the rolling window of 30.
*Limit:* a conversation that was in the old scheme and grew *before* this deployment keeps the messages it had at migration as "already analysed".

### V7. Only the Affective condition gives the chat model its source context **[V]**
`research_service` passes `heuristic.linked_memory_id`; only Affective sets it. Node's `getProactiveContext`
looks the memory up in `emotional_memories` only. In Temporal/Gap/Generic chats the assistant sees the opener sentence
but not what it refers to. That is an unintended difference between conditions in the *conversation* that follows.
*Fix:* give every heuristic a memory id and make `getProactiveContext` generic, or drop the injection for all conditions.

### V8. "Proactive conversation" labelling is unreliable **[R]**
Node flags a new conversation `isProactiveOpener` if `injected_prompt_original` exists on the user — so a conversation the
participant opens for their own reasons before replying can be counted as proactive. On the client, `ChatPage.tsx:158–162`
sets `sessionStorage.fromNotification` on the first view of *any* one-message conversation and `MessageList` never clears it,
so the proactive-feedback control appears for non-notification opens. Both contaminate the annotation data.
*Fix:* have Python pass the exact conversation id it created and mark only that one; record a real "opened from notification" event.
*Partly addressed:* the Android app wrote its "opened from notification" flag into one preferences file while the JavaScript bridge read another, so the web app never received it (found during the S3/S6 work; the file name is now shared in `AndroidBridge`). The web-side heuristic above (first view of any one-message conversation) is still open, and with the Android signal now working you should re-check what the annotation control does after a notification tap.

### V9. Deferred deep link can assign the wrong experiment **[V]** — 🟡 server side fixed, app side open
`matchSession` matched on client IP only (newest unmatched row within 60 min). On campus Wi-Fi/NAT, CGNAT, VPNs or an IPv4/IPv6 mismatch, two participants could swap experiments,
or match nobody, and the result is stored permanently on the phone.
*Fixed on the server:* the match is made only if every unused download from that address belongs to the **same** experiment (several downloads for one experiment — a room of participants — still work, each device takes the newest).
If one address has downloads for **different** experiments the server answers "ambiguous" (HTTP 200, no experiment) and the app falls back to its manual screen instead of guessing.
IPv6 addresses are compared on their /64 prefix, so a phone's browser (download) and app (first launch) still match when only the interface identifier differs; sessions are claimed atomically so a download is never assigned twice.
Outcomes are counted in a new `apk_match_events` collection (`matched`, `ambiguous`, `none`, `lost_race`, with candidate counts and no addresses), so the match rate can be measured — see [`DATA_AND_ANALYSIS.md`](DATA_AND_ANALYSIS.md). Raw IPs are no longer written to the server logs, and the endpoint no longer dumps other participants' IPs.
The match response also carries `experimentTitle` for a confirmation screen.
*Written for the app (option 1, chosen); built, installed and tested on a phone on 25 Oct — results in [`ANDROID_TEST_GUIDE.md`](ANDROID_TEST_GUIDE.md#results-of-the-first-test-run):*
1. **"Open Lexi" hand-off.** The join page now has an *Open Lexi* button (an Android intent link, with a plain `lexi://join/<id>` fallback) that opens the installed app with the experiment id, independent of the network address. The app registers `lexi://join/<id>` in its manifest and validates the id (exactly 24 hex characters) before using it.
2. **Confirmation screen.** Whether the experiment comes from the button or from the network-address match, the participant sees "You are joining *Study name* — Continue / This is not my study" before it is stored permanently. The title comes from a new minimal public endpoint, `GET /experiments/:id/public` (title and active flag only).
3. **Manual fallback accepts the link participants actually have.** It now takes `/join/<id>` and `/e/<id>` links, and the app always loads `<FRONTEND_BASE_URL>/e/<id>` built from the validated id — never a host taken from pasted text.
*Limits:* sideloaded apps give no install-referrer, so if a participant opens Lexi straight from the installer (not from the page) the app falls back to the address match plus the confirmation screen. `X-Forwarded-For[0]` is client-controlled unless a trusted proxy overwrites it; the match is a convenience, never a security control.

### V10. Provider and prompt confounds **[V]**
- The Anthropic branch of `_call_llm` **ignores `temperature`** (default 1.0 applies) while OpenAI honours 0.3–0.7. Comparing models compares different sampling.
- Temperatures differ by heuristic (Generic 0.3, Gap 0.5, Temporal 0.6, Affective/cold-start 0.7).
- The researcher prompts say "max 15 words"; the system suffix says "Maximum 20 words" — contradictory in one prompt.
- `max_tokens` is 60–80. Hebrew costs several tokens per word, so messages can be cut mid-sentence; `finish_reason`/`stop_reason` is never checked. Memory extraction (300–600 tokens) can truncate JSON → parse error → conversation already marked scanned → memory lost.
- Newer OpenAI models reject `max_tokens` / non-default `temperature`; not yet handled.
- Anthropic JSON mode is only a prompt suffix; fenced ```` ```json ```` output fails `json.loads`.
*Fix:* pass temperature to Anthropic; use one temperature for all message generation; one word limit; check stop reason; strip code fences.

### V11. LLM failure is invisible in the data **[V]**
When the LLM call fails the heuristics return a hard-coded template but leave `used_fallback = False`. Hebrew templates are
grammatically masculine ("איך אתה מרגיש") for every participant. The Gap template inserts an English intent into a Hebrew
sentence, and the English one reads "did you end up *go to the gym*?".
*Fix:* add `used_static_template` to the log; use gender-neutral Hebrew or ask the participant's preferred form at registration.

### V12. Gap completion check sees the original statement **[V]**
`check_intent_completion` receives the user's last 3 conversations — which include the one where the intent was stated —
so the model may treat the original sentence as evidence of follow-through. *Fix:* pass only messages after `stated_at`.

### V13. Time-zone skew in Temporal **[V]**
The extraction prompt gets today's date in UTC; the participant lives in `Asia/Jerusalem` (+2/+3 h). "Tomorrow at 5 pm" becomes 17:00 UTC, and
naive datetimes are read as UTC. Skew is 2–3 h against a 6–24 h window. *Fix:* give the LLM local time and offset.

---

## 2. Security & privacy

| # | Sev. | Finding | Where | Fix |
|---|---|---|---|---|
| S1 | **Critical** | DB password in public history | §0 | rotate |
| S2 ✅ | **High** | `POST /users/fcm-token` and `/register-device` take a `userId` from the body with no authentication. Anyone who knows an id can replace a participant's push token (hijacking their notifications). The service returns the full user document, including the bcrypt hash. **[R]** — route has no middleware **[V]** | `usersRouter.router.ts:12-13`, `users.service.ts:189` | derive id from the JWT; return `{ok:true}` — **fixed:** login required; the user id is taken from the cookie and a different `userId` in the body is refused (403); the response no longer contains the user record; unit-tested |
| S3 🟡 | **High** | `MainActivity` is `exported=true`, loads any `deepLinkUrl` extra into a WebView that has the `Android` JS bridge attached (`getFCMToken`, `getCurrentUserId`, `sendTokenToServer`). Any installed app can open an attacker page with access to the bridge. **[R]** (manifest **[V]**) | `AndroidManifest.xml:25`, `MainActivity.kt:74-91,225-240,310` | allow-list your own origin; attach the bridge only there — **device-tested 25 Oct (most checks):** only addresses with the build's own scheme, host and port (`UrlPolicy`) load in the WebView (notification links, saved links, in-page navigation; other sites open in the browser); the saved experiment URL is rebuilt from a validated id; the bridge lost `getCurrentUserId`, `setOpenedFromNotification`, `sendTokenToServer`, `initializeTokenTransmission`; `allowFileAccess`/`allowContentAccess` off, mixed content blocked outside debug builds |
| S4 ✅ | **High** | `/join/:experimentId` writes the raw parameter into HTML (reflected XSS on your API origin) and inserts it into `apk_sessions` without validation or rate limit. **[V]** insert, **[R]** XSS | `joinController.ts` | `/^[a-f0-9]{24}$/`, verify the experiment exists, escape — **fixed:** id must be 24 hex characters and an existing experiment, HTML-escaped, downloads limited to 60 per 10 min per IP; unit-tested. (TTL for stored IPs is still open, see S7) |
| S5 ✅ | **Med** | CORS with `credentials: true` accepts any origin that *contains* your project name and ends in `.vercel.app` — anyone can register such a project. A rejected origin returns a 500 stack trace. A LAN IP is left in the allow-list. **[R]** | `server.ts` | exact-match regex on your Vercel slug — **fixed:** exact origins; dev addresses only outside production; previews only via `CORS_PREVIEW_SUFFIX`; refused origins get no CORS headers instead of a 500; unit-tested |
| S6 🟡 | **Med** | Android: `allowBackup="true"` with empty rules (auth cookie + prefs go to cloud backup); `usesCleartextTraffic="true"`; **debug** APK distributed; minify off; notification text visible on lock screen (emotional content!); wake-lock acquired and released immediately; FCM token and user id written to logcat. **[V]** manifest, **[R]** rest | `AndroidManifest.xml`, `build.gradle.kts`, `LexiMessagingService.kt`, `AndroidBridge.kt` | `allowBackup=false`, debug-only cleartext config, signed release build, `VISIBILITY_PRIVATE` — **device-tested 25 Oct (most checks):** `allowBackup=false` with empty backup and device-transfer rules; release builds are https-only (plain-http local addresses moved to a debug-only network config); lock-screen text hidden via `HIDE_TEXT_ON_LOCK_SCREEN`; token and user id no longer logged. **Not done:** a signed release APK (the join page still serves `app-debug.apk`) and minification — see OPERATIONS §6 |
| S7 | **Med** | Raw IPs kept in `apk_sessions` with no TTL; `matchSession` logs whole session documents and other users' IPs; the landing page says "fully anonymous". Server logs user message text ("MESSAGES SENT TO LLM"). **[R]** | `joinController.ts`, `experimentsController`, `conversations.service.ts` | 24 h TTL index; delete those logs; **check wording against your ethics approval** |
| S8 ✅ | **Med** | Stale-token cleanup treats any error containing "not found" as "delete this token and set `isProactive=false`". `fcm_service.py` itself says "not found" also means *wrong Firebase project*. A misconfigured deploy would silently opt **every** participant out. **[V]** | `research_service.py` (`_is_stale_token_error`) | **fixed:** only `UnregisteredError` and a malformed-token `InvalidArgumentError` count; `SenderIdMismatchError` deliberately excluded (a wrong service account looks the same) |
| S9 | **Low–Med** | `PUT /experiments` and other admin routes appear to have no `isAdmin` check (upstream pattern); JWT has no `expiresIn` and is re-issued on every `/user`. **[R]**, suspected | `experimentsRouter`, `users.service.ts` | auth middleware + expiry |
| S10 | **Low–Med** | `get_all_proactive_users` sets `isProactive=true` for every user with a token and no flag. Fine operationally; check it matches how consent is recorded. **[V]** | `research_service.py:118` | confirm with ethics text |
| S11 | Low | `requests==2.31.0` has a known CVE (fixed in 2.32); all Python deps are pinned to 2023 versions. **[V]** | `requirements.txt` | bump |
| S12 | **Med** | `GET /experiments/:id` (and `/features`, `/content`, `/registrationForm`, `/conversationForms`) return experiment data to anyone who knows the id, with no login. The first returns the whole document, including `proactiveSettings` (the researcher's prompts, weights, schedule). **[V]** (`getExperiment` returns the document unfiltered) | `experimentsController.getExperiment` | return only what a participant's browser needs, or require login; the app now uses `GET /experiments/:id/public` instead |

---

## 3. Reliability & operations

- **R1. The scheduler ignored which experiment fired — ✅ fixed. [V]** Every job — whichever experiment's fire time triggered it — calls `run_full_proactive_cycle()` for *all* enabled experiments' users. With two experiments on different schedules, participants are notified at the other experiment's times; only the per-user weekday check and the daily quota (added in V1) limit it. *Fix (done): every job now carries its experiment id and only that experiment's participants are processed; the hard-coded fallback jobs still cover all.*
- **R2a. The Render service was on the free plan, so the scheduler slept. [V, measured 25 Oct 2026]** `lexi-server` was listed as `plan: free`. Free web services sleep after about 15 minutes without web traffic, and the scheduler runs inside that service, so it only existed while someone happened to visit. The Render logs show a fresh instance starting every few hours (20, 21, 23, 24, 25 Oct) and **no instance ever reaching its first 30-minute heartbeat**; the last logged notification was 14 Oct. The scheduled sends of a real study cannot work on this plan. *Fix (owner, 25 Oct): upgrade to the paid always-on plan (Starter).* After the upgrade, confirm that a heartbeat line appears every 30 minutes in the Render logs.
- **R2. The scheduler is a background subprocess of the web service. [V]** `render-start.sh` runs `python scheduler.py || echo …` in the background; if it dies it is not restarted and nothing alerts you. The job store is in memory, so a redeploy loses today's AI-planned times (the planner only runs at 00:01), and APScheduler's default `misfire_grace_time` is 1 s, so a busy moment silently skips a job.
  *Fix:* deploy it as a separate Render **Background Worker**, write a heartbeat document to Mongo and alert when it goes stale, run the AI planner at startup as well as at 00:01, set `misfire_grace_time`.
- **R3. One shared MongoDB client, reconnected on every call. [V]** `connect()` builds a new `MongoClient` each time and overwrites `self.client`; `disconnect()` closes whichever is current. APScheduler runs jobs on a thread pool, so two overlapping jobs can close each other's client mid-query. It is also slow (a new TLS handshake per operation) and leaks the client if `connect()` is called twice. *Fix:* create one `MongoClient` at import and never close it — it is thread-safe.
- **R4. Fallback schedule sticks. [V]** If Mongo is briefly unreachable at startup the hard-coded `13:45/17:30/21:15` jobs are registered and the hourly reload deliberately leaves them alone forever. Separately, an experiment whose `fireTimes` is empty silently inherits those same three times.
- **R5. Four code paths reset the injected opener — ✅ fixed. [V]** Tracing the code showed the real picture: only the reset inside `conversations.service.message()` (via `users.service.resetInjectedPromptIfNeeded`) was live. The controller's reset and the "expire after 2 h on app open" reset only fire when `injected_prompt_reset_after` exists, which the engine no longer writes — except on user documents left by earlier versions, where the expiry path could delete `agent.firstChatSentence` outright (it copied from a field the other path had already removed). The live path also did read-then-write, so a participant's reply landing between the engine's injection and its conversation creation could replace the fresh opener with the old greeting, and the notification would open onto the normal greeting.
  *Fix (done):* a single reset (`services/greetingReset.ts`) used by everything: one atomic update that copies the saved original back and removes the saved fields, running only when a non-empty original exists (so it can never blank the greeting) and cleaning the legacy `injected_prompt_reset_after` field. The two dormant paths are deleted. Finishing a conversation uses the same function. On the engine side `_verify_opener` checks, right after the conversation is created, that its first message is the proactive message flagged `isProactiveOpener`; if not, the send is rolled back (V3) and logged as `conversation_failed` / "opener mismatch" instead of notifying onto the wrong greeting.
  *Behavior change:* there is no 2-hour expiry any more (the engine already documented "no time-based expiry"); a proactive greeting stays until the participant replies or finishes a conversation. The atomic pipeline update follows the same pattern as the code it replaces but was verified with unit tests against a fake database, not against a live MongoDB — reply to a test notification after deploying to confirm.
- **R6. Deactivating an experiment is not atomic and reactivation doesn't restore `isProactive`. [R]**
- **R7. FCM token refresh depends on the WebView being open. [R]** `onNewToken` only writes to SharedPreferences; the server hears about it via timers inside the page (2 and 5 min) which exist only while the app runs, and `fcmBridge.ts:97` stacks a new interval on every hook run. Logout never clears the token, so a shared phone keeps receiving the previous participant's nudges.
- **R8. Production URLs are defaults. [V]** `LEXI_SERVER_URL`, `FRONTEND_BASE_URL` and Firebase `projectId='lexi-72330'` default to production. A local `python run_cycle.py` with a production `MONGODB_URL` creates real conversations on the live server. The client `AxiosInstance` falls back to `localhost:5000` in a production build and treats every Android browser as the emulator. *Fix:* require the variables; fail loudly.
- **R9. No automated tests for the engine. [V]** The only test-like scripts are the 14 ignored files in `logic-python/Archive/`. The pure logic (`_select_heuristic`, `_detect_language`, schedule parsing, the 24–48 h window, weight normalisation) is easy to cover with `pytest` + `mongomock`.
- **R10. Mongoose schema and `tsconfig` are looser/stricter in the wrong places. [R]** Strict subschema silently strips fields Python needs (V1); `strictNullChecks` and `noImplicitAny` are off, which hides `undefined` bugs.

---

## 4. Opinion on the design

**Keep:** heuristic classes with a shared base; researcher-visible persona prompt vs. system-owned JSON/format suffix; guaranteed
fallback; per-send logging with a weights snapshot; the dual-tier memory idea (verbatim emotional memory + rolling 30 summaries);
deep-linking straight into the pre-created conversation; live-editable configuration.

**Rethink:**

1. **Separate "memory building" from "sending".** Today they are fused inside `get_proactive_message()`. A small background job that keeps every
   participant's `proactiveMemory` up to date would fix V5, V6 and V12 together, remove LLM cost from the send path, and let you *choose*
   a heuristic that has material.
2. **Make the log the source of truth.** One row per attempt, updated as the funnel progresses. Then the analysis chapter is one query, not archaeology.
3. **Decide what the manipulation is.** If a Temporal send with no event is "a warm generic message", say so and report it as such —
   or don't send it. Either is defensible; silently mixing them is not.
4. **One code path for the reset of the opener**, owned by Node, called by Python via an authenticated internal endpoint rather than by writing the same Mongo fields from two languages.
5. **Send pushes as data-only messages. [V]** The engine sends a `notification` block plus data. When the app is in the background or closed (the normal case for a nudge) Android draws the notification itself and never calls the app's own handler, so the lock-screen hiding (S6), the full-screen wake-up and the deep link built by `LexiMessagingService` do not run. Android passes the data (`conversationId`, `experimentId`) as intent extras instead, and the app only looked for a `deepLinkUrl` extra, so a tap opened the study home rather than the conversation. *App side fixed (untested):* `MainActivity` now builds the conversation URL from those two validated ids as well. *Still open (changes delivery behaviour, test with a phone):* send data-only messages with high priority so the app always handles them; `LexiMessagingService` already falls back to `data["title"]` and `data["body"]`.
6. **Two languages, one database** is the largest source of contract drift (V1 is one). A shared JSON-schema file for `proactiveSettings` and `proactiveMemory`, checked in both codebases, would stop this class of bug.

---

## 5. Docs vs. code (why the docs were rewritten)

| Old claim | Reality |
|---|---|
| `SYSTEM_ARCHITECTURE`: "forms / dataAggregation are thesis analytics" | Both are **unchanged upstream Lexi code**; not yours to claim |
| "Researchers set `maxDailyNotifications` in the dashboard" | No such setting; the schedule defines it (V1) |
| Affective "tracks scan state via `affective_last_analyzed_msg_count`" | Code uses `affective_scanned_conversation_ids` |
| Language cascade ends at `"he"` | Code ends at `"en"` unless the experiment sets `defaultLanguage` (Mongoose default `'he'`) |
| README: Temporal asks "how it went" | Only *future* events 6–24 h ahead; the "just passed" branch of the prompt is dead code |
| README: "sufficient for full thesis analysis without post-hoc joins" | Failures and the funnel are not logged (V2) |
| README: `cp .env.example .env` | No `.env.example` existed — now added |
| Links to `PROACTIVE_NOTIFICATIONS.md` (in the private working docs) | That file does not exist |
| Code comments "Task 6.x" | Refer to prompts to an AI assistant; opaque to a reader or examiner — replace with descriptive comments over time |

---

## 6. Cleanup

**Done in this pass** (all reversible via git):

- `docs/archive/` now holds the 11 historical implementation logs (`PROACTIVE_FEEDBACK_*`, `PROACTIVE_SETTINGS_*`, old `CURRENT_SPRINT`, old architecture doc) that had accumulated at the repo root and inside `Lexi/`. They are kept, not deleted.
- Removed the empty, unused `logic-python/logic/` package.
- Added `.env.example` files for the three components.
- Rewrote `README.md` and wrote `docs/ARCHITECTURE.md`, `DATA_AND_ANALYSIS.md`, `OPERATIONS.md`, `UPSTREAM_DELTA.md`.

**Recommended, not done** (needs your machine/IDE or your decision):

- Delete local clutter: `logic-python/Archive/` (14 old scripts), `logic-python/venv/`, `Lexi/server/clean_db.ts` if unused (it is untracked).
- Android: remove duplicate launcher icon sets (`favicon.webp`, `ic_launcher*.webp`, `faviconh*.png` — only `faviconh` is referenced), `ExampleUnitTest`/`ExampleInstrumentedTest`, unused Compose `ui/theme/*`. Do this in Android Studio and build.
- Remove leftover debug logging: on the client `MessageList.tsx` (logs on every render), `ChatPage.tsx` (dumps whole messages), `AxiosInstance.ts`, `useActiveUser.ts`, `fcmBridge.ts` (token prefix); on the server `conversations.service.ts` ("MESSAGES SENT TO LLM", `[getProactiveContext]`) and `experimentsController.updateExperiment` (logs the full request body).
- Remove the demo hard-coding (`Login.tsx` `DEMO_EXPERIMENT_ID`, `ChatPage.tsx` "Demo Completed") from the study build behind a flag.
- Remove duplicated `getFCMTokenWithRetry` in `LoginForm`/`RegisterForm` and dead bridge methods (`AndroidBridge.kt` `sendTokenToServer` posts to `http://10.0.2.2:5000`).
- `Lexi/server/src/index.js` and `Lexi/server/setup.js` are unmodified upstream leftovers; nothing runs them in production.
- `mongodb_client.py` has debug methods that load the whole users collection (`get_users_with_fcm_tokens`, `get_user_context`, `update_user_first_message` — the latter two query `_id` as a string and would never match).

---

## 7. Suggested order of work

| When | Do | Items |
|---|---|---|
| **Today** | Rotate the Atlas password | S1 |
| **This week** (small, high value) | `allowBackup=false` · allow-list WebView origin · debug-only cleartext · signed release build | S3 S6 |
| **Before more participants** | confirm join with the participant | V9 |
| **Before the analysis** | Measure fallback rate · decouple memory building · align temperature/limits · timezone · contexts across conditions | V5 V7 V10 V11 V12 V13 |
| **Hardening** | Separate worker + heartbeat · single Mongo client · per-experiment scheduling · tests · pin/update deps | R1–R4 R9 S11 |
