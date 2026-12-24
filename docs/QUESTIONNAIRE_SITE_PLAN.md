# Plan: the study site (questionnaires outside the app)

Written 20 Dec 2026 for the Claude Code session that will build it. Read this file, then
`docs/REVIEW.md` (decisions D30–D34), `docs/OPEN_ITEMS.md` and `docs/PROLIFIC_RUNBOOK.md` (section 2,
"Must be settled"), before writing code.

## 0. Status on 22 Dec 2026: deployed, not connected yet

Everything below section 0 is the plan as it was written. The site was built from it the same day
and pushed on 22 Dec: the live server and web app contain it. It is **not connected**: nothing
changes for a participant until an experiment is switched to web mode. The owner postponed that
(and the new app build) on 22 Dec, until the questionnaires are settled.

**See it on your own computer.** No database is touched; everything is kept in memory and is gone
when the demo stops.

    npm --prefix Lexi/server run study:demo        (one terminal)
    npm --prefix Lexi/client start                 (a second terminal)

Then open `http://localhost:3000/study/preview`. To walk through as a participant open
`http://localhost:3000/study?PROLIFIC_PID=` followed by any 24 letters a-f or digits. The demo's
helper addresses (jump to study day 4, connect the app, switch condition) are listed at the top of
`Lexi/server/src/__tests__/studyDemoServer.ts`.

**What exists**

| Part | Where |
|---|---|
| Questionnaire text: baseline, short check-in, end (one source) | `Lexi/server/src/study/questionnaires/*.json` |
| Schedule: day 1, check-ins on days 4, 7, 11, 14, 18, end on day 21 | `Lexi/server/src/study/waveSchedule.json` |
| Consent text (draft, waiting for the ethics committee) | `Lexi/server/src/study/consent.json` |
| Rules: who gets which page, when a questionnaire is open, answers, codes, one-time code for the app | `Lexi/server/src/study/` |
| Pages for participants and the researcher's preview | `Lexi/client/src/screens/Study/` |
| Researcher: participants table and a CSV of every answer | `/study/preview`, `GET /study/answers.csv` |
| App: opens with the one-time code, no sign-up, login or welcome page | `Lexi/client` (web mode), `android-app` version 1.6 |
| Switching the three experiments to web mode, completion codes | `logic-python/tools/study_web_mode.py` |

**Where it differs from the plan below**

- The participant's session is a token the browser keeps and sends with each request, not a cookie.
  The pages and the server are on different sites and browsers block cookies between sites. The
  token carries only the Prolific ID and cannot open an account.
- The first completion code is shown only after the app was connected: that is what the first
  payment is for.
- The QR code leads to `/study/phone/<code>` (download, then "Open Lexi"); inside the app the code
  page is `/pair/<code>`. A code is 8 characters, works once, for 48 hours.
- All questionnaires are outside the app (owner, 20 Dec). The four questions after a conversation
  are still an in-app form set per experiment; whether they stay is the owner's decision. The extra
  in-app question after a conversation opened from a notification (step 4) was not built: the
  check-ins ask about the participant's notifications instead.
- In web mode the app opens straight into a chat: the conversation of this sitting (not finished,
  last message at most 30 minutes ago, the same limit the engine uses) or a new one.
- A sign-up form or a login by nickname is refused by the server for a web-mode experiment.
- The protocol tools (`logic-python/tools/study_questionnaires.py`, `docs/private/tools/`) still
  describe the in-app forms. The JSON files were generated from them word for word; making the JSON
  the source of the protocol appendix is still to do, after the content is settled.

