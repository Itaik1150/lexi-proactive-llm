/**
 * A stand-alone copy of the study site's server for looking at the pages on your own computer:
 *
 *     npm run study:demo        (in Lexi/server; then start the web client as usual)
 *
 * It uses the real questionnaire files and the real rules, but an in-memory database: nothing is
 * read from or written to the study's database, and everything is gone when it stops. Whoever opens
 * the web client is treated as a researcher, so /study/preview needs no login.
 *
 * To walk through the site as a participant, open
 *     http://localhost:3000/study?PROLIFIC_PID=aaaaaaaaaaaaaaaaaaaaaaaa      (any 24 letters a-f and digits)
 * Helpers, opened in the browser:
 *     http://localhost:5000/demo/arm/reactive     new participants get a condition without notifications
 *     http://localhost:5000/demo/arm/proactive    new participants get a condition with notifications (default)
 *     http://localhost:5000/demo/pair/<code>      what the app does when it opens with the one-time code
 *     http://localhost:5000/demo/day/4            jumps to study day 4 and adds two notifications to ask about
 *     http://localhost:5000/demo/signout          back to the researcher (after the app page signed in as a participant)
 * This file is never part of the deployed server.
 */
import bodyParser from 'body-parser';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createStudyRouter } from '../study/studyRouter';
import { Arm, createStudySiteService } from '../study/studySite.service';
import { makeDb } from './fakeDb';

process.env.JWT_SECRET_KEY = process.env.JWT_SECRET_KEY || 'demo-only';

const DAY_MS = 24 * 60 * 60 * 1000;
const CODES = {
    baseline: 'DEMO-START',
    checkin1: 'DEMO-C1',
    checkin2: 'DEMO-C2',
    checkin3: 'DEMO-C3',
    checkin4: 'DEMO-C4',
    checkin5: 'DEMO-C5',
    end: 'DEMO-END',
};
const ARMS: Record<string, Arm> = {
    reactive: { id: '1'.repeat(24), notifications: false, codes: CODES },
    proactive: { id: '2'.repeat(24), notifications: true, codes: CODES },
};

const { db, cols } = makeDb(['users', 'prolific_joins', 'study_responses', 'study_pairings', 'proactive_logs']);
const started = Date.now();
let day = 1;
let arm = 'proactive';
let accounts = 0;
const now = () => new Date(Date.now() + (day - 1) * DAY_MS);

const service = createStudySiteService({
    getDb: () => db,
    listArms: async () => [ARMS[arm]],
    getArm: async (id) => Object.values(ARMS).find((a) => a.id === id) || null,
    createAccount: async (experimentId, details, prolific) => {
        if (cols.users.docs.some((u) => u.username === details.nickname))
            throw Object.assign(new Error('duplicate'), { code: 11000 });
        const _id = `demo-user-${++accounts}`;
        cols.users.docs.push({
            _id,
            experimentId,
            username: details.nickname,
            createdAt: new Date(started),
            prolific,
        });
        return _id;
    },
    toUserId: (id) => id,
    now,
});

const app = express();
app.use(bodyParser.json());
app.use(cors({ origin: ['http://localhost:3000', 'http://127.0.0.1:3000'], credentials: true }));
app.use(cookieParser());

// Whoever opens the client is a researcher here, so the preview needs no login. After the app page
// (/pair/<code>) signed in, the browser is that participant, as the app would be.
const signedInParticipant = (req: express.Request) => {
    try {
        const decoded = jwt.verify(req.cookies?.token, process.env.JWT_SECRET_KEY) as jwt.JwtPayload;
        return cols.users.docs.find((u) => String(u._id) === String(decoded.id)) || null;
    } catch (error) {
        return null;
    }
};
app.get('/users/user', (req, res) => {
    const user = signedInParticipant(req);
    if (!user) return res.json({ _id: 'demo-researcher', username: 'researcher', isAdmin: true });
    return res.json({
        _id: user._id,
        username: user.username,
        experimentId: user.experimentId,
        isAdmin: false,
        numberOfConversations: 0,
    });
});
app.get('/demo/signout', (req, res) =>
    res.clearCookie('token').send('Signed out: this browser is the researcher again.'),
);
// The few answers the app asks for on its way into a chat (there is no chat in this demo).
app.get('/experiments/:id/content', (req, res) => res.json({ content: {}, isActive: true, studySite: true }));
app.get('/conversations/current', (req, res) => res.json({ conversationId: null }));
app.get('/users/study-status', (req, res) => res.json(null));
app.use(
    '/study',
    createStudyRouter(service, (req, res, next) => next()),
);

