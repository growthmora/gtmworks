export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Opt-in (ADR 0052): without SENTRY_DSN nothing of the reporter is imported or called.
    const { startErrorReporting } = await import('./lib/error-reporting.mjs');
    await startErrorReporting();
    const { checkSettings } = await import('./lib/settings.mjs');
    try {
      checkSettings();
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'Invalid production settings');
      process.exit(1);
    }
    // The Turns of private Conversations that ran on an Engine's socket go on there while this process starts again
    // (#1486): they are found and followed from here, with no page open. Only the owner does: a page process holds no
    // state and resumes nothing (#3523, lib/web-role.mjs).
    const { holdsState } = await import('./lib/web-role.mjs');
    const { readListsAtStart, leaveListsForTakeover } = await import('./lib/lists-at-start');
    if (holdsState()) {
      const { resumeTurnsAtStart } = await import('./lib/conversation-turns-resume.mjs');
      resumeTurnsAtStart();
      // And whose message in a Team chat is still to be answered, from its rows (#5132).
      const { takeKeptRuns } = await import('./lib/team-chat-told.mjs');
      takeKeptRuns();
      // What every page's sidebar shows of the Agents' Conversations is read now, not by the first page someone opens (#4510).
      readListsAtStart();
    } else leaveListsForTakeover();
  }
}

// A request Next could not answer: the route's path, its cause and its stack, never its query, headers or body.
export async function onRequestError(error: unknown, request: { path: string }) {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { reportRequestError } = await import('./lib/error-reporting.mjs');
  reportRequestError(error, request);
}
