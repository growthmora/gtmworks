export type Language = 'en' | 'ar';
export type I18n = { language:Language, locale:string, t:(key:string,...values:unknown[])=>string };
export const messages: {en:Record<string,string>,ar:Record<string,string>};
export function localeFor(language:Language):string;
export function i18n(language?:Language):I18n;
export function counted(base:string,count:number,...values:unknown[]):[string,...unknown[]];
