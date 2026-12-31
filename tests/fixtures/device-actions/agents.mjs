/** @param {Record<string,string>} place */
export const given=({company,agent,person})=>({
 changeAgentLook:[company,agent,'colour','blue'],
 pickedAgentDetails:[company,agent,'saltmarsh'],
 readAgentSeers:[company,agent],
 readAgentSeersPage:[company,agent],
 resetAgentLook:[company,agent],
 setAgentVisible:[company,person,agent,true],
});