**To switch it on** (each step needs the owner's go-ahead; see `docs/OPEN_ITEMS.md`, section 4b)

1. Push: the server and the web app redeploy. Until step 3 nothing changes for participants. **Done on 22 Dec.**
2. Publish the new app build (version 1.6) at the download address.
3. `python tools/study_web_mode.py --on --apply`, then the completion codes with `--code`.
4. Go through the checks in `docs/FINAL_CHECKS.md`, section S, on a phone.

## 1. Goal

Participants answer every questionnaire of the study on a web page of ours, reached from Prolific,
instead of inside the Lexi app. Only the short survey after a conversation stays in the app. The same
site is where a participant gives consent, is assigned to a condition, gets the app, and receives the
Prolific completion codes.

The researcher must be able to open the site and **see every questionnaire exactly as a participant
will see it**, page by page, without being a participant. This preview is the first deliverable: the
content of the questionnaires is still being decided, and the owner will review it on the preview.

## 2. What exists today (read before changing)

| Area | Where | Today |
|---|---|---|
| Questionnaire content | `logic-python/tools/study_questionnaires.py`, stored as forms by `tools/setup_study.py` | baseline (34 items), after a conversation (4), end (53 when this was written; 41 since the engagement scale was removed on 23 Dec, REVIEW D35; 38 since general privacy concern became baseline-only on 24 Dec, D36) |
| Rendering of a question | `Lexi/client/src/components/questions/` (`Question.tsx`, `ScaleRadio.tsx`) | five question types; the scale already has a phone layout |
| Registration in the app | `Lexi/client/src/components/forms/RegisterForm.tsx` and its children | user name, age, gender → consent → baseline → account |
| Consent text | `components/forms/terms-of-conditions/TermsOfConditions.tsx` | a draft; the approved text comes from the ethics committee |
| Entry link and random assignment | `Lexi/server/src/controllers/joinController.ts`, `services/prolific.service.ts` | `/join/study?e=id1,id2,id3&PROLIFIC_PID=…` picks the experiment (balanced, stored in `prolific_joins`), then shows a phone-only page with the download |
| App joins an experiment | `android-app/.../MainActivity.kt` (`lexi://join/<experimentId>`, `JoinLink`, match by network address) | no account is passed to the app; the participant registers inside it |
| Study status, end survey, codes | `Lexi/server/src/services/study.service.ts`, `client/src/screens/Home/StudyCards.tsx` | end survey opens in the app on the last day; two completion codes |
| Who took part | `services/participation.service.ts`, `ParticipationDialog.tsx` | per participant: sessions per week, surveys, notifications |
| Notification log | collection `proactive_logs` (`docs/DATA_AND_ANALYSIS.md`) | per notification: text, source, sent / tapped / first reply |

## 3. The flow to build

```
Prolific study "start" ──► /study?…PROLIFIC_PID…          (computer or phone)
      1. the server assigns the condition (existing logic) and remembers the participant
      2. consent
      3. baseline questionnaire, one instrument per page
      4. a nickname for Lexi to use, age, gender  ──► the account is created here
      5. "Get the app": QR code on a computer, button on an Android phone
      6. completion code 1
App: opens from the link or QR already signed in as that account, straight into a chat.
      No login page and no welcome page. After a conversation: the short survey (as today).
Twice a week, a Prolific study "check-in 1", "check-in 2", … ──► /study/<wave>?…PROLIFIC_PID…
      a short questionnaire (about 3 minutes), with questions about the participant's own
      notifications (proactive conditions only) ──► completion code of that wave
Prolific study "end" ──► /study/end … ──► final completion code
```

## 4. Decisions already taken (do not reopen)

- **Identity is the Prolific ID.** The site never asks for a password. The first request with a valid
  `PROLIFIC_PID` sets a signed, http-only cookie for that participant; later pages use the cookie.
- **Assignment stays as it is** (`prolificService.chooseExperiment`, `recordJoin`): balanced random
  over the listed experiments, fixed for a participant for ever.
- **The condition is never visible** to the participant: not in a URL, a response or the page source.
  Anything that depends on the condition is decided on the server.
- **Every question is required. No asterisks and no "mandatory" note.** The Next button works only
  when the page is complete.
- **One instrument per page**, with its own instruction line, a progress indicator, Back and Next.
  Answers are saved when a page is completed, so a participant who leaves can continue.
- **No real names** (a Prolific rule): the account's name is a nickname the participant chooses, with
  the hint "a nickname, not your real name". It is the name Lexi uses.
- **The site works on a computer and on a phone.** Only the app needs Android.
- **English only.** Study time zone Europe/London (`STUDY_TIMEZONE`).
- **The study lasts three weeks, with a short questionnaire twice a week** (decided 20 Dec 2026).
  Waves are configuration (section 6): baseline, five short check-ins, and the end questionnaire in
  place of the sixth.
- **Old path stays available**: a setting per experiment (`studySettings.questionnaireMode`:
  `"app"` as today, or `"web"`). Nothing changes for an experiment until it is switched to `"web"`.

## 5. Questionnaire definitions: one source, in the repository

Create `Lexi/server/src/study/questionnaires/` with one JSON file per wave (`baseline.json`,
`checkin.json`, `end.json`) and a typed loader. The server serves them; nothing is stored in the
`forms` collection for the web mode. The files are what the owner and Claude will edit while the
content is being decided, so they must be easy to read.

```json
{
  "id": "baseline",
  "version": 1,
  "title": "A few questions about you",
  "intro": "There are no right or wrong answers. Please choose the answer that fits you best.",
  "pages": [
    {
      "id": "ddi",
      "instrument": "Distress Disclosure Index",
      "source": "Kahn & Hessling (2001)",
      "construct": "Tendency to disclose distress (control variable)",
      "instructions": "How well does each statement describe you?",
      "scale": { "type": "likert", "points": 7,
                 "labels": { "1": "Does not describe me", "7": "Describes me extremely well" } },
      "randomizeItems": false,
      "showIf": null,
      "items": [
        { "key": "ddi_1", "text": "When I feel upset, I usually confide in my friends" },
        { "key": "ddi_2", "text": "I prefer not to talk about my problems", "reverse": true }
      ]
    }
  ]
}
```

Requirements for the format:

- **Item keys never change** once data exists. Use today's keys (`ddi_1`…, `reactance_1`…, `uls_1`…,
  `privacy_1`…, `disclosure_1`…, `agency`, `experience`, `quality_1`…, `warmth_1`…,
  `surveillance_1`…, `freedom_1`…, `quality_1`…). `version` is raised on any change of wording,
  scale or order, and is stored with every answer.
