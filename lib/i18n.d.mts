export type I18n = { locale:string, t:(key:string,...values:unknown[])=>string };
export const messages: Record<string,string>;
export const locale: string;
export function i18n(): I18n;
export function counted(base:string,count:number,...values:unknown[]):[string,...unknown[]];
