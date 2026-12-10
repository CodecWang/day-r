/**
 * @param {string | undefined} value
 * @param {string} name
 * @param {number} fallback
 */
function readPort(value, name, fallback) {
  const port = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer between 1 and 65535`);
  }
  return port;
}

/** @param {NodeJS.ProcessEnv} [env] */
export function getWebPort(env = process.env) {
  return readPort(env.WEB_PORT, 'WEB_PORT', 1224);
}

/** @param {NodeJS.ProcessEnv} [env] */
export function getApiOrigin(env = process.env) {
  if (env.API_ORIGIN !== undefined) {
    const url = new URL(env.API_ORIGIN);
    if (!['http:', 'https:'].includes(url.protocol) || url.search || url.hash) {
      throw new Error('API_ORIGIN must be an HTTP(S) URL without a query or fragment');
    }
    return url.href.replace(/\/$/, '');
  }
  return `http://127.0.0.1:${readPort(env.API_PORT, 'API_PORT', 1225)}`;
}