- **Scale types:** `likert` (2–9 points, labels for the ends or for every point), `slider` (a range
  such as 0–100 with end labels), `choice` (one of several labelled options), `text` (open answer
  with a minimum and maximum length), `number`.
- **`labels`** may name every point. Some published scales require that.
- **`randomizeItems`**: the order is drawn once per participant per page and stored with the answers.
- **`reverse`** marks reverse-scored items. It affects the analysis export only, never the display.
- **`showIf`** restricts a page to some participants: `{ "notifications": true }` (the participant
  is in a condition that sends notifications). Evaluated on the server only.
- **Attention checks:** an item with `"attention": { "correct": 2 }`. It is rendered like any other
  item, stored with a pass or fail, and left out of every score. None is added now.
- **`source`, `construct`** are for the researcher's preview and the protocol appendix. They are
  never shown to participants.
- **A dynamic page type `notificationReview`** (section 8).

**First content:** convert `logic-python/tools/study_questionnaires.py` to these files **word for
word**: same items, order, anchors, keys and reverse marks. Do not improve the content; it is under
review. For the twice-weekly check-in create a clearly marked draft: the loneliness items as they are, and
the notification review. It must stay short (about 3 minutes); what else it asks is under review. Then make `study_questionnaires.py` and the protocol tools read the JSON files,
so that there is one source (`docs/private/tools/` has the checkers; they are git-ignored, ask the
owner before touching them).

## 6. Waves

`Lexi/server/src/study/waves.json`:

```json
[
  { "id": "baseline", "questionnaire": "baseline", "opensOnDay": 1 },
  { "id": "checkin1", "questionnaire": "checkin",  "opensOnDay": 4 },
  { "id": "checkin2", "questionnaire": "checkin",  "opensOnDay": 7 },
  { "id": "checkin3", "questionnaire": "checkin",  "opensOnDay": 11 },
  { "id": "checkin4", "questionnaire": "checkin",  "opensOnDay": 14 },
  { "id": "checkin5", "questionnaire": "checkin",  "opensOnDay": 18 },
  { "id": "end",      "questionnaire": "end",      "opensOnDay": 21 }
]
```

