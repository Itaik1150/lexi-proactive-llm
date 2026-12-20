# Architecture

How the system fits together and what each part is responsible for.
For known problems see [`REVIEW.md`](REVIEW.md); for the database contract and analysis see [`DATA_AND_ANALYSIS.md`](DATA_AND_ANALYSIS.md).

## 1. Purpose

Lexi is an open-source chat platform for running experiments on human–chatbot interaction.
This thesis adds a **proactive layer**: the system decides *when* and *what* to send a participant, pushes a
notification to their phone, and opens a conversation that already begins with that message.
A researcher configures everything from an admin dashboard; every send is logged for analysis.

The research question the layer supports: *does the type of memory a proactive message draws on
(emotional, upcoming event, unfulfilled intention, or none) change how participants respond?*

## 2. Components

```
                        ┌───────────────────────────────┐
   Participant phone    │  Android app (Kotlin)         │
                        │  WebView shell + FCM service  │
                        └──────┬──────────────▲─────────┘
                       HTTPS   │              │ FCM push (Firebase)
        ┌──────────────────────▼───┐   ┌──────┴───────────────────────┐
        │ React web app  (Vercel)  │   │ Python engine  (Render)      │
        │ chat UI + admin dashboard│   │ APScheduler · heuristics·LLM │
        └──────────┬───────────────┘   └──────┬───────────────────────┘
                   │ REST                      │ reads/writes + 1 REST call
        ┌──────────▼───────────────────────────▼──────┐
        │ Node/Express API (Render)  ──►  MongoDB Atlas│
        └──────────────────────────────────────────────┘
```

| Component | Path | Role | Origin |
|---|---|---|---|
| Web client | `Lexi/client` | Participant chat UI, admin dashboard (`ProactiveSettingsModal` is the proactive control panel) | upstream Lexi + thesis additions |
| API | `Lexi/server` | Users, experiments, conversations, forms, data export; `/join` landing + IP session matching; opener reset logic | upstream Lexi + thesis additions |
| Proactive engine | `logic-python` | Scheduling, heuristic selection, memory extraction, message generation, FCM dispatch, logging | thesis |
| Android app | `android-app` | Installs on the phone, receives push, deep-links into the conversation | thesis |
| Deploy scripts | `scripts/` | Render build/start (Node in foreground, Python scheduler in background) | thesis |

Exactly which files are yours and which are upstream: [`UPSTREAM_DELTA.md`](UPSTREAM_DELTA.md).

**Hosting.** Web client on Vercel; Node API **and** the Python scheduler share one Render instance
(`scripts/render-start.sh`); one MongoDB Atlas database is shared by both; one Firebase project sends pushes.

## 3. One proactive cycle, step by step

`scheduler.py` fires (cron, random window, or AI-planned time) → `ResearchService.run_full_proactive_cycle()`:

1. **Find eligible users** — experiments with `proactiveSettings.enabled`; users with an `fcmToken` and `isProactive = true`;
   skip anyone who already got a message this cycle. Jobs are scoped to the experiment whose schedule fired them.
2. For each user, **load the experiment's live settings** from Mongo — weights, prompts, schedule, model, default language.
3. **Weekday check** against `schedule.allowedDays` (Asia/Jerusalem; 0 = Sunday), then the **daily quota check**: the participant may receive at most the number of notifications per day that the schedule defines (see §5) — sends already logged since local midnight are counted, and the send is skipped once the quota is reached.
4. **Draw one heuristic** with `random.uniform` over the weights. `reactive` = "send nothing" (the control).
5. **Run the heuristic** → it (a) extracts/refreshes memory from recent conversations, (b) reloads the user,
   (c) generates a message with the LLM, or (d) falls back to a cold-start message. It never returns `None`.
6. **Inject** the message into `users.agent.firstChatSentence`, remembering the previous greeting in
   `proactiveMemory.injected_prompt_original`.
7. **Gatekeeper**: re-read `isProactive`; drop the send if the participant was switched off meanwhile.
8. **Pre-create a conversation** via `POST /conversations/create` on the Node API. Node builds the first message from the injected
   sentence and flags it `isProactiveOpener`. The engine then checks that the new conversation's first message really is the proactive message flagged as the opener, and rolls back if not.
9. **Send FCM** with `conversationId` and `experimentId` in the data payload.
10. **Log** and clean up. Every attempt — sends, skips, control draws and failures — writes one `proactive_logs` document with its outcome and reason; a successful send also calls `heuristic.clear_after_send()`. Later the API stamps `opened_at` and `first_reply_at` on the row when the participant opens and answers the conversation.

