# Final checks before submission

Everything here is a live check on the real system that we go over **together, once all changes are
made** (owner decision, 12 Nov 2026). Unit tests run on every change and are not listed here; this
file is only for what has to be seen working on the phone, on Render or in the database.

Status: ⬜ not checked yet · ✅ passed · ❌ failed (with a note).

## A. Infrastructure

| # | Check | How | Who | Status |
|---|---|---|---|---|
| A1 | Render runs on the Starter plan and never sleeps | Render dashboard shows "Starter"; the scheduler heartbeat appears every 30 min in the logs for a full day *17 Nov: upgraded by the owner at 16:22 UTC; Render reports the instance as 0.5 CPU / 512 MB (Starter), memory in use about 138 MB. During the change two instances ran side by side for about three minutes, then only the new one. On the free plan that same day the instance fell asleep and two planned notifications (12:56, 13:50) were never sent.* Still to do: heartbeats through a full day | owner upgrades, Claude reads the logs | 🟡 |
| A2 | The latest code is live | the deploy of the last commit is "live" on Render; the scheduler start-up log lists the memory job and the random planner. *17 Nov: commit `a3789e6` deployed; the start-up log shows Europe/London, the memory pipeline every 2 min (GPT-4.1), the heartbeat, and a random planner (09:00–19:00, 2 per user) for the demo experiment and the three study experiments* | Claude | ✅ |
| A3 | The join page delivers the current app | *17 Nov: the public download link serves the new build (same checksum as the file built here), version 1.5 (6).* Still to do: install it from the join page on a phone and see "1.5" in the phone's app info | owner + Claude | 🟡 |
| A4 | Before Prolific: the download is a **signed release** build, not a debug build | Claude checks the file: not debuggable, signed with the study's key | owner (key) + Claude | ⬜ |
| A5 | The study data cannot be lost: the database has backups, or a copy is exported every day | Atlas cluster page shows the tier and a Backup tab with snapshots; or a dated export exists for each study day. *17 Nov: the database answers like a shared-tier cluster (Free or Flex; Atlas access for Claude is switched off, so the owner has to read the tier on the cluster page). The Free tier has no backups. Size is no concern: 1.2 MB in total, limit 512 MB.* Decision open | owner decides, Claude verifies | ⬜ |
| A6 | Nothing is deployed while participants are in the study | Render deploys automatically on every push to `main`, and each deploy restarts the scheduler and re-draws the rest of that day's times. During data collection: no pushes to `main` (or auto-deploy switched off in Render) | owner + Claude | ⬜ |

## B. Timing (D20: random times, same rule for both proactive groups)

