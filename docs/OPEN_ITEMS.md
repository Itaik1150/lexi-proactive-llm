# Open items

Written 7 Dec 2026, while the IsraHCI paper was being finished, so that nothing raised in the last
sessions is forgotten. Details are in `docs/REVIEW.md` (decisions D32–D34), `docs/FINAL_CHECKS.md`,
`docs/PROLIFIC_RUNBOOK.md` and `docs/DATABASE_DECISION.md`. Tick an item when it is done.

## 1. The study is three weeks (decided 7 Dec) — set everywhere on 27 Dec; payment and the stored in-app form remain

- [x] Protocol: duration, "each of the three study weeks", up to 40 notifications, the power paragraphs, the end questionnaire on day 21 *(27 Dec, pushed to Overleaf)*
- [ ] Payment for three weeks: the protocol keeps 3.00 + 15.00 GBP, which for the longer study is 6.75 to 9.39 GBP per hour; about 24 GBP in total keeps it at 9 GBP per hour. To decide with the supervisors
- [x] In-app end form definition says "your three weeks with Lexi" *(27 Dec, local commit)*. The copy stored in the live database is the old one (old wording and old items); `tools/setup_study.py` does not change a form that already exists, so it has to be updated separately (see the stored-forms item below); it is not shown once the site is connected
- [x] Consent text in the app says three weeks *(27 Dec, local commit; reaches participants with the next push)*. *20 Dec: in web mode the consent is on the study site and says three weeks (draft); the in-app text is no longer shown there*
- [x] Study setting of the three experiments: `durationDays` is 21 in the live database *(27 Dec, `tools/study_web_mode.py --days 21 --apply`; Study 1 had been 12, the other two 14; web mode was not touched)*. New experiments and the server default are 21 as well (local commit)
- [x] Participation view: a 21-day experiment counts week 3 and needs four sessions in each of the three weeks *(20 Dec, local commit)*
- [x] Prolific runbook and final checks say day 21 *(27 Dec)*; the runbook's rewards are still the two-week amounts

## 2. IsraHCI paper (deadline 7 Dec)

- [ ] Remove the two red notes before submitting (bonus per message; what the mid-study questionnaire asks in all three conditions) — both are Guy's decisions
- [ ] Decide whether the fidelity finding (88% not personal; three of seven days not planned) moves up in the abstract
- [ ] Check the first names in the five new references (written from memory)
- [ ] For Guy: a named measure behind RQ5 ("relationship with the agent"); keep or drop the term "Reactance Trade-off"; one sentence on safety handling

## 2b. Decided on 7 Dec while finishing the paper

- [ ] The paper says all three functions (chat, memory, notifications) will use OpenAI's GPT-6 Luna. The live system still runs GPT-4o (chat, notifications) and GPT-4.1 (memory). Switch, then re-run `tools/check_memory_scenarios.py` and a replay before the study: the prompts were only validated on GPT-4.1
- [ ] The paper says the proactive conditions answer a question about the notification that opened a conversation (in the short survey after it): not built
- [ ] The paper says the mid-study questionnaire tracks loneliness twice a week in all three conditions: decide the rest of its content

## 3. Memory document (point 1 of the closing plan) — built and live, these are still open

- [ ] Owner reads the replay reports in `docs/private/` and accepts the additions made beyond the approved prompt
- [ ] Push the local code commit with the last prompt sentence and the scenario check (the protocol on Overleaf is one sentence ahead of the live system)
- [ ] Give the chat the participant's user name in all three groups (today Lexi can use the name in a notification and not know it in the chat)
- [ ] Sensitive topics: a rule in code so that the notification writer is never given the details of a sensitive item (one slip in sixteen scripted runs)
- [ ] Store rebuilt documents on the existing test accounts (George, Itai, Itai-demo, Try), or accept that they start empty; the write needs the owner's approval
- [ ] Replay on the five pilot accounts (Claude sees counts only, the owner reads the reports)
- [ ] Repeat the memory and notification checks on a phone (`FINAL_CHECKS.md` C1, C3, C5, D1–D3, D6)

## 4. Closing plan after the meeting with Guy (D33), points still to do

- [x] 2. Questionnaires on a web page reached from Prolific (baseline, twice a week, end), one page per instrument; QR code from computer to phone; no login or welcome page in the app; no asterisks. *Built 20 Dec (`docs/QUESTIONNAIRE_SITE_PLAN.md`, section 0), committed locally, not live: see 4b*
- [ ] 2 (content). Owner and Claude go through every questionnaire on the preview: what each instrument measures, what to add or drop (`docs/private/MEASURES_REFERENCE.md`)
- [ ] 3. Hypotheses as simple questions in the protocol (done in the paper)
- [ ] 4. Like / dislike on every message: switch on and test
- [ ] 5. Sample size set by the budget: say it in the protocol, in yellow
- [ ] 6. Messages appear word by word: switch on and test
- [ ] 7. Possible small bonus per additional message: in the protocol, in yellow
- [x] 8. Mid-study questionnaires that show the participant their own notifications (the last one they replied to and the last one they left), with one open question and three 1–7 scales (bad timing, too personal, not relevant). The Reactive group gets the check-in without that page. *Built 20 Dec; the wording is a draft*
- [ ] 9. Analysis of the data from the trial with friends (owner leads), written up and added to the protocol
- [ ] 10. Full presentation to Guy for sign-off

## 4b. Study site: before it goes live

