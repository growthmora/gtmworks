export type ListSort<T>={key:string,compare:((a:T,b:T)=>number)|null};
export type ListFilter<T>={key:string,keep:(item:T)=>boolean};
export type ListSpec<T>={text:(item:T)=>string,sorts:ListSort<T>[],filters?:ListFilter<T>[]};
export type ListChoices={query?:string,sort?:string,filter?:string};
export type ListView<T>={shown:T[],total:number,sort:string,filter:string,narrowed:boolean};
export function byText<T>(of:(item:T)=>string|null|undefined):(a:T,b:T)=>number;
export function listView<T>(items:T[],spec:ListSpec<T>,choices?:ListChoices):ListView<T>;
