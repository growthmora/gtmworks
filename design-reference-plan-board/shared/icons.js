/* gtmworks Plan board · own line icons (16px box, 1.5px stroke, round caps).
   Drawn for this prototype; no third-party icon artwork. Later parts ADD to GWIcons.paths. */
(function () {
  const P = {
    apps: '<rect x="2.5" y="2.5" width="4.25" height="4.25" rx="1"/><rect x="9.25" y="2.5" width="4.25" height="4.25" rx="1"/><rect x="2.5" y="9.25" width="4.25" height="4.25" rx="1"/><rect x="9.25" y="9.25" width="4.25" height="4.25" rx="1"/>',
    search: '<circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25 13.5 13.5"/>',
    bell: '<path d="M4 11.5V7a4 4 0 0 1 8 0v4.5l1 1H3z"/><path d="M6.5 14h3"/>',
    megaphone: '<path d="M2.5 6.5v3h2l6 3v-9l-6 3z"/><path d="M4.5 9.5 5.5 13h1.5"/><path d="M12.5 6.5a2 2 0 0 1 0 3"/>',
    help: '<circle cx="8" cy="8" r="5.75"/><path d="M6.4 6.3a1.7 1.7 0 0 1 3.2.6c0 1.1-1.6 1.4-1.6 2.4"/><path d="M8 11.4v.1"/>',
    info: '<circle cx="8" cy="8" r="5.75"/><path d="M8 7.25V11"/><path d="M8 5v.1"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    close: '<path d="m4 4 8 8M12 4l-8 8"/>',
    chevDown: '<path d="m4.5 6.25 3.5 3.5 3.5-3.5"/>',
    chevUp: '<path d="m4.5 9.75 3.5-3.5 3.5 3.5"/>',
    chevLeft: '<path d="M9.75 4.5 6.25 8l3.5 3.5"/>',
    chevRight: '<path d="M6.25 4.5 9.75 8l-3.5 3.5"/>',
    more: '<circle cx="3.5" cy="8" r=".6" fill="currentColor"/><circle cx="8" cy="8" r=".6" fill="currentColor"/><circle cx="12.5" cy="8" r=".6" fill="currentColor"/>',
    board: '<rect x="2.5" y="2.5" width="3" height="11" rx="1"/><rect x="6.5" y="2.5" width="3" height="7" rx="1"/><rect x="10.5" y="2.5" width="3" height="9" rx="1"/>',
    filter: '<path d="M2.5 4.5h11M4.5 8h7M6.5 11.5h3"/>',
    star: '<path d="m8 2.5 1.7 3.5 3.8.5-2.8 2.6.7 3.8L8 11.1l-3.4 1.8.7-3.8L2.5 6.5l3.8-.5z"/>',
    starFill: '<path d="m8 2.5 1.7 3.5 3.8.5-2.8 2.6.7 3.8L8 11.1l-3.4 1.8.7-3.8L2.5 6.5l3.8-.5z" fill="currentColor"/>',
    people: '<circle cx="5.5" cy="6" r="2"/><path d="M2 12.5a3.5 3.5 0 0 1 7 0"/><circle cx="11" cy="6.5" r="1.6"/><path d="M10 9.6a3 3 0 0 1 4 2.9"/>',
    lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7"/>',
    globe: '<circle cx="8" cy="8" r="5.75"/><path d="M2.5 8h11M8 2.25c1.7 1.8 1.7 9.7 0 11.5M8 2.25c-1.7 1.8-1.7 9.7 0 11.5"/>',
    building: '<rect x="3.5" y="2.5" width="9" height="11" rx="1"/><path d="M6 5h1M9 5h1M6 7.5h1M9 7.5h1M6 10h1M9 10h1M7 13.5v-1.5h2v1.5"/>',
    userPlus: '<circle cx="6.5" cy="5.5" r="2.5"/><path d="M2 13a4.5 4.5 0 0 1 8.5-2"/><path d="M12.5 9v4M10.5 11h4"/>',
    user: '<circle cx="8" cy="5.5" r="2.75"/><path d="M3 13.5a5 5 0 0 1 10 0"/>',
    plug: '<path d="M6 2.5v3M10 2.5v3"/><path d="M4.5 5.5h7v2a3.5 3.5 0 0 1-7 0z"/><path d="M8 11v2.5"/>',
    bolt: '<path d="M9 2 4 9h3.5L7 14l5-7H8.5z"/>',
    share: '<circle cx="4.5" cy="8" r="1.75"/><circle cx="11.5" cy="4" r="1.75"/><circle cx="11.5" cy="12" r="1.75"/><path d="m6 7.1 4-2.2M6 8.9l4 2.2"/>',
    gear: '<circle cx="8" cy="8" r="2"/><path d="M8 1.75v1.6M8 12.65v1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M1.75 8h1.6M12.65 8h1.6M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/>',
    image: '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1"/><path d="m3 12 3.5-3.5 2.5 2.5 1.5-1.5 2.5 2.5"/>',
    clock: '<circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/>',
    desc: '<path d="M2.5 4h11M2.5 8h11M2.5 12h7"/>',
    comment: '<path d="M2.5 3.5h11v7.5h-6l-3 2.5V11h-2z"/>',
    clip: '<path d="m12.5 7.5-4.6 4.6a2.6 2.6 0 0 1-3.7-3.7l5-5a1.75 1.75 0 0 1 2.5 2.5l-5 5a.9.9 0 0 1-1.3-1.3l4.5-4.5"/>',
    checkSq: '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="m5.25 8.25 2 2 3.5-4"/>',
    eye: '<path d="M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8z"/><circle cx="8" cy="8" r="2"/>',
    pencil: '<path d="M10.5 2.75 13.25 5.5 5.5 13.25H2.75V10.5z"/><path d="m9 4.25 2.75 2.75"/>',
    check: '<path d="m3.25 8.5 3 3 6.5-7"/>',
    checkCircle: '<circle cx="8" cy="8" r="6.25" fill="currentColor" stroke="none"/><path d="m5.25 8.25 2 2 3.5-4" stroke="#fff"/>',
    circle: '<circle cx="8" cy="8" r="6"/>',
    template: '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M8 5.5v5M5.5 8h5"/>',
    collapse: '<path d="M2.5 8h4M4.5 6l2 2-2 2"/><path d="M13.5 8h-4M11.5 6l-2 2 2 2"/><path d="M8 3v10"/>',
    expand: '<path d="M6.5 8h-4M4.5 6l-2 2 2 2"/><path d="M9.5 8h4M11.5 6l2 2-2 2"/>',
    archive: '<rect x="2" y="3" width="12" height="3" rx=".75"/><path d="M3 6v6.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6"/><path d="M6.5 8.75h3"/>',
    tag: '<path d="M2.5 2.5h5.25l5.75 5.75-5.25 5.25L2.5 7.75z"/><circle cx="5.5" cy="5.5" r=".9"/>',
    cover: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 7h11"/>',
    arrowRight: '<path d="M2.5 8h11M9.5 4l4 4-4 4"/>',
    copy: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M11 5V3.5A1 1 0 0 0 10 2.5H3.5a1 1 0 0 0-1 1V10a1 1 0 0 0 1 1H5"/>',
    link: '<path d="M7 9a2.75 2.75 0 0 0 3.9 0l2-2a2.75 2.75 0 0 0-3.9-3.9l-.8.8"/><path d="M9 7a2.75 2.75 0 0 0-3.9 0l-2 2a2.75 2.75 0 0 0 3.9 3.9l.8-.8"/>',
    mirror: '<rect x="2.5" y="3.5" width="5" height="9" rx="1"/><rect x="8.5" y="3.5" width="5" height="9" rx="1" stroke-dasharray="1.6 1.6"/>',
    card: '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M4.5 6.5h5M4.5 9h3"/>',
    calendar: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/>',
    sticker: '<path d="M13.5 8.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v8A1.5 1.5 0 0 0 4 13.5h4.5z"/><path d="M8.5 13.5c0-2.8 2.2-5 5-5"/>',
    activity: '<path d="M2 8.5h2.5L6 4l3 8 1.5-3.5H14"/>',
    trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.25a1 1 0 0 0 1 .75h3.8a1 1 0 0 0 1-.75l.6-8.25"/>',
    sun: '<circle cx="8" cy="8" r="2.75"/><path d="M8 1.75V3M8 13v1.25M1.75 8H3M13 8h1.25M3.6 3.6l.9.9M11.5 11.5l.9.9M3.6 12.4l.9-.9M11.5 4.5l.9-.9"/>',
    moon: '<path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5z"/>',
    inbox: '<path d="M2.5 9 4 3.5h8L13.5 9v3.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><path d="M2.5 9h3.25l.75 1.5h3l.75-1.5h3.25"/>',
    planner: '<rect x="2.5" y="3" width="11" height="10.5" rx="1.5"/><path d="M2.5 6h11M5 1.75v2.5M11 1.75v2.5M5 8.5h2M5 11h4"/>',
    boards: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M5 5.5v5M8 5.5v3M11 5.5v4"/>',
    grip: '<circle cx="6" cy="4" r=".6" fill="currentColor"/><circle cx="10" cy="4" r=".6" fill="currentColor"/><circle cx="6" cy="8" r=".6" fill="currentColor"/><circle cx="10" cy="8" r=".6" fill="currentColor"/><circle cx="6" cy="12" r=".6" fill="currentColor"/><circle cx="10" cy="12" r=".6" fill="currentColor"/>',
    sparkle: '<path d="M7 2.5 8.2 6 11.5 7.2 8.2 8.4 7 12 5.8 8.4 2.5 7.2 5.8 6z"/><path d="M12 10v3M10.5 11.5h3"/>',
    download: '<path d="M8 2.5v7.5M4.75 7 8 10.25 11.25 7"/><path d="M2.5 13.5h11"/>',
    printer: '<path d="M4.5 6V2.5h7V6"/><rect x="2.5" y="6" width="11" height="5" rx="1"/><path d="M4.5 9.5h7v4h-7z"/>',
    mail: '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="m2.5 4.5 5.5 4.25 5.5-4.25"/>',
    qr: '<rect x="2.5" y="2.5" width="4" height="4" rx=".5"/><rect x="9.5" y="2.5" width="4" height="4" rx=".5"/><rect x="2.5" y="9.5" width="4" height="4" rx=".5"/><path d="M9.5 9.5h1.5v1.5M13.5 9.5v4h-2M9.5 12.5v1"/>',
    pin: '<path d="M9.5 2.5 13.5 6.5 11 7.5 8.5 10l.5 3-6-6 3 .5L8.5 5z"/><path d="M5.5 10.5 2.5 13.5"/>',
    flag: '<path d="M3.5 13.5V2.75M3.5 3h8l-1.5 3 1.5 3h-8"/>',
    priority: '<path d="m4 9.5 4-4 4 4M4 12.5l4-4 4 4"/>',
    hash: '<path d="M6 2.5 5 13.5M11 2.5l-1 11M2.75 6h11M2.25 10h11"/>',
    textField: '<rect x="2" y="4.5" width="12" height="7" rx="1.5"/><path d="M5 7v2M4 7h2"/>',
    dropdown: '<rect x="2" y="4.5" width="12" height="7" rx="1.5"/><path d="m9 7 1.5 1.5L12 7"/>',
    checkboxField: '<rect x="3" y="3" width="10" height="10" rx="2"/><path d="m5.75 8 1.5 1.5 3-3"/>',
    upload: '<path d="M8 10.5V3M4.75 6 8 2.75 11.25 6"/><path d="M2.5 13.5h11"/>',
    warn: '<path d="M8 2.5 14 13H2z"/><path d="M8 6.5v3M8 11.25v.1"/>',
    logout: '<path d="M9.5 3H3.5v10h6"/><path d="M7 8h6.5M11 5.5 13.5 8 11 10.5"/>',
    keyboard: '<rect x="1.75" y="4" width="12.5" height="8" rx="1.5"/><path d="M4 6.5h.1M6.5 6.5h.1M9 6.5h.1M11.5 6.5h.1M4.5 9.5h7"/>',
    workspace: '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M6 6h4v4H6z"/>',
    swap: '<path d="M3 5.5h9.5M10 3l2.5 2.5L10 8"/><path d="M13 10.5H3.5M6 8l-2.5 2.5L6 13"/>',
    sort: '<path d="M4.5 3v10M2.5 11l2 2 2-2M11.5 13V3M9.5 5l2-2 2 2"/>',
    palette: '<path d="M8 2.5a5.5 5.5 0 1 0 0 11c.8 0 1.2-.6 1-1.3-.3-.9.4-1.7 1.3-1.7h1.2a2 2 0 0 0 2-2A5.9 5.9 0 0 0 8 2.5z"/><circle cx="5.25" cy="7.25" r=".7" fill="currentColor"/><circle cx="7.5" cy="5" r=".7" fill="currentColor"/><circle cx="10.5" cy="5.75" r=".7" fill="currentColor"/>',
    collection: '<rect x="2.5" y="5" width="11" height="8.5" rx="1.5"/><path d="M4 3h8"/>',
    rule: '<path d="M3 4.5h6M3 8h4M3 11.5h6"/><path d="m11 6 2.5 2-2.5 2"/>',
    chart: '<path d="M2.5 13.5h11"/><path d="M4.5 11V8M8 11V4.5M11.5 11V6.5"/>',
    external: '<path d="M9.5 2.5h4v4M13.5 2.5 8 8"/><path d="M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/>'
  };

  /* our own sticker set (drawn here, not copied) */
  const STICKERS = {
    check: '<rect x="8" y="8" width="48" height="48" rx="10" fill="#E9F7EF" stroke="#2E9E6A" stroke-width="3"/><path d="m18 33 10 10 18-22" fill="none" stroke="#2E9E6A" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
    heart: '<path d="M32 54S8 40 8 23a12 12 0 0 1 24-3 12 12 0 0 1 24 3c0 17-24 31-24 31z" fill="#E5484D" stroke="#FFFFFF" stroke-width="3"/>',
    warning: '<path d="M32 8 58 54H6z" fill="#F5A524" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round"/><path d="M32 24v14M32 45v1" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>',
    clock: '<circle cx="32" cy="32" r="24" fill="#3BB0D9" stroke="#FFFFFF" stroke-width="3"/><path d="M32 18v15l9 6" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round"/>',
    smile: '<circle cx="32" cy="32" r="24" fill="#F7D046" stroke="#FFFFFF" stroke-width="3"/><circle cx="24" cy="27" r="3" fill="#3A2F0B"/><circle cx="40" cy="27" r="3" fill="#3A2F0B"/><path d="M21 37a12 12 0 0 0 22 0" fill="none" stroke="#3A2F0B" stroke-width="3.5" stroke-linecap="round"/>',
    wink: '<circle cx="32" cy="32" r="24" fill="#2F7FD8" stroke="#FFFFFF" stroke-width="3"/><path d="M20 27h7" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round"/><circle cx="40" cy="27" r="3" fill="#FFFFFF"/><path d="M22 38c6 5 14 5 20 0" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round"/>',
    think: '<circle cx="32" cy="32" r="24" fill="#F08A24" stroke="#FFFFFF" stroke-width="3"/><circle cx="24" cy="28" r="3" fill="#FFFFFF"/><circle cx="40" cy="28" r="3" fill="#FFFFFF"/><path d="M24 41h16" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round"/>',
    worry: '<circle cx="32" cy="32" r="24" fill="#A879E0" stroke="#FFFFFF" stroke-width="3"/><circle cx="24" cy="29" r="3" fill="#FFFFFF"/><circle cx="40" cy="29" r="3" fill="#FFFFFF"/><path d="M23 43c5-5 13-5 18 0" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round"/>',
    up: '<rect x="10" y="10" width="44" height="44" rx="22" fill="#33B27E" stroke="#FFFFFF" stroke-width="3"/><path d="M32 44V22M22 31l10-10 10 10" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
    down: '<rect x="10" y="10" width="44" height="44" rx="22" fill="#E06C5C" stroke="#FFFFFF" stroke-width="3"/><path d="M32 20v22M22 33l10 10 10-10" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
    star: '<path d="m32 6 8 16 18 3-13 12 3 18-16-8-16 8 3-18L6 25l18-3z" fill="#F7C531" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round"/>',
    rocket: '<path d="M44 8c-14 2-24 14-26 28l10 10c14-2 26-12 28-26z" fill="#E45FA5" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round"/><circle cx="40" cy="24" r="5" fill="#FFFFFF"/><path d="M18 36 9 40l6 9 4-9M28 46l-4 9 9-6" fill="#E45FA5" stroke="#FFFFFF" stroke-width="2.5" stroke-linejoin="round"/>',
    megaphone: '<rect x="6" y="6" width="52" height="52" rx="12" fill="#1C1C1C"/><path d="M16 28v8h6l16 8V20l-16 8z" fill="#FFFFFF"/><path d="M44 26a7 7 0 0 1 0 12" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round"/>',
    pen: '<rect x="6" y="6" width="52" height="52" rx="12" fill="#5A58DE"/><path d="M38 16 48 26 26 48H16V38z" fill="#FFFFFF"/>',
    camera: '<rect x="6" y="6" width="52" height="52" rx="12" fill="#117A80"/><rect x="14" y="22" width="36" height="24" rx="4" fill="#FFFFFF"/><circle cx="32" cy="34" r="7" fill="#117A80"/><path d="M24 22l3-5h10l3 5" fill="#FFFFFF"/>',
    chart: '<rect x="6" y="6" width="52" height="52" rx="12" fill="#C23C86"/><path d="M18 44V34M28 44V24M38 44V30M48 44V18" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>',
    calendar: '<rect x="6" y="6" width="52" height="52" rx="12" fill="#8443D0"/><rect x="15" y="18" width="34" height="30" rx="4" fill="#FFFFFF"/><path d="M15 27h34" stroke="#8443D0" stroke-width="3"/><path d="M24 34h4M36 34h4M24 41h4" stroke="#8443D0" stroke-width="3" stroke-linecap="round"/>',
    target: '<circle cx="32" cy="32" r="25" fill="#1B8253"/><circle cx="32" cy="32" r="16" fill="#FFFFFF"/><circle cx="32" cy="32" r="8" fill="#1B8253"/>'
  };

  function icon(name, size, extraClass) {
    const body = P[name] || P.info;
    const s = size || 16;
    return `<svg class="od-icon${extraClass ? ' ' + extraClass : ''}" style="--od-icon-size:${s}px" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
  }
  function sticker(name) {
    return `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">${STICKERS[name] || ''}</svg>`;
  }
  /* gtmworks mark: own artwork — a rounded square with a rising step line */
  function mark() {
    return '<svg class="mark" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="1" y="1" width="18" height="18" rx="5" fill="currentColor"/><path d="M5 13.5h3.25v-3.5h3.5V6.5H15" fill="none" stroke="var(--topbar-user-bg, var(--topbar-bg))" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  window.GWIcons = { paths: P, stickers: STICKERS, icon, sticker, mark };
})();
