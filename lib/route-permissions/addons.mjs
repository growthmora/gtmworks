export const addons = {
  routes: {
    // Settings › Add-ons (#4535): an Administrator of the Company reads the version of the Add-on a newer gtmworks carries,
    // and nothing else of that update.
    'app/api/addon-update/route.ts': { GET: 'owner' },
    // That page's own rows, asked while the updater has a request (#1367); company_addons checks it again.
    'app/api/addons/route.ts': { GET: 'owner' },
  },
  actions: {
    // The Add-ons page (#1367, ADR 0045): an Administrator alone installs, updates or removes an Add-on, or
    // deletes its data; company_addons, install_addon, update_addon, remove_addon and delete_addon_data check it again.
    installAddon: 'owner',
    updateAddon: 'owner',
    removeAddon: 'owner',
    deleteAddonData: 'owner',
  },
};
