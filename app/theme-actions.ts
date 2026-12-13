'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { getI18n } from '@/lib/i18n-server';
// The page that asked draws the change itself (useRedrawnSave, app/settings-redraw.ts): a revalidation here would reload the
// whole page at Settings' own address after a move inside them (#3121, as #3035).
export const saveTheme=withActionLog('saveTheme',async function saveTheme(_state:string,form:FormData) {
 const {t}=await getI18n();
 const theme=form.get('theme');
 if(theme!=='light'&&theme!=='dark'&&theme!=='device') return t('couldNotSaveTheChangeCheckPermissionsAnd');
 const db=await supabase();
 if(!await actionAllowed(db,'saveTheme')) return t('couldNotSaveTheChangeCheckPermissionsAnd');
 const {error}=await db.rpc('set_theme',{chosen_theme:theme});
 if(error) { logActionFailure('saveTheme',error); return t('couldNotSaveTheChangeCheckPermissionsAnd'); }
 return '';
});
