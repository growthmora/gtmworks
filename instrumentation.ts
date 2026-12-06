export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { checkSettings } = await import('./lib/settings.mjs');
    try {
      checkSettings();
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'Invalid production settings');
      process.exit(1);
    }
    // The Turns of private Conversations that ran on an Engine's socket go on there while this process starts again
    // (#1486): they are found and followed from here, with no page open.
    const { resumeTurnsAtStart } = await import('./lib/conversation-turns-resume.mjs');
    resumeTurnsAtStart();
  }
}