The order matters: the Node server reads the injected sentence while creating the conversation, and the gatekeeper runs first so a drop creates nothing.
Before step 6 the engine snapshots the greeting fields it will overwrite; if any later step fails it restores them, deletes the pre-created conversation (reversing the counters the API bumped) and un-uses a consumed memory, and the log row says what was rolled back.

### After the participant taps the notification
The app opens the WebView on `/…/conversations/<id>`. When the participant replies (or finishes, or a timer expires),
Node restores the original greeting through one atomic update (`services/greetingReset.ts`), triggered by the participant's reply or by finishing a conversation; there is no time-based expiry. For the Affective condition,
`getProactiveContext` also feeds the memory and the last 7 messages of the source conversation into the chat model's system prompt.

## 4. The four heuristics

All inherit `BaseHeuristic` (`heuristics/base_heuristic.py`). Researchers edit only the *persona/task* prompt in the dashboard;
the base class appends the JSON schema and output rules (`_safe_memory_prompt`, `_safe_message_prompt`).

| Heuristic | Memory it builds (`proactiveMemory.*`) | Fires when | Otherwise |
|---|---|---|---|
| **Affective** | `emotional_memories[]` `{memory_id, content, affective_score 1–10, conversationId, timestamp_iso, used}`; `conversation_notes{conversationId: {summary, conversation_date}}` (one dated summary per conversation) and the scan progress on `metadata_conversations.memory_scan`, all written by the shared pipeline `services/memory_pipeline.py` (every 2 min, every condition, GPT-4.1) | an open item of the participant's memory document qualifies (`proactiveMemory.document`, built by the same pipeline; rules in `services/memory_document.py`, docs/REVIEW.md D34): an event today or tomorrow, an event of the last 3 days, or an ongoing topic; every question is recorded in `document_asks` | a message from the fixed warm pool (`was_fallback`) |
| **Temporal** | `future_mentions[]` `{text, when_iso, conversationId}`; `fired_temporal_mentions[]`; `temporal_scan_progress{}` | a mention's `when_iso` is 6–24 h ahead and not yet fired | "anything exciting coming up?" (`was_fallback`) |
| **Behavioural gap** | `open_intents[]` `{intent, stated_at, checked, conversationId}`; `pending_gap_followup`; `gap_scan_progress{}` | an intent is 24–48 h old and the LLM judges the user's recent messages give no sign of follow-through | "how are your plans going?" (`was_fallback`) |
| **Generic** | none (only language detection) | always | — (control; never a "fallback") |
| *Reactive* | — | weight draw | nothing is sent |

**Memory building is incremental.** Each heuristic keeps, per conversation, the highest participant message number it has analysed (`*_scan_progress`). A conversation is analysed again only for messages written since, an empty conversation waits for the participant's reply, and a failed extraction is retried next cycle.

**Language cascade:** `proactiveMemory.preferred_language` → `user.language` → experiment `defaultLanguage` → `"en"`.
Detection is character-based: > 15 % Hebrew letters ⇒ Hebrew, otherwise English.

**LLM access:** every call goes through `services/llm_service.py::_call_llm` (OpenAI or Anthropic, chosen per experiment by the `llmModel` string).

## 5. Scheduling modes (`proactiveSettings.schedule`)

| `mode` | Behaviour |
|---|---|
| `exact` | one cron job per `fireTimes` entry on the allowed weekdays |
| `random` | **the study's mode (D20)**: a planner at 00:01 draws, per participant and independently, `count` random times inside each window `{start,end,count}`, at least 120 min apart, and registers one job per time (`services/random_schedule.py`); at startup it re-plans the rest of today; plans are stored in `notification_plans` |
| `ai_agent` | at 00:01 a planner asks the LLM, per user, for `count` times inside `randomWindows[0]`, based on the user's activity hours, past sends and upcoming events; registers one-off jobs |

**Notifications per participant per day** is whatever the schedule says, and it is enforced as a hard maximum
(`services/schedule_utils.py::daily_quota`, checked in `coordinated_send_and_inject`):

| Mode | Daily quota |
|---|---|
| `exact` | number of distinct fire times |
| `random` | sum of `count` over the random windows |
| `ai_agent` | `count` ("Notifications per user") of the window |

A draw of the *reactive* control sends nothing, so a participant can receive fewer than the quota, never more.

The job list is rebuilt from the database every hour on the hour, so dashboard edits apply within an hour.
All times are `Asia/Jerusalem`.

## 6. Participant onboarding (Android)

