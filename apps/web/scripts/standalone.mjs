import { getApiOrigin, getWebPort } from '../src/lib/server-config.mjs';

getApiOrigin();
process.env.PORT = String(getWebPort());
process.env.HOSTNAME = '0.0.0.0';
await import('../server.js');
