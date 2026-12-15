// What a press on Cancel for an Invite link did (#3401): the link was stopped, its Person had already joined with it
// (named), or it had already ended (cancelled or past its 7 days); or the cancel was refused, with a catalogue key.
export type CancelAnswer={outcome:'cancelled'}|{outcome:'used',name:string}|{outcome:'ended'}|{error:string};

// The database's answer read into a CancelAnswer; anything else is a failed cancel, never a cancel that seemed to work.
export function cancelAnswer(data:unknown):CancelAnswer {
 const answer=(data??{}) as {outcome?:unknown,name?:unknown};
 if(answer.outcome==='cancelled'||answer.outcome==='ended') return {outcome:answer.outcome};
 if(answer.outcome==='used') return {outcome:'used',name:typeof answer.name==='string'?answer.name:''};
 return {error:'inviteLinkCancelFailed'};
}
