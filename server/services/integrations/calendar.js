'use strict';
/**
 * Calendar integration boundary (Google Calendar / Apple Calendar).
 *
 * NOT IMPLEMENTED YET — this module defines the interface the rest of the app already calls, so a provider can
 * be added without touching the recommendation engine. Until a provider is configured AND the user explicitly
 * connects it (OAuth consent, stored in calendar_integrations), every call returns "no data" and the app relies on
 * manually configured availability.
 *
 * To add Google: register an OAuth client, set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, implement connect()
 * (authorization-code flow, scope calendar.freebusy) and getBusyBlocks() using the FreeBusy API, and store the
 * refresh token encrypted in calendar_integrations.encrypted_refresh_token.
 * Apple Calendar has no public REST API; the usual route is CalDAV with an app-specific password.
 */

const providers = {
  google: { label: 'Google Calendar', configured: () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) },
  apple: { label: 'Apple Calendar (CalDAV)', configured: () => false },
};

function status() {
  return Object.entries(providers).map(([id, p]) => ({
    id,
    label: p.label,
    available: p.configured(),
    connected: false,
    note: p.configured()
      ? 'Ready to connect once the integration is implemented.'
      : 'Not set up on this server yet. Your manual availability is used instead.',
  }));
}

/** Busy time ranges from connected calendars. Returns [] until a provider is implemented and connected. */
async function getBusyBlocks(_userId, _from, _to) {
  return [];
}

module.exports = { status, getBusyBlocks };