1. Researcher shares `…/join/<experimentId>`. The Node server shows a landing page with **Download & Join** and, once the app is installed, **Open Lexi** (an intent link to `lexi://join/<experimentId>` that hands the experiment to the app directly).
2. **Download** hits `/join/<id>/download`: the server stores `{ip, experimentId, timestamp, matched:false}` in `apk_sessions` and redirects to the APK release.
3. On first launch `MainActivity` calls the API's match-session endpoint. The server compares the caller's network address (IPv6 by /64 prefix) with unused downloads from the last 60 minutes and matches only if they all belong to one experiment; if the same address downloaded for different experiments it answers "ambiguous" and the app asks the participant. Whether the experiment arrives from the **Open Lexi** link or from this match, the app shows "You are joining *Study name*" (title from `GET /experiments/:id/public`) and stores the experiment only after the participant confirms; the URL it loads is always built from the build's own frontend address and the validated id. Outcomes are counted in `apk_match_events`. (Remaining weaknesses and the planned app-side handoff: REVIEW V9.)
4. The participant registers/logs in inside the WebView; the page passes the FCM token to the API (`/users/fcm-token` or `/users/register-device`). These calls require the login cookie and always act on the logged-in user.
5. From then on `LexiMessagingService` receives pushes, builds a high-priority notification and, on tap, opens the deep-link URL.

## 6b. The study site (web mode)

For an experiment with `studySettings.questionnaireMode: "web"` the participant does not sign up in the app. They open `<web app>/study?PROLIFIC_PID=…`; the server assigns one of the web-mode experiments (the same rule as the join link), shows consent and the first questionnaire, and creates the account from its last page. The site then gives a one-time code (QR code, `lexi://pair/<code>`, or typed); the app opens `<web app>/pair/<code>`, the server exchanges the code for the normal login cookie, and the app remembers the experiment. Later questionnaires (`/study/checkin1` … `/study/end`) open by study day. Questionnaire text lives in `Lexi/server/src/study/questionnaires/*.json`; the rules are in `Lexi/server/src/study/`, the pages in `Lexi/client/src/screens/Study/`. A participant of the site is identified by a study token that carries only the Prolific ID and is not a login. Nothing the site returns names the condition. Details: `docs/QUESTIONNAIRE_SITE_PLAN.md`.

## 7. Collections (MongoDB Atlas)

| Collection | Written by | Contains |
|---|---|---|
| `users` | Node, Python | account, `agent`, `experimentId`, `fcmToken`, `isProactive`, `proactiveMemory` (incl. `conversation_notes`, `document`, `document_asks`) |
| `experiments` | Node (dashboard) | `experimentFeatures.proactiveSettings` — see below |
| `metadata_conversations` | Node | one per conversation; `userId`, `createdAt`, `lastMessageTimestamp`, `isFinished` |
| `conversations` | Node | one document per message; `isProactiveOpener` on message 1 |
| `proactive_logs` | Python (attempt), Node (`opened_at`, `first_reply_at`) | one document per **attempt**, any outcome |
| `apk_sessions` | Node | join-link downloads awaiting a first launch (`ip`, `ipKey`, `experimentId`, `matched`) |
| `apk_match_events` | Node | one row per match attempt: `outcome` (`matched`, `ambiguous`, `none`, `lost_race`), candidate counts, no addresses |
| `forms` | Node | pre/post questionnaires (unchanged upstream) |
| `study_responses` | Node (study site) | one document per participant per questionnaire (and one for consent): `pid`, `wave`, `questionnaire`, `version`, `experimentId`, `userId`, `studyDay`, `answers{}`, `itemOrder{}`, `shown{}` (the notifications a check-in asked about), `startedAt`, `submittedAt` |
| `study_pairings` | Node (study site) | one-time codes that sign the app in: `code`, `userId`, `experimentId`, `expiresAt`, `usedAt` |

`experiments.experimentFeatures.proactiveSettings`:
`enabled`, `frequency`, `heuristics` (legacy booleans), `heuristicWeights {affective, temporal, behaviouralGap, generic, reactive}`
(the dashboard forces the sum to 100 and writes `reactive` as the remainder), `heuristicPrompts.<name>.{memoryPrompt,messagePrompt}`,
`schedule {allowedDays, mode, fireTimes, randomWindows[]}`, `llmModel`, `defaultLanguage`.
There is no separate daily-limit setting: the schedule itself defines it (§5).

## 8. Design rules the code follows

- **Prompt safety** — structure lives in code, persona lives in the dashboard.
- **Uniform fallback** — a drawn heuristic always produces a message; `was_fallback` records the path.
- **Namespaced memory** — each heuristic writes only its own tracking fields (`affective_*`, `gap_*`, `fired_temporal_*`).
- **No user-level routing** — `proactiveGroup` on the user is deprecated; only the experiment's weights decide.
- **Live configuration** — settings are re-read from Mongo per user per cycle; nothing is cached in Python.
