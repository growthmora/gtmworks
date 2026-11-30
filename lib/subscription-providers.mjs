// The subscription Providers (GLOSSARY: Provider), each described once (#1081): the Engine's id for it, its product's
// name (the same in every language), the logo it shows (lib/app-mark) and the message key the screen names it by. The
// Engine driver (lib/engine/providers.mjs signInProviders) and the screens both read this list; a screen never imports
// the driver (ADR 0031). The database keeps its own copy of the ids (record_subscription_change, company_audit_values),
// held equal to this one by tests/subscription-providers.test.mjs.

export const subscriptionProviders = /** @type {const} */ ([
 { id: 'openai-codex', name: 'ChatGPT', logo: 'openai', message: 'signInChatGPT' },
 { id: 'anthropic', name: 'Claude', logo: 'claude', message: 'signInClaude' },
]);
/** @typedef {(typeof subscriptionProviders)[number]['id']} SubscriptionProvider */

/** Each subscription Provider by its id. */
export const subscriptionById = /** @type {Record<SubscriptionProvider, (typeof subscriptionProviders)[number]>} */
 (Object.fromEntries(subscriptionProviders.map(provider => [provider.id, provider])));

/** The ids, in the Engine's order. @type {SubscriptionProvider[]} */
export const subscriptionIds = subscriptionProviders.map(provider => provider.id);

/** Each subscription's own name, by its id. @type {Record<string,string>} */
export const subscriptionNames = Object.fromEntries(subscriptionProviders.map(provider => [provider.id, provider.name]));
