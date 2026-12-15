// Worker entry. workerd accepts only handlers as exports here; the logic lives in handler.mjs.
import { handleReport, sweep, reply } from './handler.mjs';

export default {
  async fetch(request, env) {
    try {
      return await handleReport(request, env);
    } catch {
      return reply(500, { ok: false, code: 'server_error' });
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(sweep(env));
  },
};
