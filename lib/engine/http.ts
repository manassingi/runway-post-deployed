const UA = "PostDeployed/1.0 (+https://post-deployed.vercel.app)";

export async function get(
  url: string,
  init: RequestInit & { timeout?: number } = {},
): Promise<Response> {
  const { timeout = 10_000, ...rest } = init;
  return fetch(url, {
    ...rest,
    headers: { "user-agent": UA, ...(rest.headers as Record<string, string>) },
    signal: AbortSignal.timeout(timeout),
    cache: "no-store",
  });
}

export async function getJson<T>(url: string, init: RequestInit & { timeout?: number } = {}): Promise<T | null> {
  try {
    const res = await get(url, init);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getText(url: string, maxBytes = 4_000_000, timeout = 10_000): Promise<string | null> {
  try {
    const res = await get(url, { timeout });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > maxBytes ? text.slice(0, maxBytes) : text;
  } catch {
    return null;
  }
}

/** Run tasks with a concurrency cap. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

export const daysUntil = (iso: string, from = Date.now()) =>
  Math.floor((new Date(iso).getTime() - from) / 86_400_000);
