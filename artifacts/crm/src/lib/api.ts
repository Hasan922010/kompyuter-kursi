export async function apiJson<T = unknown>(
  url: string,
  options: Omit<RequestInit, "body"> & { body?: unknown } = {},
): Promise<T> {
  const { body, headers: headersInit, ...rest } = options;
  const headers = new Headers(headersInit);
  let serializedBody: BodyInit | undefined;

  if (body instanceof FormData) {
    serializedBody = body;
  } else if (body !== undefined) {
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    serializedBody = typeof body === "string" ? body : JSON.stringify(body);
  }

  const res = await fetch(url, { credentials: "include", ...rest, headers, body: serializedBody });
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new Error(errBody?.error || `HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