A check-in stays open until the next wave opens; after that it shows "this questionnaire has
closed" and is recorded as missed. The end questionnaire stays open for seven days. A wave opened too
early shows "this questionnaire opens on <date>". A wave already submitted shows
its completion code again and cannot be answered twice. Day 1 is the day the account was created.
Adding or removing a wave must need no code change.

## 7. Data

New collection **`study_responses`**, one document per participant per wave (unique on `pid` + `wave`):

```
pid, userId (once the account exists), experimentId, wave, questionnaire, version,
startedAt, submittedAt, studyDay,
answers: { key: value },            only keys that the definition contains
itemOrder: { pageId: [keys] },      for randomised pages
pages: [ { id, shownAt, completedAt } ],
attention: { key: "pass" | "fail" },
shown: { … },                        what a dynamic page showed (section 8)
device: "desktop" | "phone" | "tablet"
```

Rules: values are validated against the definition (range, option, length) on the server; unknown
keys are rejected; a submitted document is never changed; a second submit returns the first result.
`users.registrationAnswers` stays as it is for the `"app"` mode. In `"web"` mode the consent is stored
as `study_responses` of a wave `consent` (version of the consent text, time, `agreed: true`).

Extend the participation view and its CSV with one column per wave (submitted, when, attention
checks failed), and add an export of all answers (one row per participant per wave, one column per
key, plus the scored value of reversed items) under the existing admin data export.

## 8. Questions about the participant's own notifications

Page type `notificationReview`, used in every check-in and in the end questionnaire, only where
`showIf.notifications` holds.

- The server picks, from the participant's `proactive_logs` rows with status `sent` since the
  previous wave opened (three or four days): **one that was answered** (has `first_reply_at`) and **one that was
  not** (no `tapped_at` and no `first_reply_at`). Among several, the most recent. A notification
  shown in an earlier wave is never shown again. If one kind does
  not exist, only the other is shown; if neither exists, the page is skipped.
