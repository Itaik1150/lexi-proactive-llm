# Prolific runbook

How the Prolific side connects to the Lexi system, what to set, and what to watch at launch.
Written 24 Nov 2026. Prolific facts were read on Prolific's own help pages that day; open the
linked page before relying on a detail. Marks: ✅ tested on the live system · ⬜ not built or not
done yet · ❓ not confirmed.

## 0. Changed on 20 Dec 2026: the questionnaires move to our own study site

Decided with Guy (closing plan D33, point 2) and built; see `docs/QUESTIONNAIRE_SITE_PLAN.md`,
section 0. It is not live yet. **Sections 1–7 below still describe the earlier flow** (consent and
questionnaires inside the app, two Prolific studies) and are rewritten once the payments
per part are settled. The new flow:

```
Prolific ──► <web app>/study?PROLIFIC_PID=…  (computer or phone)
              consent ► first questionnaire ► nickname ► "get Lexi on your phone" (QR code)
                                                              │ phone: download, "Open Lexi"
                                                              ▼
                                         app opens signed in, in a chat ► completion code 1 on the site
three weeks of use; on days 4, 7, 11, 14, 18:  <web app>/study/checkin1 … checkin5  ► a code each
day 21:                                         <web app>/study/end                 ► final code
```

- The link for Prolific: `<web app>/study?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}`.
  The condition is assigned on the first visit and never changes; the link of a later questionnaire
  needs the same Prolific ID.
- A questionnaire can be answered once, from its day until the next one opens (the last one for a week).
- Codes are per questionnaire and identical in the three conditions: `python tools/study_web_mode.py --code checkin1=…`.
- Who sent in what, and every answer as a file: `/study/preview` (researcher login).
- ❓ Still to decide: one Prolific study per questionnaire or one study with bonus payments; the
  amounts; how participants are told that a check-in is open.

## 1. The flow in one picture

```
Prolific study 1 ──► our study link ──► join page ──► install app ──► register + consent + baseline
   (£3)               picks 1 of 3        (phone)                        │
                      experiments                                        ▼
                                                              app shows completion code 1
                                                                         │ pasted into Prolific
                                                                         ▼
                          21 days of use (no Prolific involvement)
                                                                         │
Prolific study 2 ──► instruction page ──► participant opens the app ──► end questionnaire
   (£15)             (only for people                                    │
                      who finished study 1)                              ▼
                                                              app shows completion code 2
```

What ties it together: Prolific adds the participant's ID to our link. The server stores that ID with
the experiment it picked, and attaches it to the account the participant registers. Every row in the
dashboard's participation view then carries a Prolific ID.

## 2. Must be settled before the studies are created

