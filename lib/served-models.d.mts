export function servedListOf(provider: string): {keyEnv:string,baseEnv:string,base:string}|null;
export function readServedModels(read: {provider:string,key:string,base?:string|null}): Promise<string[]|null|undefined>;
export function keepServed(models: string[], served: string[]|null|undefined): string[];
