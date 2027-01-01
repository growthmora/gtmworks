/** @param {Record<string,string>} place */
export const given=({company})=>({
 saveMemberNote:[{company,note:'Answer in short points.'}],
 saveVoicePreferences:[{longestRecording:60,turnEnd:null,thinkingSound:'tick'}],
});
