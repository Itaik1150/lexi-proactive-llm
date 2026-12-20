import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { prolificService, readExperimentList, readProlificParams } from '../services/prolific.service';
import { getClientIp, ipKey } from '../utils/clientIp';

export const APK_DOWNLOAD_URL =
    process.env.APK_DOWNLOAD_URL ||
    'https://github.com/Itaik1150/Master-Thesis-2026-2027-CodeBase/releases/download/v1.0-generic/app-debug.apk';

const FRONTEND_BASE_URL =
    process.env.FRONTEND_URL || 'https://master-thesis-2026-2027-code-base.vercel.app';

// Experiment ids are 24-character hex ObjectIds. Anything else is rejected before it reaches HTML or the database.
const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

const escapeHtml = (value: string): string =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const experimentExists = async (experimentId: string): Promise<boolean> => {
    if (!OBJECT_ID_PATTERN.test(experimentId)) return false;
    const found = await mongoose.connection.db
        .collection('experiments')
        .findOne({ _id: new mongoose.Types.ObjectId(experimentId) }, { projection: { _id: 1 } });
    return !!found;
};

const sendInvalidLink = (res: Response): void => {
    res.status(404).type('text/plain').send('This invitation link is not valid. Please ask the researcher for a new one.');
};

// Package name of the participant app; the intent link below opens exactly this app.
const ANDROID_PACKAGE = 'com.example.lexiparticipant';

// Minimal mobile-first landing page returned as raw HTML.
export const buildLandingPage = (experimentId: string): string => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Join Lexi Experiment</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #f0f4f8;
      display: flex; justify-content: center; align-items: center;
      min-height: 100vh; padding: 24px;
    }
    .card {
      background: #fff;
      border-radius: 16px;
      box-shadow: 0 4px 24px rgba(0,0,0,0.10);
      padding: 40px 32px;
      max-width: 420px;
      width: 100%;
      text-align: center;
    }
    .logo { font-size: 2.4rem; font-weight: 700; color: #1a73e8; margin-bottom: 8px; }
    .subtitle { color: #555; font-size: 0.95rem; margin-bottom: 32px; line-height: 1.5; }
    .btn {
      display: inline-block;
      background: #1a73e8;
      color: #fff;
      font-size: 1.05rem;
      font-weight: 600;
      padding: 14px 32px;
      border-radius: 50px;
      text-decoration: none;
      transition: background 0.2s;
    }
    .btn:hover { background: #1558b0; }
    .note { color: #888; font-size: 0.82rem; margin-top: 20px; line-height: 1.5; }
    .steps { text-align: left; margin: 24px 0 8px; color: #444; font-size: 0.9rem; line-height: 2; }
    .btn.secondary { background: #fff; color: #1a73e8; border: 2px solid #1a73e8; margin-top: 12px; }
    .small { font-size: 0.8rem; color: #666; margin-top: 10px; }
    .small a { color: #1a73e8; }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">Lexi</div>
    <p class="subtitle">
      You have been invited to participate in an academic research study
      at <strong>Ben-Gurion University of the Negev (BGU)</strong>.
    </p>
    <a class="btn" href="/join/${escapeHtml(experimentId)}/download">
      Download &amp; Join
    </a>
    <div class="steps">
      <strong>How to join:</strong><br/>
      1. Tap <em>Download &amp; Join</em> and open the downloaded file to install Lexi.<br/>
      2. If prompted, allow installation from unknown sources.<br/>
      3. When the installation finishes tap <em>Done</em>, come back to this page and tap <em>Open Lexi</em>.
    </div>
    <a class="btn secondary"
       href="intent://join/${escapeHtml(experimentId)}#Intent;scheme=lexi;package=${ANDROID_PACKAGE};end">
      Open Lexi
    </a>
    <p class="small">
      Button does nothing? <a href="lexi://join/${escapeHtml(experimentId)}">Tap here</a>.
      If you opened Lexi straight from the installer, it will try to find your study by itself and ask you to confirm.
    </p>
    <p class="note">
      The app requires Android 8.0 or above.<br/>
      All interactions are fully anonymous.
    </p>
  </div>
</body>
</html>`;

const prolificQuery = (p: { pid: string; studyId?: string; sessionId?: string }): string =>
    [
        `PROLIFIC_PID=${p.pid}`,
        p.studyId ? `STUDY_ID=${p.studyId}` : '',
        p.sessionId ? `SESSION_ID=${p.sessionId}` : '',
    ]
        .filter(Boolean)
        .join('&');

class JoinController {
    // GET /join/:experimentId  →  serve landing page HTML
    landingPage = async (req: Request, res: Response): Promise<void> => {
        const { experimentId } = req.params;
        try {
            if (!(await experimentExists(experimentId))) {
                sendInvalidLink(res);
                return;
            }
        } catch (err) {
            console.error('[join] experiment lookup failed:', err);
            res.status(500).type('text/plain').send('Something went wrong. Please try again.');
            return;
        }
        // Prolific participant: remember who opened the link (and from which address), so that the
        // account they register in the app can be linked to their Prolific id. A participant who was
        // already assigned to another experiment is sent back to it: nobody changes condition.
        const prolific = readProlificParams(req.query as Record<string, unknown>);
        if (prolific) {
            try {
                const assigned = await prolificService.assignedExperiment(prolific.pid);
                if (assigned && assigned !== experimentId.toLowerCase()) {
                    res.redirect(`/join/${assigned}?${prolificQuery(prolific)}`);
                    return;
                }
                await prolificService.recordJoin(prolific, experimentId.toLowerCase(), getClientIp(req));
            } catch (err) {
                console.error('[join] could not record the Prolific join:', err);
            }
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(200).send(buildLandingPage(experimentId));
    };

    // GET /join/study?e=<id1>,<id2>,<id3>&PROLIFIC_PID=...  →  balanced random assignment, then the landing page
    randomStudyLink = async (req: Request, res: Response): Promise<void> => {
        try {
            const listed = readExperimentList(req.query.e);
            const experimentIds: string[] = [];
            for (const id of listed) if (await experimentExists(id)) experimentIds.push(id);
            if (experimentIds.length < 2) {
                sendInvalidLink(res);
                return;
            }
            const prolific = readProlificParams(req.query as Record<string, unknown>);
            const already = prolific ? await prolificService.assignedExperiment(prolific.pid) : null;
            const chosen =
                already && experimentIds.includes(already) ? already : await prolificService.chooseExperiment(experimentIds);
            if (prolific) await prolificService.recordJoin(prolific, chosen, getClientIp(req));
            res.redirect(`/join/${chosen}${prolific ? `?${prolificQuery(prolific)}` : ''}`);
        } catch (err) {
            console.error('[join] random assignment failed:', err);
            res.status(500).type('text/plain').send('Something went wrong. Please try again.');
        }
    };

    // GET /join/:experimentId/download  →  log IP + redirect to APK
    downloadApk = async (req: Request, res: Response): Promise<void> => {
        const { experimentId } = req.params;
        const ip = getClientIp(req);

        try {
            if (!(await experimentExists(experimentId))) {
                sendInvalidLink(res);
                return;
            }
            const db = mongoose.connection.db;
            await db.collection('apk_sessions').insertOne({
                ip,
                ipKey: ipKey(ip),
                experimentId,
                timestamp: new Date(),
                matched: false,
            });
            console.log(`[join/download] logged session for experiment ${experimentId}`);
        } catch (err) {
            console.error('[join] Failed to log apk_session:', err);
        }

        res.redirect(APK_DOWNLOAD_URL);
    };
}

export const joinController = new JoinController();
