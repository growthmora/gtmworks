export const knowledge:string;
export const lockedSkills:{name:string,content:string}[];
export const noBusinessLines:string;
export const sharedSkillNames:string[];
export const teamLessons:string;
export function sharedSpace(company:string):string;
export function makeSharedSpace(engine:{on(profile:string):{skills?:{provideCompanySpace(space:{name:string,skill:string,content:string}):Promise<{state:string,folder:string|null}>}}|null}|null|undefined,company:string):Promise<{state:'provided',folder:string}|{state:string,folder:null}>;
