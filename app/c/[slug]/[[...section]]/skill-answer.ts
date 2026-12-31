// What a write of a SKILL.md sends (#5787): the Agent it is for and its text.
export type SkillSent={company:string,slug:string,agent:string,content:string,replace?:string};
// How a write of a SKILL.md ended (#1360), as skill-actions.ts answers it: saved, with the Skill's name; refused by
// gtmworks for a reason it names (the key of its words); refused by the Engine, with the Engine's own sentence (its rules on a Skill's text are Hermes's, never copied here); not reached, so nothing was
// saved, or its key refused (`stopped`, the key of its words); asked, and it did not say or could not be read back, so it may hold the Skill (`unsure`); or failed.
// `taken` (#4709): the Agent has its own Skill of that name, nothing was written, and the person may agree to replace it.
export type SkillAnswer={state:'written',name:string,openKept?:true}|{state:'problem',problem:string}|{state:'rejected',reason:string}|{state:'stopped',problem:string}|{state:'unsure',name:string}|{state:'taken',name:string}|{state:'failed'};
