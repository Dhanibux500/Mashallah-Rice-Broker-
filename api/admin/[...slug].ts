import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAdminApiRequest } from '../../lib/adminSecurity';

export default async function handler(
  req: IncomingMessage & { query?: Record<string, string | string[]>; body?: unknown },
  res: ServerResponse
) {
  let actionPath = '';
  const slug = req.query?.slug;
  if (Array.isArray(slug)) {
    actionPath = slug.join('/');
  } else if (typeof slug === 'string') {
    actionPath = slug;
  } else if (req.url) {
    const cleanUrl = req.url.split('?')[0];
    actionPath = cleanUrl.replace(/^\/api\/admin\/?/, '');
  }

  await handleAdminApiRequest(req, res, actionPath);
}