| # | Check | How | Who | Status |
|---|---|---|---|---|
| B1 | Every proactive experiment is set to **Random window, 09:00–19:00, 2 per user** (UK time) | dashboard; Claude reads `experimentFeatures.proactiveSettings.schedule` of each experiment. *12 Nov: set on the demo experiment by Claude; the three study experiments do not exist yet* | owner sets, Claude verifies | ⬜ |
| B2 | Each participant gets their own 2 times per day, inside the window, at least 2 h apart | `notification_plans`: one document per participant per day, times differ between participants, never before the window start. *24 Nov, one test account over a week: on the four days that were planned (19, 20, 22, 23 Nov) two times each, all inside 09:00–19:00, 3 h 45 min to 7 h 28 min apart.* Still to do: several participants | Claude | 🟡 |
| B3 | The notifications are actually sent at the planned times | `proactive_logs` rows with status `sent` within a minute of each planned time, at most 2 per participant per day. *24 Nov: all 8 planned notifications of those four days were sent 3 to 5 seconds after the planned minute, never more than 2 a day* | Claude | ✅ |
| B4 | A restart in the middle of the day does not lose or double the day's notifications | after a deploy during the window: a plan with `replanned_after_restart: true`, and no participant above 2 that day. *17 Nov: after a restart at 16:24 UTC the demo account (1 already sent) got one remaining time, 16:50, and the engine fired at 16:50:00; delivery failed only because the app had just been uninstalled (`fcm_failed`, token removed, memory event released)* | Claude | 🟡 |
| B6 | What a participant receives on the day they register is decided and written in the protocol | the day's times are drawn at 00:01, so someone who registers during the day gets the first notifications on the following day (13 days x 2). *17 Nov: the test account registered at 17:16 UTC had no plan for that day.* **Decided 17 Nov (owner): the engine stays as it is and the protocol says it** (Timing: no notifications on the day of registration, two on each of the remaining 13 days; analysis plan: up to 26 notifications per participant, the detectable difference is unchanged). *27 Dec: the study is 21 days, so this is 20 days x 2, up to 40 notifications; the protocol says so.* Pushed to Overleaf | owner decides | ✅ |
| B7 | **Every day is planned for every participant** | `notification_plans` has a document for every eligible participant on every study day; the log has no "Cannot use MongoClient after close". **Found 24 Nov: on 18, 21 and 24 Nov nothing was planned for the Study 3 test account.** The four daily planners start together at 00:01 and shared one database connection that each of them closed when done, so a planner still reading found no participants (the error is in the log every night since the three study experiments exist; which experiment it hit was chance). Fixed in `utils/mongodb_client.py` (one connection for the whole process, never closed under another job; commit `da36ea1`) with a test; reproduced against the real database: old code 7 errors and the participant missed in 2 of 25 simultaneous rounds, fixed code 0 errors and found 25 of 25. **Still to do: deploy, then see three nights in a row planned without the error** | Claude | 🟡 |
| B5 | All clock times are UK time | the scheduler's start-up log prints `Study time zone : Europe/London`; planned times in `notification_plans` are between 09:00 and 19:00; the dashboard shows Europe/London; the Prolific study screens for UK residents *12 Nov: after the deploy the engine reported `Europe/London`, and the first plan was drawn inside the window (14:47 and 16:48 UK time, 2 h 1 min apart, marked as re-planned after a restart).* Still to do: the Prolific filter | Claude + owner (Prolific) | 🟡 |

## C. Memory (M1–M3)

| # | Check | How | Who | Status |
|---|---|---|---|---|
| C1 | A finished conversation gets a dated summary and its events within about 2 minutes | press Finish on the phone; Claude reads the participant's `conversation_notes` and `emotional_memories`. *17 Nov, fresh account in Lexi Study 3: Finish at 17:19:04 UTC, analysed at 17:20:15 (71 s): one dated summary and two events with feeling, date and score, both things the participant said* **To repeat after the memory document (D34): the participant's `proactiveMemory.document` also gets its new version, with the right items and dates.** | owner + Claude | ⬜ |
| C2 | A conversation left open is analysed after 30 minutes of silence | leave one open; check after 35 min | owner + Claude | ⬜ |
| C3 | The chat remembers earlier conversations, with correct timing | new conversation, ask "what did I tell you about my week?"; Lexi mentions the right events and says when they happened **With D34 the chat reads the memory document: also check that 'yesterday' / 'in 2 days' are right on the day of the test.** | owner | ⬜ |
| C4 | Nothing is invented from Lexi's own words | read 5 summaries of real conversations; no detail only Lexi said | owner + Claude | ⬜ |
| C5 | The memory document is right and stays right | after three conversations on different days: every item is something the participant said, nothing appears twice, an update lands on the existing item, a thing that was told to the end is `settled`, dates are calendar dates. *30 Nov: checked by replaying the real conversations of two accounts without writing (`tools/replay_memory_document.py`); the reports are in `docs/private/`.* Still to do: on the live system, in all three conditions | owner + Claude | 🟡 |

## D. Notifications (M4, M5)

