import type { TeamChatScreen } from '@/app/c/[slug]/team/[agent]/screen-read';
import { apart } from '../apart';
import { useLanded, type Chat } from '../landed';
import type { Draws, Given } from '../screens';

const useCode=apart(['team-chat'],()=>import('@/app/c/[slug]/team/[agent]/screen'));
function TeamChat({slug,data}:Given) { const {TeamChatOpened}=useCode(), {details,...read}=data as Chat<TeamChatScreen>; return <TeamChatOpened slug={slug} data={read} details={useLanded(details)}/>; }
export const teamChat:Draws<'teamChat'>={'team-chat':TeamChat};
