export const account = {
  routes: {
    // The Plan board's About form (#2582): a signed-in person saves their own username and bio on public.people; the table's
    // policy decides whose row it writes, as the signed-in session.
    'app/api/profile/route.ts': { PUT: 'signedIn' },
    // Your profile's photo (#3418): a signed-in person sends or removes their own photo alone (public.set_photo and the bucket's
    // policy keep it to their own folder and row); any signed-in person reads the photo of a person they may see, as
    // public.people's policies and the bucket's read policy decide.
    'app/api/profile/photo/route.ts': { PUT: 'signedIn', DELETE: 'signedIn' },
    'app/api/profile/photo/[person]/route.ts': { GET: 'signedIn' },
    // The Plan board's Account and Switch accounts pages (#2583): a signed-in person reads their own email and Companies, deletes
    // their own account (delete_my_account refuses a Company's last Administrator) and ends their own sessions; each acts as
    // the signed-in session and for that person alone.
    'app/api/account/route.ts': { GET: 'signedIn', DELETE: 'signedIn' },
    'app/api/account/sign-out/route.ts': { POST: 'signedIn' },
    // The person's own Reduce motion and Show suggested actions (#3704, Settings › Your account): their own row alone.
    'app/api/my-choices/route.ts': { PUT: 'signedIn' },
  },
  actions: {
    saveMemberNote: 'viewer',
    // A person's own voice preferences (#1481): their own row alone, which set_voice_preferences checks again.
    saveVoicePreferences: 'signedIn',
  },
};