- For each, the page shows the text of the notification and when it arrived ("Tuesday at 14:32"),
  and asks: an open question (answered: "What made you answer this message?"; not answered: "What
  made you leave this message unanswered?"), and three ratings from 1 to 7: it came at a bad time;
  it was too personal; it was not relevant to me. The wording is a draft, kept in the JSON file.
- `shown` stores the ids of the two log rows and which was which, so the answers can be joined to
  the notification afterwards.
- Never show anything from the memory, only the text that was sent to the participant's phone.

## 9. Account without a login page

- **Creating the account:** at the end of the baseline wave (nickname, age, gender), the server
  creates the `users` document in the assigned experiment with `prolific` filled in, as
  `usersService.createUser` does today but without the in-app form. One account per Prolific ID.
- **Getting into the app:** the "Get the app" page shows a QR code (computer) or an "Open Lexi"
  button (Android phone); both carry a **single-use pairing token** valid for 48 hours, and the page
  also shows it as a short code to type. Draw the QR code in the browser with a small library; the
  token must never be sent to another service.
- **Android:** extend the existing `lexi://join/<experimentId>` link with the token. The app opens
  the web app with it, the server exchanges it for the normal sign-in cookie, and the participant
  lands in a conversation. If the app is opened without a link, it shows one field: "Enter the code
  from the study page". Keep `UrlPolicy`: only this build's own web app is ever loaded.
- **In `"web"` mode the app shows no login page, no registration and no welcome page.** A new
  conversation opens with a short, light first sentence from the agent's settings.
- A participant who reinstalls the app, or changes phone, gets a new code from `/study` (their
  Prolific link); the old token stops working.
- The download itself, and the record of it, stay as in `joinController.downloadApk`.

## 10. Pages (in the existing React client, public routes under `/study`)

| Route | Content |
|---|---|
| `/study` | entry: reads the Prolific parameters, then sends the participant to the next open step |
| `/study/consent` | the consent text and "I agree" |
| `/study/q/:wave` | the questionnaire of a wave, one page per instrument, progress, Back / Next |
| `/study/app` | get the app: QR, button, typed code, install steps, "this study needs an Android phone" |
| `/study/done/:wave` | thank-you and the completion code of that wave, with a copy button |
| `/study/preview` | **researchers only (admin sign-in):** list of waves and questionnaires |
| `/study/preview/:questionnaire` | every page as a participant sees it; a switch for "with / without notifications"; nothing is saved |
| `/study/preview/:questionnaire/all` | all pages on one long page, with `instrument`, `source`, `construct`, item keys and reverse marks shown beside each block; printable |

Use the existing question components where they fit and extend them where they do not (labels on
every point, slider). Phone first, and readable on a computer. Completion codes come from
`experiments.studySettings` (one per wave, the same in the three experiments) and are shown only
after a wave is submitted.

## 11. In the app

- The survey after a conversation stays (`ConversationForm`). For a conversation that was opened
  from a notification, add one question about that notification (draft: "How did you feel about the
  message that started this conversation?", 1 to 7). Keep it short.
- In `"web"` mode hide the in-app end survey and the code cards (`StudyCards.tsx`).

## 12. Order of work

1. **Definitions and preview.** The JSON files (converted word for word), the loader, validation,
   and the three preview routes. **Stop here and show the owner the preview** before going on.
2. **Answering.** Entry by Prolific ID, cookie, consent, wave pages with saving and resume,
   `study_responses`, completion codes, the wave rules.
3. **Account and app.** Account at the end of the baseline, pairing token, QR, Android link and
   typed code, no login or welcome page in `"web"` mode.
4. **Check-ins.** The twice-weekly waves, the notification review, the extra question in the app.
5. **Researcher side.** Participation columns, export, the protocol tools reading the JSON, and the
   documents (`PROLIFIC_RUNBOOK.md` rewritten for this flow, `FINAL_CHECKS.md`, `DATA_AND_ANALYSIS.md`).

## 13. Done means

- The owner can open `/study/preview/baseline/all`, `/checkin/all` and `/end/all` and read every
  question, its scale and its source.
- With a made-up Prolific ID, on a computer: consent, baseline, account, QR; on the phone the app
  opens signed in and a conversation starts; the survey after a conversation still works.
- The same ID four days later (move the account's date back for the test) gets the first check-in, sees
  one answered and one unanswered notification if both exist, and gets that wave's code. A Reactive
  account gets the wave without that page.
- A wave cannot be answered twice, cannot be answered early, closes when the next one opens, and
  continues where it was left.
- No response of the site reveals the condition. A participant cannot read another participant's
  answers by changing an ID.
- Tests: validation of answers against the definition; `showIf`; the choice of the two
  notifications; submit twice; pairing token used twice and expired; the old `"app"` mode unchanged.
  `npm test` in `Lexi/server`, `npx tsc --noEmit -p .` in `Lexi/client`, the Python suite, and the
  Android unit tests all pass.

## 14. Rules of this repository

- The repository is public. No secrets, nothing from `docs/private/`, no participant data in files,
  commits or logs. Read participant data only as counts.
- Commit locally with clear messages; **push only when the owner says so**. A push redeploys the
  live server and web app.
- Do not change what the questionnaires ask. Do not change the memory or notification engine.
- Add specific paths to commits (`git add <path>`), never whole folders.
- Write documents and comments in plain language, as the existing ones are.
- When a choice is not covered here and matters to participants or to the data, ask the owner.

## 15. Open questions for the owner (ask, do not guess)

- The exact consent text and the privacy notice (waiting for the ethics committee).
- What the short check-in asks besides loneliness and the notification review.
- Payment per wave and the completion codes (they come from the Prolific studies).
- Whether age and gender are asked at all, since Prolific supplies them.
