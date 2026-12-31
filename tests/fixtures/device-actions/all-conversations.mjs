/** @param {Record<string,string>} place */
export const given=({company,chat})=>({
 archiveConversations:[company,'archive',[chat],[]],
 conversationListPage:[company,'current',{},null],
 conversationSessionId:[company,chat],
 deleteConversation:[company,chat],
 markConversations:[company,'pin',[chat],true],
 renameConversation:[company,chat,'Spring'],
});
