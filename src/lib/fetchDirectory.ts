import { apiV1Url } from './backendUrl';

export async function fetchDirectory<T>(resource: 'customers' | 'products', timeout = 30000): Promise<T[]> {
  const result: T[] = [];
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const response = await fetch(apiV1Url(`/${resource}?page=${page}&limit=100`), {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) throw new Error(`Unable to load ${resource} (HTTP ${response.status})`);
    const body = await response.json();
    const rows = [body?.data?.[resource], body?.data?.items, body?.data, body?.[resource], body?.items, body]
      .find(Array.isArray);
    if (!rows) throw new Error(`Unexpected ${resource} response`);
    result.push(...rows);
    if (!rows.length) break;
    if (page === 1) pages = Number(body?.data?.pagination?.pages ?? body?.totalPages ?? 1);
  }
  return result;
}
