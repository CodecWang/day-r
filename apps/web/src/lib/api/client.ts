export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class NetworkError extends Error {}

export const sessionExpiredEvent = 'dayr:session-expired';

let currentLibrary: number | undefined;

export function setRequestLibrary(libraryId?: number) {
  currentLibrary = libraryId;
}

export async function fetchResponse(path: string, init?: RequestInit) {
  const requestLibrary = currentLibrary;
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers: {
      ...(requestLibrary && { 'X-DayR-Library': String(requestLibrary) }),
      ...(init?.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...init?.headers,
      ...(init?.method && init.method.toUpperCase() !== 'GET' ? { 'X-DayR-Request': '1' } : {}),
    },
  }).catch((error: unknown) => {
    if (error instanceof TypeError && !init?.signal?.aborted) {
      throw new NetworkError('Network request failed', { cause: error });
    }
    throw error;
  });

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/') && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(sessionExpiredEvent));
    }
    const body: unknown = await response.json().catch(() => null);
    const details =
      body &&
      typeof body === 'object' &&
      'error' in body &&
      body.error &&
      typeof body.error === 'object'
        ? body.error
        : undefined;
    const message =
      details && 'message' in details && typeof details.message === 'string'
        ? details.message
        : response.statusText;
    const code =
      details && 'code' in details && typeof details.code === 'string' ? details.code : undefined;
    if (
      requestLibrary === currentLibrary &&
      (code === 'LIBRARY_CHANGED' || code === 'MEMBERSHIP_REQUIRED')
    )
      window.location.replace('/photos');
    throw new ApiError(response.status, message || `HTTP ${response.status}`, code);
  }

  return response;
}

export async function request<T>(
  path: string,
  schema: { parse: (value: unknown) => T },
  init?: RequestInit,
): Promise<T> {
  const response = await fetchResponse(path, init);
  return schema.parse(response.status === 204 ? undefined : await response.json());
}

export const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const queryString = (query: object) =>
  new URLSearchParams(
    Object.entries(query)
      .filter(([, value]) => value !== undefined)
      .flatMap(([key, value]) =>
        (Array.isArray(value) ? value : [value]).map((item) => [key, String(item)]),
      ),
  );
