// Generated from DESIGN.md's front matter by `node scripts/design-tokens.mjs write`: never edit this file (#808).
// tests/design-values.test.mjs fails when it differs from the front matter. Read it through lib/design-css.mjs.
/** @type {{colors:Record<string,string>,rounded:Record<string,string>,spacing:Record<string,string>,shadows:Record<string,string>,typography:Record<string,Record<string,string|number>>}} */
export const designTokens={
 "colors": {
  "canvas": "oklch(0.185 0 0)",
  "ink": "oklch(0.96 0 0)",
  "surface": "oklch(0.235 0 0)",
  "sidebar-grey": "oklch(0.215 0 0)",
  "sidebar-hover": "oklch(0.32 0 0)",
  "sidebar-hover-ink": "oklch(0.985 0 0)",
  "hairline": "oklch(1 0 0 / 11%)",
  "muted-fill": "oklch(0.29 0 0)",
  "muted-ink": "oklch(0.74 0 0)",
  "hover-fill": "oklch(0.29 0 0)",
  "primary": "oklch(0.922 0 0)",
  "primary-foreground": "oklch(0.205 0 0)",
  "portal-surface": "oklch(0.235 0 0)",
  "portal-ink": "oklch(0.985 0 0)",
  "portal-muted-ink": "oklch(0.74 0 0)",
  "portal-muted-fill": "oklch(0.29 0 0)",
  "portal-hairline": "oklch(1 0 0 / 12%)",
  "focus-ring": "oklch(0.556 0 0)",
  "destructive": "oklch(0.704 0.191 22.216)",
  "scrollbar-thumb": "oklch(0.4 0 0)",
  "agent-indigo": "#5A58DE",
  "agent-violet": "#8443D0",
  "agent-sky": "#2A6AD8",
  "agent-teal": "#117A80",
  "agent-jade": "#1B8253",
  "agent-rose": "#C23C86",
  "agent-dusk": "#8F52DC",
  "agent-slate": "#4D586B",
  "stage-amber": "oklch(55.5% 0.163 48.998)",
  "stage-blue": "oklch(48.8% 0.243 264.376)",
  "stage-violet": "oklch(49.1% 0.27 292.581)",
  "stage-green": "oklch(52.7% 0.154 150.069)",
  "gw-bg-chrome": "#121212",
  "gw-bg-sidebar": "#0E0E0E",
  "gw-bg-pane": "#161616",
  "gw-bg-hover": "#F5F5F50F",
  "gw-bg-active": "#F5F5F514",
  "gw-bg-tertiary": "#F5F5F50F",
  "gw-bg-secondary-hover": "#F5F5F51A",
  "gw-bg-subtle": "#F5F5F505",
  "gw-bg-elevated-hover": "#2C2C2C",
  "gw-bg-active-solid": "#262626",
  "gw-bg-scrim": "#000000B2",
  "gw-text-1": "#F5F5F5",
  "gw-text-2": "#F5F5F5B8",
  "gw-text-3": "#F5F5F599",
  "gw-text-4": "#F5F5F58A",
  "gw-border-1": "#F5F5F538",
  "gw-border-2": "#F5F5F51A",
  "gw-border-3": "#F5F5F50F",
  "gw-primary": "#F5F5F5",
  "gw-primary-hover": "#DBDBDB",
  "gw-on-primary": "#121212",
  "gw-primary-disabled": "#F5F5F521",
  "gw-btn2-bg": "#F5F5F524",
  "gw-btn2-ring": "#F5F5F55C",
  "gw-btn2-hover": "#F5F5F533",
  "gw-bubble-agent": "#F5F5F50F",
  "gw-bubble-user": "#F5F5F52E",
  "gw-on-bubble-user": "#FFFFFF",
  "gw-accent": "#2CC3AE",
  "gw-focus": "#5EE0CC",
  "gw-wait-text": "#F0A443",
  "gw-wait-bg": "#F694121F",
  "gw-danger-text": "#FF6463",
  "gw-idle-dot": "#5C5C5C",
  "gw-wait": "#E8962A",
  "gw-on-wait": "#1D1204",
  "gw-ok": "#4BCE97",
  "gw-bg-sunken": "#131313",
  "gw-bg-list": "#1B1B1B",
  "gw-bg-card": "#242424",
  "gw-bg-raise": "#1E1E1E",
  "gw-bg-input": "#1A1A1A",
  "gw-line-1": "#F5F5F512",
  "gw-line-2": "#F5F5F51F"
 },
 "rounded": {
  "sm": "4.8px",
  "md": "6.4px",
  "lg": "8px",
  "xl": "11.2px",
  "2xl": "14.4px",
  "3xl": "17.6px",
  "4xl": "20.8px",
  "full": "999px",
  "circle": "50%",
  "gw-r-xs": "6px",
  "gw-r-sm": "8px",
  "gw-r-md": "12px",
  "gw-r-lg": "16px",
  "gw-r-bubble": "18px",
  "gw-r-composer": "22px",
  "gw-r-card": "24px",
  "gw-r-full": "9999px"
 },
 "spacing": {
  "unit": "4px",
  "xs": "4px",
  "sm": "8px",
  "md": "12px",
  "lg": "16px",
  "xl": "24px",
  "control": "36px",
  "touch-target": "44px",
  "toolbar": "44px",
  "sidebar": "240px",
  "topbar": "60px",
  "board-column": "260px",
  "card-aside": "320px",
  "gw-sidebar-w": "300px",
  "gw-details-w": "320px",
  "gw-chat-col": "620px",
  "gw-head-h": "44px",
  "gw-rail-w": "64px",
  "gw-panel-w": "248px",
  "gw-top-h": "40px",
  "gw-dock-w": "360px",
  "gw-strip-w": "48px",
  "gw-peek-w": "600px",
  "gw-row": "28px",
  "gw-row-lg": "32px",
  "gw-row-touch": "44px",
  "gw-tabbar-h": "56px",
  "gw-switch-travel": "12px"
 },
 "shadows": {
  "hint": "0 1px 2px 0 rgb(0 0 0 / 0.05)",
  "card-hover": "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
  "lift": "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  "overlay": "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
  "gw-shadow-pill": "#F5F5F51A 0 0 0 0.5px",
  "gw-shadow-composer": "#F5F5F51A 0 0 0 0.5px",
  "gw-shadow-popover": "#000000 0 10px 20px -3px, #F5F5F51A 0 0 0 0.5px",
  "gw-shadow-modal": "#000000 0 20px 32px -5px, #F5F5F51A 0 0 0 0.5px",
  "gw-bubble-ring": "#F5F5F50F 0 0 0 0.5px inset",
  "gw-block-ring": "#F5F5F51A 0 0 0 0.5px inset",
  "gw-ring-control": "#F5F5F51A 0 0 0 1px inset",
  "gw-btn2-shadow": "#F5F5F55C 0 0 0 1px inset",
  "gw-ring-hairline": "#F5F5F50F 0 0 0 0.5px inset",
  "gw-ring-strong": "#F5F5F538 0 0 0 1px inset",
  "gw-shadow-card": "#F5F5F51A 0 0 0 0.5px"
 },
 "typography": {
  "body": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "14px",
   "fontWeight": 400,
   "lineHeight": 1.5
  },
  "page-title": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "24px",
   "fontWeight": 600,
   "lineHeight": "32px",
   "letterSpacing": "-0.025em"
  },
  "section-title": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "16px",
   "fontWeight": 600,
   "lineHeight": "24px"
  },
  "subsection-title": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "14px",
   "fontWeight": 500,
   "lineHeight": 1.5
  },
  "nav-item": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "13px",
   "fontWeight": 400,
   "lineHeight": 1.5
  },
  "nav-group-label": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "12px",
   "fontWeight": 600,
   "lineHeight": 1.6
  },
  "column-title": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "13px",
   "fontWeight": 600,
   "lineHeight": "18px"
  },
  "toolbar-action": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "13px",
   "fontWeight": 600
  },
  "caption": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "12px",
   "fontWeight": 400,
   "lineHeight": 1.5
  },
  "identifier": {
   "fontFamily": "\"Paper Mono\", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
   "fontSize": "12px",
   "fontWeight": 400,
   "lineHeight": "16px"
  },
  "stat-figure": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "30px",
   "fontWeight": 600,
   "lineHeight": "36px",
   "letterSpacing": "-0.025em"
  },
  "brand": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "20px",
   "fontWeight": 600,
   "letterSpacing": "-1px"
  },
  "page-title-mobile": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "20px",
   "fontWeight": 600,
   "lineHeight": "28px",
   "letterSpacing": "-0.025em"
  },
  "stat-figure-mobile": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "24px",
   "fontWeight": 600,
   "lineHeight": "36px",
   "letterSpacing": "-0.025em"
  },
  "stat-figure-unavailable": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "20px",
   "fontWeight": 600,
   "lineHeight": "36px",
   "letterSpacing": "-0.025em"
  },
  "stat-figure-unavailable-mobile": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "18px",
   "fontWeight": 600,
   "lineHeight": "36px",
   "letterSpacing": "-0.025em"
  },
  "acceptance-figure": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "36px",
   "fontWeight": 600
  },
  "micro": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
   "fontSize": "11px",
   "fontWeight": 400
  },
  "gw-font": {
   "fontFamily": "\"InterVariable\", \"Inter\", \"Noto Sans Arabic\", Tahoma, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif"
  },
  "gw-font-mono": {
   "fontFamily": "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
  },
  "gw-fs-2xs": {
   "fontSize": "11px"
  },
  "gw-fs-xs": {
   "fontSize": "12px"
  },
  "gw-fs-sm": {
   "fontSize": "13px"
  },
  "gw-fs-base": {
   "fontSize": "14px"
  },
  "gw-fs-msg": {
   "fontSize": "14px"
  },
  "gw-fs-lg": {
   "fontSize": "16px"
  },
  "gw-fs-xl": {
   "fontSize": "20px"
  },
  "gw-fw-regular": {
   "fontWeight": 400
  },
  "gw-fw-medium": {
   "fontWeight": 500
  },
  "gw-fw-semibold": {
   "fontWeight": 600
  }
 }
};
