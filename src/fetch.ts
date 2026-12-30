const TIMEOUT_MS = 30_000;

async function fetchResponse(url: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`GET ${url} failed: ${message}`, { cause: error });
  }
  return response;
}

function ensureOk(url: string, response: Response): void {
  if (!response.ok) {
    throw new Error(
      `GET ${url} failed: ${response.status} ${response.statusText}`,
    );
  }
}

async function readBody<T>(url: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`GET ${url} failed: ${message}`, { cause: error });
  }
}

export async function fetchText(url: string): Promise<string> {
  const response = await fetchResponse(url);
  ensureOk(url, response);
  return readBody(url, () => response.text());
}

export async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetchResponse(url);
  ensureOk(url, response);
  const bytes = await readBody(url, () => response.arrayBuffer());
  return new Uint8Array(bytes);
}

export async function fetchBytesIfPresent(
  url: string,
): Promise<Uint8Array | null> {
  const response = await fetchResponse(url);
  if (response.status === 404) {
    return null;
  }
  ensureOk(url, response);
  const bytes = await readBody(url, () => response.arrayBuffer());
  return new Uint8Array(bytes);
}
