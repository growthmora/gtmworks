// Where a Company's logo is read (#3704, app/api/company-logo), or null while it has none: `logo` is the row's own
// `companies.logo`, and its file name goes in the address, so a new logo is never drawn from the old one's cache.
export const companyLogoHref=(company:string,logo:string|null|undefined)=>logo?`/api/company-logo?company=${company}&v=${encodeURIComponent(logo.split('/').pop()??'')}`:null;
