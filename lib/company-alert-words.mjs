import { settingsHref } from './settings-sections.mjs';

// What each kind of alert says for each of its reasons, and the page that puts its fault right (#4438, #4439): read by the
// bell (app/shell-alerts.tsx) and by the push that carries the same alert to a phone (lib/company-alert-push.mjs), so the
// two never say or open different things. The first string names what stopped, the second says what to do.

/** @type {Record<string,{place:(slug:string)=>string,reasons:Record<string,readonly [string,string]>}>} */
export const alertKinds={
 ai_account:{place:slug=>`${settingsHref(slug,'models')}#md-providers`,reasons:{
  quota:['bellAccountQuota','bellAccountQuotaFix'],signed_out:['bellAccountSignedOut','bellAccountSignedOutFix'],key_refused:['bellAccountKeyRefused','bellAccountKeyRefusedFix']}},
};
