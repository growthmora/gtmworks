export const library = {
  routes: {
    // An Agent's Library (#194): the Owner and Managers read its own Engine profile's work folder; the download beside
    // each file is refused to a Member below Manager too. The same people delete a file or an empty folder of its generated
    // images or videos (#1260), and upload a file (PUT), make a folder (POST) and delete one in its work folder (#1263);
    // check_library_change checks that Role and that they see the Agent again.
    'app/api/agent-files/route.ts': { GET: 'manager', DELETE: 'manager', POST: 'manager', PUT: 'manager' },
    'app/c/[slug]/agent-files/[agent]/route.ts': { GET: 'manager' },
    // A file opened in the Library's preview (#195): the same people, and the same refusal below Manager.
    'app/api/agent-files/preview/route.ts': { GET: 'manager' },
    // A whole screen (#5781, ADR 0115): its read decides who is answered what, as its page does.
    'app/api/screens/library/route.ts': { GET: 'public' },
    // The Library (#2786): the files Agents made in the reader's own Conversations and the Company's Tasks they see, each
    // read as its own route reads it.
    'app/c/[slug]/files/library/route.ts': { GET: 'viewer' },
  },
};
