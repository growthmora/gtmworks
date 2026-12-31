'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { i18n } from '@/lib/i18n.mjs';
import { voicePreferencesOf, type VoicePreferences } from '@/lib/voice-preferences.mjs';

// A person's own voice preferences (#1481): all three at once, each a choice the approved design offers or no override.
// set_voice_preferences writes the signed-in person's own row alone; nothing reaches an Agent's profile.
// It takes plain values, so anything that can send JSON may call it (#5793), and what they are is checked here.
// The page that asked draws the change itself (useRedrawnSave, app/settings-redraw.ts): a revalidation here would reload the
// whole page at Settings' own address after a move inside them (#3121, as #3035).
export const saveVoicePreferences=withActionLog('saveVoicePreferences',async function saveVoicePreferences(preferences:VoicePreferences) {
 const {t}=i18n();
 const chosen=voicePreferencesOf(preferences);
 if(!chosen) return t('couldNotSaveTheChangeCheckPermissionsAnd');
 const db=await supabase();
 if(!await actionAllowed(db,'saveVoicePreferences')) return t('couldNotSaveTheChangeCheckPermissionsAnd');
 const {error}=await db.rpc('set_voice_preferences',{longest_recording:chosen.longestRecording,turn_end:chosen.turnEnd,thinking_sound:chosen.thinkingSound});
 if(error) { logActionFailure('saveVoicePreferences',error); return t('couldNotSaveTheChangeCheckPermissionsAnd'); }
 return '';
});
