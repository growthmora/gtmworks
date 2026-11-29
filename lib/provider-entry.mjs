// A Provider's id in the Providers list (#620, spec #611), shared by the page and the server: its kind and the Engine's
// own provider id, `sub-anthropic` for a subscription and `key-openrouter` for an API key. Nothing else names it, and
// nothing in it is a secret.
/** @param {'subscription'|'key'} kind @param {string} provider */
export const entryId=(kind,provider)=>`${kind==='subscription'?'sub':'key'}-${provider}`;
