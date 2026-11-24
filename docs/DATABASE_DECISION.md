# Database: the decision to take before launch

Written 24 Nov 2026. Atlas facts were read on MongoDB's own pages that day (links at the end).
Decide a few days before the pilot, not on launch day: changing the tier needs downtime.

## Where we are

- All study data (accounts, questionnaires, conversations, memory, notification logs, the
  randomisation log) is in one MongoDB Atlas cluster.
- Size today: 1.2 MB. Sixty participants for 14 days will stay far below any limit.
- The cluster answers like a shared-tier cluster, most likely **Free (M0)**. Claude cannot read the
  tier (Atlas access for AI clients is switched off); the owner reads it on the cluster card in Atlas.
- The Free tier has **no backups**, apart from a preview feature that is not available to everyone.
  One wrong delete, or a cluster problem, and the study data is gone.

## The options

| | Free + daily export | Flex | Dedicated (M10) |
|---|---|---|---|
| Cost | $0 | $8 a month at our load (up to $30) | from about $57 a month, backup billed extra |
| Backups | none from Atlas; a script copies everything to the owner's computer once a day | automatic, daily, the last 8 kept, cannot be switched off | every 6 hours and daily, weekly, monthly; restore to a point in time as an extra |
| Worst-case loss | everything since the last export; depends on running the script | up to one day | up to six hours |
| Effort | Claude writes the script (uses `mongodump`, which works on the Free tier); someone runs it every day | upgrade once, restart the server | upgrade once, restart the server |
| Limits | 100 operations a second, 512 MB | 500 operations a second, 5 GB | none that matter here |

## Recommendation

**Flex for the two months around data collection, plus one export at the end of every week.**
About $16 in total. It gives a daily backup that does not depend on anyone remembering, and the
weekly export gives a copy outside Atlas. The dedicated tier buys nothing this study needs.

## How to do it (owner, in Atlas)

1. On the cluster: **Edit configuration → Flex**. Atlas shows the downtime before you confirm.
   Do it at least three days before the pilot, at a time when nobody is using the app.
2. Copy the connection string again from Atlas. If it changed, update `MONGODB_URL` on Render.
3. Restart the server on Render (MongoDB requires applications to be restarted after the upgrade).
4. Tell Claude. Claude then checks: the server and the scheduler are connected, the document counts
   are the same as before, a test conversation is stored and summarised, and the next night is planned.
5. Two days later, open the cluster's **Backup** tab and see that daily snapshots exist.

Before step 1 Claude takes one full export, so that the upgrade itself cannot lose anything.

## Also to decide

- **Who can delete.** The repository contains an old clean-up script (`Lexi/server/clean_db.ts`,
  not tracked). It must not be run during the study.
- **After the study.** Export everything, verify the export opens, then decide how long the cluster
  stays (the ethics application states the retention period).

## Not confirmed

- Whether the connection string changes on the upgrade (hence step 2).
- One MongoDB page says Flex snapshots cannot be restored into a Flex cluster. Snapshots can be
  downloaded in any case; check the restore options in the Backup tab at step 5.

## Sources

- Free tier limits: https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/
- Flex cost and limits: https://www.mongodb.com/docs/atlas/billing/atlas-flex-costs/ ,
  https://www.mongodb.com/docs/atlas/reference/flex-limitations/
- Flex backups: https://www.mongodb.com/docs/atlas/backup/cloud-backup/flex-cluster-backup/
- Upgrading: https://www.mongodb.com/docs/atlas/scale-cluster/
- Pricing: https://www.mongodb.com/pricing
