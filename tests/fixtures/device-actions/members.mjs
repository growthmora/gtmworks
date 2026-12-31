/** @param {Record<string,string>} place */
export const given=({company,person,link})=>({
 addMemberFromCompany:[company,person,'viewer',[]],
 cancelInviteLink:[company,link],
 changeMember:[company,person,{op:'remove'}],
 leaveCompany:[company],
 makeInviteLink:[company,'Ada','viewer',[]],
 makePasswordLink:[company,person],
});