| # | Check | How | Who | Status |
|---|---|---|---|---|
| D1 | Affective notification about an event: one sentence, about 15 words, names the event, first name at most once | receive one on the phone; `proactive_logs` shows `message_source: event`, `memory_id`, `memory_age_days`. *17 Nov, Study 3 test account, the engine's single-participant cycle run by hand: one sentence of 10 words about the higher-scoring of two events, first name once; delivered by Firebase; logged as `sent`, `event`, with the memory id, age 0 days, 1 model attempt; that event is now `used`, the other is not.* Still to do: one that arrives at a planned time **To repeat after D34: the log shows `event` or `ongoing`, the item id, and a row in `document_asks`.** | owner + Claude | ⬜ |
| D2 | Opening it gives a chat that knows why Lexi reached out | reply to it; Lexi continues about that event naturally. *17 Nov: the tap opened the conversation that starts with the notification's sentence; Lexi answered the reply about that event and then asked about the thesis, which she knew only from the earlier conversation.* Owner to confirm it read naturally **To repeat after D34 (the chat is given the item of the document).** | owner | ⬜ |
| D3 | Affective picks by the rules of D34: something for today or tomorrow before a follow-up, a follow-up before an ongoing topic; what the participant already told about (settled) is never asked; a brand-new participant, and a day with nothing new, get the warm pool (`pool`) | test accounts: one that mentions an exam for tomorrow, one that tells about a finished event, a fresh one; read `document`, `document_asks` and `proactive_logs.message_source` | owner + Claude | ⬜ |
| D4 | Standard notification comes from the neutral pool, with no name | Standard test account; text is in `docs/MESSAGE_POOLS.md` | owner + Claude | ⬜ |
| D5 | No pool message repeats before all were used, never twice in a row | after several days, `pool_state` and the sent texts in `proactive_logs` | Claude | ⬜ |
| D6 | Nothing is asked twice: after a notification about an item, the next notifications are about other items or from the pool (an ongoing topic again only after 3 days or when it was mentioned again) | a test account over four days; `document_asks` has at most one row per item and day, and per event one `before` and one `after` | Claude | ⬜ |
| D7 | Reactive participants never receive a notification | `proactive_logs` for the Reactive experiment: only `reactive` rows, no `sent` | Claude | ⬜ |

## E. Study setup

| # | Check | How | Who | Status |
|---|---|---|---|---|
| E1 | The three experiments are identical except their condition (persona, model settings, first sentence, timing, forms) | *17 Nov: created by `tools/setup_study.py` from one template and read back: they differ only in id, title, description and behaviour weights; the agent has the agreed persona and temperature 0.7.* **Repeat right before launch**, after the forms and codes were entered by hand | Claude | 🟡 |
| E2 | Old demo and test data is reset before the rehearsal and before the study | counts of conversations, notes and events for test accounts are zero | owner approves, Claude runs | ⬜ |
| E3 | The consent page appears at registration and its text is the one approved by the BGU ethics committee (today: a draft written for testing) | register a fresh account on the phone: user name/age/gender → consent → baseline questions; `users.registrationAnswers.consent_agreed` is true. *17 Nov on the phone: the consent page appeared between the user name page and the questionnaire, and `consent_agreed: true` was stored.* Still to do: the approved text | owner + Claude | 🟡 |
| E4 | The questionnaires open at the right moments, can be completed comfortably on a phone, and are stored | baseline (34 questions) at registration, 4 questions after Finish, the end questionnaire (38) on day 21; time each one. *17 Nov on the phone: the scales were wider than the screen (text cut off, sideways scrolling) and the form's title and instructions were not shown; both fixed and seen on the phone (commits `5ac26f8`, `1f3ab79`). Baseline answered and stored (34 answers), the 4 questions after Finish answered and stored.* Still to do: the end questionnaire on the phone, and timing each one | owner + Claude | 🟡 |
| E5 | The wording of the scales that were not taken from Laban's materials equals the original publications (Hong reactance, privacy concern, Perceived Surveillance, threat to freedom; the User Engagement Scale was removed on 23 Dec, D35) | compare `logic-python/tools/study_questionnaires.py` with the papers. *24 Nov, checked by Claude against the publications: all items of all five instruments match (apart from the normal replacement of the object by "Lexi"), reverse-scored items and reference entries are right. Read in the original article: privacy concern (Malhotra 2004), Perceived Surveillance (Segijn 2022), UES-SF (O'Brien 2018). Read only in reproductions, because the articles are behind a paywall: Hong & Faedda 1996 and Dillard & Shen 2005.* **Still to do (owner, with library access):** the item table of Hong & Faedda 1996 (a variant wording of two items circulates) and the number of scale points in Dillard & Shen 2005 (reported as 5, the form uses 7). **To decide with the supervisors:** threat to freedom on 5 or 7 points; the surveillance items name Lexi as the watcher where the original names companies | owner | 🟡 |
| E5b | The interaction-quality items are verified at their source (they now carry the self-report side of engagement, D35) | Laban et al. (2024) describe six items in the article and list seven in the study materials (osf.io/m74cb): find out which is right. Compare the wording with Berry & Hansen (2000) and with Croes & Antheunis (2021), through which it was taken, and settle which of them the protocol cites | owner (ask Guy) + Claude | ⬜ |

