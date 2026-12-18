// Thin async transport layer over apiFetch — one function per lifecycle v1 call.
// Single definition of each request, consumed by the Phase 1 verbs (src/cli.mjs)
// and the `ship` orchestrator (Plan 02). No console, no exit codes, no arg
// parsing: ops only wrap apiFetch and let its throw (err.status/err.envelope on
// non-2xx) propagate to the caller.
//
// Every op takes a trailing `env` (active profile name) forwarded to apiFetch as
// its 5th argument so the request uses the SELECTED profile's token (WR-01). The
// caller resolves env once via activeProfileName(flags.env) and threads it here.
import { apiFetch } from './api.mjs';

/** Path of an app-scoped v1 endpoint: the app reference (slug or id), encoded, then the suffix. */
export function appPath(reference, suffix = '') {
  return `/api/v1/apps/${encodeURIComponent(String(reference))}${suffix}`;
}

/** Unwrap a v1 `{ data: ... }` envelope to its payload; pass through anything else. */
export function unwrap(payload) {
  return payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload;
}

// POST /api/v1/apps -> 201 { data: AppResource }
export async function createApp(apiBase, { name, base_url, prep_mode, owner_authorized, accepted_tos }, env) {
  const body = { name, base_url };
  if (prep_mode) body.prep_mode = prep_mode;
  if (owner_authorized) body.owner_authorized = true;
  if (accepted_tos) body.accepted_tos = true;
  return unwrap(await apiFetch(apiBase, 'POST', '/api/v1/apps', body, env));
}

// POST /api/v1/apps/{id}/start -> 200 { data: AppResource + decision + install }.
// The body carries only the answers present; the server computes the next decision.
const START_KEYS = ['fix', 'phone', 'iphone_start', 'iphone_install', 'appo_help', 'install_only', 'owner_authorized', 'accepted_tos'];
export async function startApp(apiBase, id, answers, env) {
  const body = {};
  for (const key of START_KEYS) {
    if (answers?.[key] !== undefined && answers[key] !== null) body[key] = answers[key];
  }
  return unwrap(await apiFetch(apiBase, 'POST', appPath(id, '/start'), body, env));
}

// GET /api/v1/apps/{id} -> 200 { data: AppResource }
export async function getApp(apiBase, id, env) {
  return unwrap(await apiFetch(apiBase, 'GET', appPath(id), null, env));
}

// POST /api/v1/apps/{id}/site/check -> 200 { site: {...} | null, message? }
export async function checkSite(apiBase, id, env) {
  return apiFetch(apiBase, 'POST', appPath(id, '/site/check'), null, env);
}

// GET /api/v1/apps -> 200 { data: AppResource[], links, meta } (paginated, 15 per page).
// Follows the paginator until the last page so callers see every app.
export async function listApps(apiBase, env) {
  return (await listAppsWithRecovery(apiBase, env)).apps;
}

// Same as listApps, plus meta.app_recovery of the first page: apps of an earlier
// account with the same email, waiting for the user's decision on the dashboard
// ({ apps, expires_at, decide_url, message }), or null.
export async function listAppsWithRecovery(apiBase, env) {
  const apps = [];
  let appRecovery = null;
  for (let page = 1; ; page++) {
    const path = page === 1 ? '/api/v1/apps' : `/api/v1/apps?page=${page}`;
    const payload = await apiFetch(apiBase, 'GET', path, null, env);
    if (page === 1) appRecovery = payload?.meta?.app_recovery ?? null;
    const items = unwrap(payload);
    if (Array.isArray(items)) apps.push(...items);
    const lastPage = payload?.meta?.last_page;
    const hasNext = typeof lastPage === 'number' ? page < lastPage : Boolean(payload?.links?.next);
    if (!hasNext || !Array.isArray(items) || items.length === 0) break;
  }
  return { apps, appRecovery };
}

// GET /api/v1/apps/{id}/builds/{buildId} -> 200 { data: AppBuildResource }
export async function getBuild(apiBase, id, buildId, env) {
  return unwrap(await apiFetch(apiBase, 'GET', appPath(id, `/builds/${encodeURIComponent(String(buildId))}`), null, env));
}

// POST /api/v1/apps/{id}/publish -> 200 {data: {demo_account}}. Resolving == success. Do NOT unwrap.
export async function publishApp(apiBase, id, app_stores, env) {
  return apiFetch(apiBase, 'POST', appPath(id, '/publish'), { app_stores }, env);
}

// GET /api/v1/apps/{id}/install -> 200 { install }
// Flat object (no {data:} envelope) — unwrap is a harmless no-op here.
export async function getInstall(apiBase, id, env) {
  return unwrap(await apiFetch(apiBase, 'GET', appPath(id, '/install'), null, env));
}

// POST /api/v1/apps/{id}/icon -> 200 { icon_url } (flat, NOT a {data:} envelope).
// 422 { message, errors: { icon_url: [...] } } on SSRF/validation reject (apiFetch throws).
// Do NOT unwrap — the body is flat. Read res.icon_url at the call site.
export async function setIcon(apiBase, id, icon_url, env) {
  return apiFetch(apiBase, 'POST', appPath(id, '/icon'), { icon_url }, env);
}

// PATCH /api/v1/apps/{id}/permissions -> 200 { permissions } (flat, NOT a {data:} envelope).
// Partial merge: only the supplied keys change; every other toggle and all messages
// are preserved server-side. `permissions` is a subset of
// { tracking, camera, microphone, nfc } to booleans. An unknown key -> 422 (apiFetch throws).
// Do NOT unwrap — the body is flat. Read res.permissions at the call site.
export async function setPermissions(apiBase, id, permissions, env) {
  return apiFetch(apiBase, 'PATCH', appPath(id, '/permissions'), permissions, env);
}

// GET /api/v1/apps/{id}/adaptation-brief -> 200 flat body (site findings, web view contract, policy).
// Do NOT unwrap — the body is flat.
export async function getAdaptationBrief(apiBase, id, env) {
  return apiFetch(apiBase, 'GET', appPath(id, '/adaptation-brief'), null, env);
}

// DELETE /api/v1/apps/{id}[?confirm=1] -> 200 flat body: dry run { will, confirm_required, note }
// or { deleted, message }; 422 prerequisite_failed when published or subscribed (apiFetch throws).
// Do NOT unwrap — the body is flat. Without confirm no query string is sent.
export async function removeApp(apiBase, id, { confirm }, env) {
  const query = confirm ? '?confirm=1' : '';
  return apiFetch(apiBase, 'DELETE', appPath(id, query), null, env);
}

// PATCH /api/v1/apps/{id}/appearance -> 200 flat body. Body: { injected_css?, injected_javascript?, preset?, confirm? }.
// Do NOT unwrap — the body is flat.
export async function customizeAppearance(apiBase, id, body, env) {
  return apiFetch(apiBase, 'PATCH', appPath(id, '/appearance'), body, env);
}

// POST /api/v1/apps/{id}/builds/testflight -> 202 { data: AppBuildResource }; 409 conflict (apiFetch throws).
export async function requestTestFlightBuild(apiBase, id, env) {
  return unwrap(await apiFetch(apiBase, 'POST', appPath(id, '/builds/testflight'), null, env));
}
