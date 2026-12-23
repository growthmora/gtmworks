export type CapabilityHome = { settings?: string, agent?: import('./agent-page.mjs').AgentPageTab, anchor?: string, advanced?: true, path?: string };
export type Capability = { id: string, state: 'shown' | 'partly' | 'held' | 'off', home?: CapabilityHome, adr?: string, slice?: string, note?: string };
export declare const capabilitySlices: string[];
export declare const capabilityAdrs: string[];
export declare const capabilityGroups: [string, Capability[]][];
export declare const capabilities: Capability[];
export declare function findCapabilities(query: string, t: (key: string) => string): [string, Capability[]][];
export declare function capabilityHref(home: CapabilityHome | null | undefined, reader: { slug: string, role: string, installOwner?: boolean, main?: string | null }): string | undefined;
export declare function heldAnchor(id: string): string;
