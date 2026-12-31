export const members = {
  routes: {
    // The Members page's live poll (#3993): an Administrator or a Manager reads the active Members; the pending and joined
    // links answer only an Administrator, and invite_link_joins only their own links.
    'app/api/members-live/route.ts': { GET: 'manager' },
  },
  actions: {
    changeMember: 'manager',
    // A Member leaves the Company (#3704): any Member, themselves alone; leave_company refuses the last Administrator.
    leaveCompany: 'viewer',
    // An Invite link (#950) is an Administrator's alone; make_invite_link checks it again. Cancelling one (#951) is too;
    // cancel_invite_link checks it again.
    makeInviteLink: 'owner',
    cancelInviteLink: 'owner',
    // A password link (#954): an Administrator for any Member, a Manager for one who is not an Administrator;
    // make_password_link checks both again.
    makePasswordLink: 'manager',
    // Adding a Person from another Company an Administrator administers (#952): the Administrator's alone; add_company_member
    // checks it again.
    addMemberFromCompany: 'owner',
  },
};
