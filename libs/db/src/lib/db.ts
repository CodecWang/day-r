export const libraryTimeZone = new Intl.DateTimeFormat('en', {
  timeZone: process.env['LIBRARY_TIME_ZONE'] ?? 'Asia/Shanghai',
}).resolvedOptions().timeZone;

export function utcDatabaseUrl(connection: string) {
  const url = new URL(connection);
  url.searchParams.set('timezone', '+00:00');
  return url.toString();
}

export function db(): string {
  return 'db';
}