// A start page, so that opening the demo server itself is not a dead end.
app.get('/', (req, res) => {
    const link = (href: string, text: string) => `<li><a href="${href}">${text}</a></li>`;
    res.send(
        `<body style="font-family: sans-serif; max-width: 640px; margin: 40px auto; line-height: 1.6">
        <h2>Study site demo</h2>
        <p>Nothing here is saved: the data lives in memory and is gone when the demo stops.</p>
        <ul>
        ${link(
            'http://localhost:3000/study/preview',
            'Researcher: every questionnaire, the schedule, participants',
        )}
        ${link(
            'http://localhost:3000/study?PROLIFIC_PID=aaaaaaaaaaaaaaaaaaaaaaaa',
            'Participant: start with a made-up Prolific ID',
        )}
        ${link('/demo/day/4', 'Jump to study day 4 (opens check-in 1 and adds two notifications)')}
        ${link('/demo/arm/reactive', 'New participants: a condition without notifications')}
        ${link('/demo/arm/proactive', 'New participants: a condition with notifications')}
        ${link('/demo/signout', 'Be the researcher again (after connecting the app as a participant)')}
        </ul>
        <p>To act as the app: copy the 8-character code from the "get Lexi on your phone" page and open
        <code>http://localhost:5000/demo/pair/&lt;code&gt;</code>.</p></body>`,
    );
});

app.get('/demo/arm/:name', (req, res) => {
    if (!ARMS[req.params.name]) return res.status(404).send('Use "reactive" or "proactive".');
    arm = req.params.name;
    res.send(`New participants now get the ${arm} condition.`);
});

app.get('/demo/pair/:code', async (req, res) => {
    try {
        await service.exchangePairing(req.params.code);
        res.send('The app is now connected for this participant. Go back to the study page.');
    } catch (error) {
        res.status(400).send('This code is not valid (used, expired, or mistyped).');
    }
});

app.get('/demo/day/:day', (req, res) => {
    day = Math.max(1, Number(req.params.day) || 1);
    const at = (hoursAgo: number) => new Date(now().getTime() - hoursAgo * 60 * 60 * 1000);
    for (const user of cols.users.docs) {
        const name = user.username;
        cols.proactive_logs.docs.push(
            {
                user_id: user._id,
                status: 'sent',
                attempt_id: `demo-${day}-a-${user._id}`,
                timestamp: at(30),
                generated_message: `Hi ${name}, how did the interview go?`,
                tapped_at: at(29.8),
                first_reply_at: at(29.7),
            },
            {
                user_id: user._id,
                status: 'sent',
                attempt_id: `demo-${day}-b-${user._id}`,
                timestamp: at(20),
                generated_message: `Hi ${name}, how is your day going?`,
            },
        );
    }
    res.send(`It is now study day ${day} for everyone. Two notifications were added for each participant.`);
});

const PORT = Number(process.env.PORT) || 5000;
app.listen(PORT, () => {
    console.log(`Study site demo (in-memory, nothing is saved) on http://localhost:${PORT}`);
    console.log('Preview:      http://localhost:3000/study/preview');
    console.log('Participant:  http://localhost:3000/study?PROLIFIC_PID=aaaaaaaaaaaaaaaaaaaaaaaa');
});
