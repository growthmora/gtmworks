export const effortLevels:readonly string[];
export const effortDefault:string;
export const companyEfforts:readonly string[];
export function companyEffortOf(value:unknown):string;
export function effortLabelKey(level:unknown):string;
export function effortHintKey(level:unknown):string|null;
export function knownEffort(value:unknown):string|null;
