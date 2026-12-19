export declare const saidCommands:readonly ('refine'|'learn'|'bundles')[];
export declare function saidCommand(say:unknown,about?:unknown):string|null;
export declare function sayHref(href:string,say:'refine'|'learn'|'bundles',about?:string):string;
