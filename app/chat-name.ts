'use client';
import { useSidebarChats } from '@/app/sidebar-live';
import { sessionTitle } from '@/lib/conversation-title.mjs';

// How a part that reads a chat's name once names it (#5418): as its sidebar row does, so a rename made in another tab
// shows at the poll's next read. `read`, the part's own, stays for a chat the list does not hold, or a row whose session
// has no title yet (#2839). `agentName`: the chat's Agent, whose name such a row says.
export function useChatName() {
 const chats=useSidebarChats();
 return (id:string,agentName:string,read:string)=>{
  const row=chats?.find(chat=>chat.id===id);
  return (row&&sessionTitle({title:row.title,agentName}))??read;
 };
}
