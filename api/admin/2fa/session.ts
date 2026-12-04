import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAdminApiRequest } from '../../../lib/adminSecurity';

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  await handleAdminApiRequest(req, res, '2fa/session');
}
