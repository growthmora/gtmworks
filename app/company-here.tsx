'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { COMPANY, useTabName } from '@/app/tab-name';

// The name of the Company in view, for a person in more than one (#5463): the browser's tab says it, and so does a part
// that acts on this Company alone where nothing on it says whose it is. Null for a person in one Company, who has none to
// tell apart, and beyond the Shell.
const Here=createContext<string|null>(null);

export function CompanyHere({name,children}:{name:string|null,children:ReactNode}) {
 useTabName(name,COMPANY);
 return <Here value={name}>{children}</Here>;
}
export const useCompanyHere=()=>useContext(Here);
