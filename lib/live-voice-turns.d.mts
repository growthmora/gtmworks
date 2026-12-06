export function turnDetector(options:{turnEnd:number}):{hear(level:number,at:number,state?:{playing?:boolean}):'start'|'end'|null,speaking():boolean,reset():void};
export function isStopPhrase(text:string,phrases:string[]|null):boolean;
