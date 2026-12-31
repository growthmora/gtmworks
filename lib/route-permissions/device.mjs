export const device = {
  routes: {
    // A server action by its name, for the Device app (#5783): each asks its own line of `actionPermissions`.
    'app/api/actions/[name]/route.ts': { POST: 'public' },
    // What the Desktop program asks an address before it adds it (#5782, lib/device-contract.mjs): the install's own host, its
    // release and the contract's version, and nothing of a Company or a person.
    'app/api/device/v1/install/route.ts': { GET: 'public' },
    // The page that starts the Device app (#5783): it holds nothing of anyone's, only the marks this browser's own cookies ask for; its reads decide who sees what.
    'app/device/route.ts': { GET: 'public' },
  },
};
