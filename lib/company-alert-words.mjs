import { agentPageHref } from './agent-page.mjs';
import { settingsHref } from './settings-sections.mjs';

// What each kind of alert says for each of its reasons, and the page that puts its fault right, found from its `subject`
// (#4438, #4439, #4440, lib/company-work-faults.mjs): read by the bell (app/shell-alerts.tsx) and by the push that carries
// the same alert to a phone (lib/company-alert-push.mjs), so the two never say or open different things. The first string
// names what stopped, the second says what to do where the first and the page it opens do not (#4463). `handled`: an Administrator may end it by hand. `apart`: its names each
// have a place in its words, not one list. `notice`: the icon of one that tells of no fault.

/** @type {Record<string,{place:(slug:string,subject:string)=>string,reasons:Record<string,readonly [string,string?]>,apart?:true,handled?:true,notice?:'branch'}>} */
export const alertKinds={
 ai_account:{place:slug=>`${settingsHref(slug,'models')}#md-providers`,reasons:{
  quota:['bellAccountQuota','bellAccountQuotaFix'],signed_out:['bellAccountSignedOut','bellAccountSignedOutFix'],key_refused:['bellAccountKeyRefused','bellAccountKeyRefusedFix']}},
 app:{place:(slug,app)=>settingsHref(slug,'apps',{app}),reasons:{disconnected:['bellAppDisconnected','bellAppDisconnectedFix']}},
 routine:{place:(slug,subject)=>{ const [agent,routine]=subject.split('/'); return settingsHref(slug,'routines',{agent,routine}); },apart:true,
  reasons:{failed:['bellRoutineFailed'],unsent:['bellRoutineUnsent'],stopped:['bellRoutineStopped']}},
 request:{place:(slug,subject)=>{ const [agent,webhook]=subject.split('/'); return `${agentPageHref(slug,agent,'tools')}#ag-wh-${webhook}`; },apart:true,handled:true,
  reasons:{failed:['bellRequestFailed']}},
 // Told to the one Administrator who gave the permission (#5427): `<agent>/<board or Routine>/<permission>`.
 permission_used:{place:(slug,subject)=>`/c/${slug}/work/whiteboards/${subject.split('/')[1]}`,apart:true,handled:true,notice:'branch',reasons:{used:['bellPermissionUsed']}},
 permission_changed:{place:(slug,subject)=>agentPageHref(slug,subject.split('/')[0],'tools'),apart:true,reasons:{changed:['bellPermissionChanged','bellPermissionChangedFix']}},
 // A Pause the main Agent pressed by itself (#5938): the main Agent, the Agent it paused when it was one, and why.
 paused:{place:slug=>agentPageHref(slug),apart:true,reasons:{team:['bellPausedTeam','bellPausedFix'],agent:['bellPausedAgent','bellPausedFix']}},
};
/** The names an alert's first string takes. @param {{kind:string,names:string[]}} alert @returns {string[]} */
export const alertSaid=({kind,names})=>alertKinds[kind]?.apart?names:[names.join(', ')];
