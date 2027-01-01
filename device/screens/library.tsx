import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useCode=apart(['library'],()=>import('@/app/c/[slug]/[[...section]]/library-screen'));
function Library({slug,data}:Given) { const {LibraryView}=useCode(); return <LibraryView slug={slug} data={data as {company:string}}/>; }
export const library:Draws<'library'>={library:Library};
