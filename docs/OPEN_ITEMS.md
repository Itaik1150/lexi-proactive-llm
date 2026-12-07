# Open items

Written 7 Dec 2026, while the IsraHCI paper was being finished, so that nothing raised in the last
sessions is forgotten. Details are in `docs/REVIEW.md` (decisions D32–D34), `docs/FINAL_CHECKS.md`,
`docs/PROLIFIC_RUNBOOK.md` and `docs/DATABASE_DECISION.md`. Tick an item when it is done.

## 1. The study is three weeks (decided 7 Dec) — everything except the paper still says 14 days

- [ ] Protocol: duration, "each of the two study weeks", 26 notifications (now up to 40), the power paragraphs, the end questionnaire day
- [ ] Consent text in the app ("for 14 days")
- [ ] Study setting of the three experiments (`durationDays` 14 → 21: decides when the end questionnaire opens) and `tools/setup_study.py`
- [ ] Participation view: counts sessions for weeks 1 and 2 only; needs week 3 and the requirement over three weeks
- [ ] Prolific runbook and final checks that mention day 14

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

- [ ] 2. Questionnaires on a web page reached from Prolific (baseline, twice a week, end), split into pages by instrument; QR code from computer to phone; login and welcome pages removed, a light invitation to chat; no asterisks; owner reviews what each instrument measures and what else to measure
- [ ] 3. Hypotheses as simple questions in the protocol (done in the paper)
- [ ] 4. Like / dislike on every message: switch on and test
- [ ] 5. Sample size set by the budget: say it in the protocol, in yellow
- [ ] 6. Messages appear word by word: switch on and test
- [ ] 7. Possible small bonus per additional message: in the protocol, in yellow
- [ ] 8. Mid-study questionnaires that show the participant their own notifications, with 1–7 scales (bad timing, too personal, irrelevant); what the Reactive group gets
- [ ] 9. Analysis of the data from the trial with friends (owner leads), written up and added to the protocol
- [ ] 10. Full presentation to Guy for sign-off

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
- [ ] For Guy: threat to freedom on 5 or 7 points; the engagement scale's random item order and labelled points; who the "watcher" is in the surveillance items

## 8. Outside the code

- [ ] Ethics approval and the approved consent text (Guy is handling the application)
- [ ] Supervisors' confirmation of the questionnaires, the payment and the analysis plan
