/**
 * Who is answering on the study site (docs/QUESTIONNAIRE_SITE_PLAN.md, section 4).
 *
 * A participant is identified by their Prolific id. The first request with a valid id gets a signed
 * token for it; every later request sends the token in the Authorization header. The site never asks
 * for a password. (A header and not a cookie: the pages and the server are on different sites, and
 * several browsers refuse cookies across sites.)
 *
 * A study token is not a login: it carries no account id, so it opens nothing but the study pages.
 */
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

const PROLIFIC_ID_PATTERN = /^[a-f0-9]{24}$/;
const VALID_FOR = '60d';

export const signStudySession = (pid: string): string =>
    jwt.sign({ pid, use: 'study' }, process.env.JWT_SECRET_KEY, { expiresIn: VALID_FOR });

/** The Prolific id of a valid study token, or null. */
export const readStudySession = (token: unknown): string | null => {
    if (typeof token !== 'string' || !token) return null;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY) as jwt.JwtPayload;
        return decoded?.use === 'study' && typeof decoded.pid === 'string' && PROLIFIC_ID_PATTERN.test(decoded.pid)
            ? decoded.pid
            : null;
    } catch (error) {
        return null;
    }
};

/** Requires a study token; the participant's Prolific id is then `res.locals.pid`. */
export const requireParticipant = (req: Request, res: Response, next: NextFunction): void => {
    const header = String(req.headers.authorization || '');
    const pid = readStudySession(header.startsWith('Bearer ') ? header.slice(7) : '');
    if (!pid) {
        res.status(401).json({ error: 'no_session' });
        return;
    }
    res.locals.pid = pid;
    next();
};