## G. Dashboard and access (I6, P7, P9)

| # | Check | How | Who | Status |
|---|---|---|---|---|
| G1 | The admin dashboard still works after logging in: experiments list, editing an experiment, agents, forms, data export (JSON and Excel) | owner clicks through each | owner | ⬜ |
| G2 | Without a login the admin routes are closed | **12 Nov, live server, no cookie:** experiments list, full experiment, agents, forms, engine config and both data exports answer 401; health, public info, features (two flags only) and content stay open. Still to do: a participant's login gets 403 | Claude | ✅ (403 case open) |
| G3 | A participant can still register, log in, chat and finish (nothing a participant needs was closed) | owner on the phone with a fresh account. *17 Nov: fresh install of version 1.5, registered, chatted (3 messages), finished, answered the short survey* | owner | ✅ |
| G4 | The proactive-settings window shows the real prompts, pools and memory rules, with a recent "published" time | owner opens it; texts equal `docs/MESSAGE_POOLS.md` and protocol Appendix A | owner + Claude | ⬜ |
| G5 | Tapping a notification is recorded | tap one on the phone; its `proactive_logs` row has `tapped_at` within seconds of the tap. *17 Nov, Study 3 test account: sent 17:28:39 UTC, tapped and opened 17:31:06, first reply 17:31:14, all on the same log row* | owner + Claude | ✅ |
| G6 | English only | a test account stored as Hebrew still gets English notifications | Claude | ⬜ |

## H. Prolific and questionnaires (P1, P2, P5)

| # | Check | How | Who | Status |
|---|---|---|---|---|
| H1 | The study link assigns conditions at random and evenly | *17 Nov: the live link `/join/study?e=...` redirects to one of the three landing pages (three calls gave three different experiments).* Still to do: with several test Prolific ids, `prolific_joins` shows the three experiments filling evenly | Claude | 🟡 |
| H2 | The same participant always gets the same condition | open the link twice with the same test id, also from another network. *17 Nov: the same test id opened on a PC and then on the phone gave Lexi Study 3 both times; eight openings without an id went to the two other experiments.* Still to do: from another network | Claude | 🟡 |
| H3 | The account is linked to the Prolific id automatically | open the link on the phone with a test id, install, register; `users.prolific.pid` is that id, `linkedBy: auto`. *17 Nov: download recorded for Study 3, the app matched it (one candidate) and showed "You are joining Lexi Study 3"; after registration the account carried the test id with `linkedBy: auto`, in the experiment the id was assigned to* | owner + Claude | ✅ |
| H4 | When it cannot be linked, the app asks for the id and refuses a wrong one | register on another network (Wi-Fi off); the "Your Prolific ID" window appears; a short or already-used id is refused | owner | ⬜ |
| H5 | The short survey appears after every finished conversation, in all three conditions, and is stored | finish a conversation in each condition; `metadata_conversations.postConversation` holds the answers. *17 Nov: seen and stored (4 answers) in the Affective experiment.* Still to do: Reactive and Standard | owner + Claude | 🟡 |
| H6 | Prolific's rules allow installing the app from the study's own link | read Prolific's current policy on software downloads; say it clearly in the study description | owner | ⬜ |
| H7 | Prolific filters: UK residents, Android phone | the study's audience settings | owner | ⬜ |
| H8 | The baseline answers are stored | register with a Registration form that has extra questions; `users.registrationAnswers` holds them. *17 Nov: 34 answers and the consent stored for the test account* | owner + Claude | ✅ |
| H9 | The onboarding completion code appears after registration, only for a Prolific-linked participant, and disappears after "I have entered it" | phone, test Prolific id; a tester without a Prolific id sees no code. *17 Nov: the three experiments have no completion codes yet (they come from the Prolific studies), so no code can be shown; check after they are entered* | owner + Claude | ⬜ |
| H10 | The end survey opens on the last study day, is stored once, and only then the final code appears | Claude moves a test account's registration date 21 days back; owner answers the survey on the phone; `users.study.endSurvey` is filled and the final code shows | owner + Claude | ⬜ |
| H11 | The participation view shows the right numbers | compare one participant's row with their conversations and `proactive_logs`; download the CSV | owner + Claude | ⬜ |
| H12 | The same study settings (codes, forms, 21 days) are entered in all three experiments | Claude compares the three experiment documents (with E1) | Claude | ⬜ |

