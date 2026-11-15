import { HttpError } from '../errors.js';

/** Verifies the Supabase access token sent by the browser and sets `req.user`. */
export function requireUser(getSupabase) {
  return async (req, _res, next) => {
    try {
      const header = req.get('authorization') || '';
      const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
      if (!token) throw new HttpError(401, 'Sign in to continue.', 'unauthenticated');
      const { data, error } = await getSupabase().auth.getUser(token);
      if (error || !data?.user) throw new HttpError(401, 'Your session has expired. Sign in again.', 'unauthenticated');
      req.user = data.user;
      next();
    } catch (err) {
      next(err);
    }
  };
}
