import type { NumbersHead, NumbersRest } from '@/app/c/[slug]/numbers/screen-read';
import { apart } from '../apart';
import { restOf } from '../landed';
import type { Draws, Given } from '../screens';

const useCode=apart(['numbers'],()=>import('@/app/c/[slug]/numbers/screen'));
function Numbers({slug,person,data}:Given) { const {NumbersView}=useCode(); return <NumbersView slug={slug} person={person} data={data as NumbersHead} rest={restOf<NumbersRest>(data as object)}/>; }
export const numbers:Draws<'numbers'>={numbers:Numbers};
