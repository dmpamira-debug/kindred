'use strict';
/**
 * Optional AI conversation assistant boundary.
 *
 * The core app never depends on this. It is only consulted when BOTH:
 *   1. the server has AI_PROVIDER and AI_API_KEY configured, and
 *   2. the user has switched on "AI-assisted suggestions" (user_preferences.ai_consent = 1).
 * Even then, only the minimum context (relationship type + chosen tone) would be sent — never private notes.
 * Not implemented in this version: suggest() returns null, and callers fall back to the rules-based engine.
 */

function isConfigured() {
  return Boolean(process.env.AI_PROVIDER && process.env.AI_API_KEY);
}

function isEnabledFor(prefs) {
  return isConfigured() && Boolean(prefs && prefs.ai_consent);
}

async function suggestStarter(/* { kind, depth } */) {
  return null;
}

module.exports = { isConfigured, isEnabledFor, suggestStarter };