| # | Item | Why | Status |
|---|---|---|---|
| 1 | **Ask Prolific support in writing whether installing our app from our own link (an `.apk`, not Google Play) is acceptable** | Prolific tells participants that an `.apk` from outside an official store "warrants a second look" and that they may return such a study without penalty; software downloads are also one of the checks when an account is put on hold. No explicit ban was found. [participant article](https://participant-help.prolific.com/en/articles/853683-taking-part-in-studies-that-ask-you-to-download-software) | ⬜ |
| 2 | The user name must not be a real name | Prolific never allows collecting first or last names, even if volunteered. The registration page must say "choose a nickname, not your real name". [rule](https://researcher-help.prolific.com/en/articles/445117-can-i-ask-participants-for-their-personal-information-identifiers) | ⬜ wording change |
| 3 | A privacy notice, linked from the study description and the consent page | Required before taking part: who we are, what is collected, why, who it is shared with (the language-model provider), how long it is kept, rights. Prolific IDs are personal data. [rule](https://researcher-help.prolific.com/en/articles/445118-data-protection-and-privacy) | ⬜ with the ethics text |
| 4 | An instruction page for study 2 | Study 2 needs a URL. Nothing exists yet; a static page saying "open the Lexi app, answer the final questionnaire, paste the code it shows" is enough | ⬜ |
| 5 | The join page must handle a computer or an iPhone | Many participants open studies on a computer. Today the page offers the download on any device. It should say "open this study on your Android phone" (computer) or "this study needs an Android phone, please return it" (iPhone) | ⬜ |
| 6 | Two completion codes entered in all three experiments (the same two codes in each) | The app shows them; identical codes keep the three groups indistinguishable on Prolific | ⬜ |
| 7 | Signed release build of the app | Today's download is a debug build | ⬜ |
| 8 | The join page says "All interactions are fully anonymous" | Not accurate once accounts carry a Prolific ID; use the wording of the approved consent | ⬜ wording change |

## 3. Study 1 (onboarding) settings

| Setting | Value |
|---|---|
| Study URL | `https://lexi-server-1rx9.onrender.com/join/study?e=<ID1>,<ID2>,<ID3>&PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}` (the three experiment IDs are in the dashboard) |
| Recording Prolific IDs | "URL parameters" |
| Completion | "I'll give them the completion code to copy and paste"; code = completion code 1; action = **manual review**, plus "Add to participant group" (a group named e.g. *Lexi part 1 done*) |
| Devices | Mobile only; tick "software download". These are labels, they do not filter anyone |
| Audience | Current country of residence: United Kingdom. Search the filters for the phone's operating system (Android) ❓ not confirmed that it exists; if it does not, say "Android phone required" in the title |
| Estimated time | 20 minutes (install, registration, 34 questions). Prolific derives the maximum time from it; at £3 this is £9 an hour |
| Reward | £3 |
| Places | pilot: 6. Main: the rest, with "Increase places" on the same study |
| Description must say | Android phone required; you will install an app from the university's link (with install and uninstall steps); the study lasts 21 days (three weeks); at least 4 conversations in each week, of at least 8 messages each; a second study pays £15 after day 21 and is open only to those who finish this one; link to the privacy notice |

## 4. Study 2 (final) settings

| Setting | Value |
|---|---|
| Study URL | the instruction page of item 4 |
| Audience | only "Include participants from a participant group" = *Lexi part 1 done*. No other filter |
| Completion | copy-and-paste code = completion code 2; manual review |
| Estimated time | 15 minutes (38 questions since 24 Dec; time the questionnaire again before setting this) |
| Reward | £15 |
| When | publish when the first participants reach day 21 and keep it open for several days; invited participants get an e-mail from Prolific within an hour. Send reminders only through Prolific's messages |

Prolific also has a newer "Longitudinal project" type. It requires all waves to exist before the
first is published and was not tested with our kind of external link, so this runbook uses the
participant-group method, which is the long-documented one.

## 5. Launch order

1. Item 1 answered by Prolific; items 2–8 done; test data deleted; demo experiment switched off.
2. **Pilot: 6 places.** Stay at the computer. Check every participant in the participation view
   within the hour (section 6).
3. Fix what the pilot shows. Then "Increase places" on the same study, in one or two batches on
   consecutive days, so that day 21 falls on known dates.
4. Approve study 1 submissions within 24–48 hours, after checking each ID in the participation view.
5. No pushes to `main` from the pilot until the last participant finishes.

## 6. What to watch in the first hours

| Look at | Healthy | If not |
|---|---|---|
| Submissions on Prolific vs rows in the participation view | every started submission becomes a row with a Prolific ID within about 20 minutes | people are stuck at install: read their messages, check the join page on your own phone |
| "Returned" and "Timed out" counts | a few | many returns right after start = the install step or the `.apk` warning scares people; pause the study and fix the description |
| The three experiments in the dashboard | they fill evenly (difference of at most 1–2) | tell Claude: the randomisation log shows what happened |
| Baseline answered, consent stored | yes for every row | the participant did not finish registration; message them through Prolific |
| Messages from participants | install questions | answer fast; the same question twice means the description needs the answer |
| Next morning | each Standard and Affective participant has two planned times and the notifications were sent | ask Claude to "check the nights" |

## 7. Common failure cases

- **Opened on a computer.** The assignment is stored with the Prolific ID, so opening the same
  Prolific link again on the phone gives the same group. ✅ tested
- **App cannot be linked automatically** (phone on another network than the browser). The app asks
  for the Prolific ID; it refuses an ID that belongs to another group or account. ⬜ dialog not yet
  tested on a phone
- **Submits with no code or a wrong code.** Not a reason to reject on Prolific. Check the
  participation view; approve if they really finished.
- **Code shared between participants.** The codes are the same for everyone, so never approve on
  the code alone; approve on the participation view.
- **Installs but never registers.** Their place in the balancing is released after two hours. ✅
- **Samsung phones may block the install** ("Auto Blocker") and Android shows a warning for apps
  from outside Google Play. Put the steps in the description. ❓ from general knowledge, see in the pilot
- **Notifications not allowed.** A participant who refuses the notification permission receives
  nothing, and the system cannot see that today (decision D32 in `docs/REVIEW.md`, point 2).
- **Day 21 arrives and the participant does not open the app.** The Prolific invitation to study 2
  is the prompt, for all three groups alike. Do not send reminders through Lexi.

## 8. Cost

Rewards: 60 × (£3 + £15) = £1,080. Prolific's academic fee is 33.3% on top (£360), and VAT may
apply to the fee. Add the pilot if its participants are not counted in the 60, and a margin for
replacements. [pricing](https://researcher-help.prolific.com/en/articles/445239-what-is-your-pricing)

## 9. How sure we are

| Part | Confidence | Basis |
|---|---|---|
| Link → random group → same group on every visit | high | live test with nine made-up participants, 3 / 3 / 3 |
| Group → download → the app joins that group | high | same test, plus one real phone |
| Account linked to the Prolific ID | high on one network | one real phone; other networks fall back to the ID dialog |
| Completion codes shown and hidden correctly | untested | no codes entered yet |
| Study 2 hand-off | not built | needs the instruction page |
| Participants accept installing an `.apk` | unknown | decided by Prolific's answer and the pilot |
