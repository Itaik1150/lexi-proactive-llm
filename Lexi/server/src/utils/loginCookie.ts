import { CookieOptions } from 'express';

const isProduction = process.env.NODE_ENV === 'production';

/** How the login cookie is set, wherever a participant or researcher is signed in. */
export const loginCookieConfig: CookieOptions = {
    httpOnly: true,
    sameSite: isProduction ? 'none' : 'lax',
    secure: isProduction,
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days — participants should stay logged in throughout the experiment
};
