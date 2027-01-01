import type { HomeScreen } from '@/app/c/[slug]/[[...section]]/home-read';
import { apart } from '../apart';
import type { Draws, Given } from '../screens';

const useCode=apart(['home'],()=>import('@/app/c/[slug]/[[...section]]/home-screen'));
function Home({slug,data}:Given) { const {HomeView}=useCode(); return <HomeView slug={slug} data={data as HomeScreen}/>; }
export const home:Draws<'home'>={home:Home};
