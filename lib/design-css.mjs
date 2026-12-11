import { designTokens } from './design-tokens.mjs';

// The design system's values for HTML the server writes itself, outside the app's stylesheets (the Owner's Engine
// dashboard's refusal page and its way back, #869, #871): each read from lib/design-tokens.mjs, DESIGN.md's front matter,
// by its token's name, so no such page carries a value of its own (#808). `designValues` reads the same from any set of
// tokens, which is how a screen's part (lib/design-parts.mjs) is read beside the shared one.

/** @typedef {{colors:Record<string,string>,rounded:Record<string,string>,spacing:Record<string,string>,shadows:Record<string,string>,typography:Record<string,Record<string,string|number>>}} DesignTokens */

/** @param {Record<string,unknown>} section @param {string} name @param {string} what */
function valueOf(section,name,what) {
 const value=section[name];
 if(value===undefined) throw new Error(`the design has no ${what} ${name}`);
 return String(value);
}

/** The readers of a set of design tokens. @param {DesignTokens} tokens */
export function designValues(tokens) {
 return {
  /** A colour in light and dark: its light value and its `-dark` one, of which the page's colour scheme picks one. @param {string} name */
  colour(name) {
   const light=valueOf(tokens.colors,name,'colour'), dark=tokens.colors[`${name}-dark`];
   return dark===undefined?light:`light-dark(${light}, ${dark})`;
  },
  /** A radius. @param {string} name */
  radius:name=>valueOf(tokens.rounded,name,'radius'),
  /** A step of the spacing scale. @param {string} name */
  space:name=>valueOf(tokens.spacing,name,'spacing step'),
  /** A shadow, in light (a shadow with a `-dark` value is for the app's own scopes). @param {string} name */
  shadow:name=>valueOf(tokens.shadows,name,'shadow'),
  /** A shadow in dark, its `-dark` value. @param {string} name */
  shadowDark:name=>valueOf(tokens.shadows,`${name}-dark`,'shadow'),
  /** A font size of the type scale (a `gw-fs-*` entry). @param {string} name */
  fontSize:name=>valueOf(tokens.typography[name]??{},'fontSize','font size'),
  /** A font weight of the type scale (a `gw-fw-*` entry). @param {string} name */
  fontWeight:name=>valueOf(tokens.typography[name]??{},'fontWeight','font weight'),
  /** A font family of the type scale (a `gw-font` entry). @param {string} name */
  fontFamily:name=>valueOf(tokens.typography[name]??{},'fontFamily','font family'),
  /** A line height of the type scale. @param {string} name */
  lineHeight:name=>valueOf(tokens.typography[name]??{},'lineHeight','line height'),
 };
}

export const { colour, radius, space, shadow, fontSize, fontWeight }=designValues(designTokens);