- [ ] Owner looks at the preview (`npm run study:demo`, see the plan's section 0) and we settle the content of the three questionnaires
- [ ] Decide: do the four questions after each conversation stay in the app, move to the check-ins, or go? (Owner said on 20 Dec: all questionnaires outside the app. Today they are still an in-app form of each experiment)
- [ ] Decide: what the check-in asks besides loneliness (8 items, "last three days") and the notification questions; may a missed check-in be answered late?
- [ ] Decide: ask age and gender on the site, or take them from Prolific
- [ ] Attention checks: none yet. Prolific allows rejecting only after two failed checks in a study of five minutes or more; the site supports them (`attention` on an item)
- [ ] Consent text and privacy notice from the ethics committee into `Lexi/server/src/study/consent.json` (now a draft)
- [ ] Prolific: one study per questionnaire or one study with bonuses; payment per part; the completion codes (`tools/study_web_mode.py --code`)
- [x] Push the local commits *(22 Dec: pushed; the server on Render and the web app on Vercel are live with the site. Nothing changed for participants: the site stays switched off until the two steps below)*
- [ ] **Connect the site, step 1 (postponed by the owner on 22 Dec, until the questionnaires are settled):** publish app version 1.6 at the download address (today a debug build; the signed release build is still open, `FINAL_CHECKS.md` A4). Version 1.5, which is there now, cannot connect with the QR code
- [ ] **Connect the site, step 2 (postponed with step 1):** switch the three experiments to web mode and 21 days: `python tools/study_web_mode.py --on --apply`. Until then a participant who opens `/study` is told the study is not available, and the researcher's page `/study/preview` works
- [ ] Phone checks: `FINAL_CHECKS.md`, section S (after the two steps above)
- [ ] Rewrite `PROLIFIC_RUNBOOK.md` sections 1–7 for the site once payments are settled (section 0 there describes the new flow)
- [ ] Protocol: the questionnaire table and Appendix B generated from the JSON files; the description of the procedure (site, QR code, twice-weekly check-ins)
- [ ] Reminders: how participants learn that a check-in is open (Prolific message, a new Prolific study per check-in, or a notification from the app)

## 5. Proposed on 24 Nov (D32), not yet decided

- [ ] Manipulation check in the end questionnaire (did Lexi contact you first; did her messages refer to what you told her)
- [ ] Record the Android notification permission (a participant who refused it receives nothing and the log still says sent)
- [ ] Restart the scheduler automatically if it stops
- [ ] Blinding: make the code repository private and host the app file at a neutral address before launch
- [ ] A daily health check script (planned against sent, failures, conversations not yet in the memory)
- [ ] Demo experiment switched off during the study; spending limit and balance at the language-model provider; a rehearsal with two accounts due in the same minute

## 6. Prolific, database, release

- [ ] Ask Prolific support in writing about installing the app from our own link
- [ ] Registration says "choose a nickname, not your real name"; the join page no longer says "fully anonymous"; privacy notice
- [ ] Rewrite `PROLIFIC_RUNBOOK.md` once the new questionnaire flow is designed (it describes the old two-study flow)
- [ ] Completion codes in the three experiments; signed release build of the app (owner chooses the keystore password)
- [ ] Database tier and backups, a few days before the pilot (`DATABASE_DECISION.md`)
- [ ] Delete all test data before launch (accounts Itai, George, Try and their join records)

## 7. Questionnaire wording

- [ ] With library access: the item table of Hong & Faedda (1996) and the number of scale points in Dillard & Shen (2005)
- [ ] For Guy: threat to freedom on 5 or 7 points; who the "watcher" is in the surveillance items
- [ ] **TODO, interaction quality (D35):** six items (the article of Laban et al. 2024) or seven (its study materials, which we use)? Ask Guy
- [ ] **TODO, interaction quality (D35):** verify the wording and the citation against Berry & Hansen (2000), and Croes & Antheunis (2021) through which it was taken; `FINAL_CHECKS.md` E5b
- [x] The User Engagement Scale is removed from the end questionnaire (23 Dec, D35): 41 questions for 53. Not pushed yet, so the deployed site still shows the old version
- [x] General privacy concern (Malhotra et al., 2004) is asked at baseline only, as the covariate for perceived surveillance (24 Dec, D36): the end questionnaire has 38 questions for 41. Not pushed yet, so the deployed site still shows the old version
- [x] After D36: the protocol's privacy construct, H3 and privacy measure are reworded to perceived surveillance (24 Dec); "cognitive privacy" is no longer claimed, and Contextual Integrity is kept as the motivation only
- [ ] After D36, to decide with Guy: whether to add the intrusiveness scale of Li, Edwards & Lee (2002) for the two proactive groups (marked as open in the protocol); the wording of H4, which now stands on its own
- [ ] **Stored forms in the live database are behind the definitions.** `tools/setup_study.py` only creates missing documents and never changes an existing form, so a re-run does not help. (a) After every conversation: the fourth question is still like / dislike; since 27 Dec (D37) it is "I liked the way this conversation started." on the 1–7 scale. This form is shown in the app in every mode, so it must be updated before the pilot (by hand in the dashboard's form editor, or with a small update script; either writes to the live database and needs the owner's go-ahead). (b) End of study: still has the 12 engagement questions (D35), the three privacy-concern questions (D36) and "14 days"; it stops mattering once the experiments use the study site
- [ ] Twelve stored after-conversation answers of three test accounts hold "like" / "dislike" in `start_liked`; remove the test accounts' data before the pilot or exclude them in the analysis
- [ ] After D35: the IsraHCI paper as submitted on 7 Dec lists the engagement scale among the measures; correct it in the camera-ready version
- [ ] After D35, to decide: which engagement measure enters H5 (loneliness); whether the number of stored personal events is counted per conversation, so that it does not rise simply with the number of conversations; where mind perception and warmth belong (they sit under agency and reactance)

## 8. Outside the code

- [ ] Ethics approval and the approved consent text (Guy is handling the application)
- [ ] Supervisors' confirmation of the questionnaires, the payment and the analysis plan
