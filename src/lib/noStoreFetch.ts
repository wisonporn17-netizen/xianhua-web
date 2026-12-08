// Next 14 patches global fetch and, in GET-only route handlers, stores responses
// in the persistent Vercel Data Cache (it survives deployments). Supabase reads
// of auth and membership data must always hit the database, otherwise a profile
// cached before payment keeps a paid viewer on the 4-minute preview.
export function noStoreFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const { next: _next, ...rest } = (init || {}) as RequestInit & { next?: unknown }
  return fetch(input, { ...rest, cache: 'no-store' })
}
