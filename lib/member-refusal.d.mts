export type MemberRefusal='memberGone'|'memberNotAllowedNow'|'memberRowChanged';
export function memberRefusal(error:{code?:string,message?:string}|null|undefined):MemberRefusal|null;
export const staleRowAnswers:readonly MemberRefusal[];