## S. Study site: questionnaires outside the app (D33 point 2, built 20 Dec)

To do after the push and after the three experiments are in web mode. Unit tests cover the rules
(114 server tests, 21 Android tests); these are the things that must be seen on real devices.

| # | Check | How | Who | Status |
|---|---|---|---|---|
| S1 | The researcher's preview shows every questionnaire | sign in as researcher, open `/study/preview`, then each questionnaire "as a participant" and "on one page" | owner | ⬜ |
| S2 | A new participant goes consent → first questionnaire → account → "get Lexi on your phone" | on a computer open `/study?PROLIFIC_PID=<24-character test id>`; answer everything | owner | ⬜ |
| S3 | The QR code brings the phone to the download page and "Open Lexi" opens the app signed in, straight in a chat | scan with the phone camera, install version 1.6, press "Open Lexi"; no sign-up, login or welcome page appears; the app's information page says 1.6 | owner | ⬜ |
| S4 | The first completion code appears on the computer only after the app opened | watch the page on the computer while doing S3 | owner | ⬜ |
| S5 | The typed code works when the button does not | open the app from the phone's app list before pressing "Open Lexi", type the 8 characters | owner | ⬜ |
| S6 | A code works once and a new one cancels the old | press "Connect again", use the old code: refused; the new one: accepted | owner | ⬜ |
| S7 | Notifications arrive after connecting this way | Claude sends one test notification to the test account (with the owner's go-ahead); it arrives and opens its conversation | owner + Claude | ⬜ |
| S8 | A check-in opens on its day and shows the participant's own notifications | Claude moves the test account's date three days back (owner's go-ahead); `/study/checkin1` shows one answered and one unanswered notification in a proactive condition, and no such page in the Reactive condition | owner + Claude | ⬜ |
| S9 | Closing the app and opening it within half an hour returns to the same chat; later it starts a new one | phone | owner | ⬜ |
| S10 | Answers are stored and exported | `/study/preview`: the participant's row shows the dates; the CSV has one row per answer and the scored values | owner + Claude | ⬜ |
| S11 | Nothing a participant receives names the condition | Claude reads the responses of the site for the test participant | Claude | ⬜ |
| S12 | The old sign-up and nickname login are refused for the study experiments | Claude calls both on a study experiment: 403 and 401 | Claude | ⬜ |

## F. Protocol

| # | Check | How | Who | Status |
|---|---|---|---|---|
| F1 | No highlighted placeholder is left (daily window, time zones, Prolific details) | search `\hl{` and `\todo` in `docs/private/overleaf/main.tex` | owner + Claude | ⬜ |
| F2 | Every prompt in Appendix A is exactly the one in the code | *12 Nov: checked by script: the memory prompt, both Affective prompts and both pools are identical to the code.* Still to do: the persona text and temperature 0.7 in the agent of each experiment | Claude | 🟡 |
| F2b | The protocol describes the questionnaires exactly as participants see them | *17 Nov: the protocol's questionnaire table and Appendix B are generated from the same definitions that built the forms, and a check compares the forms stored in the database with the protocol: every question, scale anchor and answer option word for word, the order, and the numbers (34 / 4 / 53). All passed.* Re-run after any change to a form: `python docs/private/tools/check_questionnaires.py` (and `protocol_questionnaires_exact.py` to regenerate the appendix) | Claude | ✅ |
| F3 | The protocol in Overleaf is the latest version | `git status` in `docs/private/overleaf` is clean and pushed | Claude | ⬜ |
| F4 | The protocol compiles in Overleaf without errors after the 12 Nov revision (new `framed` package for the yellow blocks, the questionnaire table) | owner opens the project and recompiles; Claude fixes anything reported | owner + Claude | ⬜ |
| F5 | The 15 references added on 12 Nov are correct | compare each with the original publication | owner | ⬜ |
| F6 | The data-donation measure (screen time of social apps) is either built or stays out | the protocol now measures social connectedness by loneliness and names data donation as an optional extension | owner decision | ⬜ |
