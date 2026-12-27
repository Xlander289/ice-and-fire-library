/* ui.js — icons and small DOM building blocks used by every view. */

export const ICON = {
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>`,
  book: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 5.5v15"/></svg>`,
  tv: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="13" rx="2.5"/><path d="m8 3 4 3 4-3"/></svg>`,
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5S15 16.4 15.6 20"/><path d="M16 5.3a3.2 3.2 0 0 1 0 5.4"/><path d="M18 14.8c1.9.7 3.1 2.5 3.5 5.2"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 5.8v5.7c0 4.4 3 8 7.5 9.5 4.5-1.5 7.5-5.1 7.5-9.5V5.8z"/></svg>`,
  pin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>`,
  reader: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h7a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H3z"/><path d="M21 5h-7a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h7z"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9z"/><path d="M18.5 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg>`,
  info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.9" r=".9" fill="currentColor"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>`,
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
  upload: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M4 16v3.5h16V16"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9.5 7V4.5h5V7M6 7l1 13h10l1-13"/></svg>`,
  send: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12 20 4l-7 16-2.5-6.5z"/></svg>`,
  stop: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4.5h-4.5"/></svg>`,
  external: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5.5H4.5V6H10"/></svg>`,
  gear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M4.5 12H2.1M21.9 12h-2.4M6.2 6.2 4.5 4.5M19.5 19.5l-1.7-1.7M17.8 6.2l1.7-1.7M4.5 19.5l1.7-1.7"/></svg>`,
  chevron: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>`,
  mic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>`,

  /* ---- v2 additions (Lucide-style, 24px grid) ---- */
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>`,
  sidebar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M9 3v18"/></svg>`,
  sidebarClose: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/></svg>`,
  sidebarOpen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/></svg>`,
  user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  userPlus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>`,
  logIn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5"/><path d="M15 12H3"/></svg>`,
  logOut: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.1a1.8 1.8 0 0 0 1.55-.87l.55-.86A1.8 1.8 0 0 1 11.25 3.4h1.5a1.8 1.8 0 0 1 1.55.87l.55.86A1.8 1.8 0 0 0 16.4 6h1.1A2.5 2.5 0 0 1 20 8.5v9A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.4"/></svg>`,
  pencil: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M16.5 3.5a2.83 2.83 0 0 1 4 4L7 21l-4.5 1 1-4.5z"/><path d="m14 6 4 4"/></svg>`,
  image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="8.5" cy="8.5" r="1.8"/><path d="m21 15-4.2-4.2a2 2 0 0 0-2.83 0L6 19"/></svg>`,
  palette: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.9-.9 1.9-1.9 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3a1.9 1.9 0 0 1 1.9-1.9h2.1A4.1 4.1 0 0 0 21 10.5C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11.5" r="1" fill="currentColor" stroke="none"/><circle cx="10.5" cy="7.8" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="7.8" r="1" fill="currentColor" stroke="none"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h8M16.5 6H20M4 12h2.5M11 12h9M4 18h10M18.5 18H20"/><circle cx="14.2" cy="6" r="2.2"/><circle cx="8.7" cy="12" r="2.2"/><circle cx="16.2" cy="18" r="2.2"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>`,
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 17v3h16v-3"/></svg>`,
  key: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4"/><path d="m10.4 12.6 8.6-8.6 2 2-1.5 1.5 1.6 1.6-2.4 2.4-1.6-1.6-1.9 1.9"/></svg>`,
  bot: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3.5"/><path d="M12 4.6V8"/><circle cx="12" cy="3.2" r="1.3"/><circle cx="9" cy="14" r="1.1" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.1" fill="currentColor" stroke="none"/><path d="M2.5 13v3M21.5 13v3"/></svg>`,
  volume: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 8.5H3.5v7h3L11 19z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a8 8 0 0 1 0 11"/></svg>`,
  volumeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.5 8.5H3.5v7h3L11 19z"/><path d="m16 10 4 4M20 10l-4 4"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5 10-11"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>`,
  minus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5"/></svg>`,
  monitor: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2.5"/><path d="M8 20h8M12 16v4"/></svg>`,
  server: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2.5"/><rect x="3" y="13" width="18" height="7" rx="2.5"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>`,
  globe: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.5 4 5.6 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.6-4-9s1.4-6.5 4-9z"/></svg>`,
  save: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h11l3.5 3.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M8 3v6h8V3"/><rect x="7.5" y="13" width="9" height="6" rx="1"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
  type: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5V4.5h16v2"/><path d="M12 4.5V20"/><path d="M9 20h6"/></svg>`,
  shieldCheck: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 5.8v5.7c0 4.4 3 8 7.5 9.5 4.5-1.5 7.5-5.1 7.5-9.5V5.8z"/><path d="m9 12 2.2 2.2L15.5 10"/></svg>`,
  spark2: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3 11 7.5 15.5 9 11 10.5 9.5 15 8 10.5 3.5 9 8 7.5z"/><path d="M18 13.5l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/></svg>`,

  /* ---- audio: music & sounds ---- */
  music: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>`,
  musicOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V9"/><path d="M9 5.2 20 3v7"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3" opacity=".45"/><path d="m3 3 18 18"/></svg>`,
  audioLines: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3"/></svg>`,
  play: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7.5 4.8a1 1 0 0 1 1.5-.87l10 7.2a1 1 0 0 1 0 1.74l-10 7.2a1 1 0 0 1-1.5-.87z"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="6.5" y="4.5" width="4" height="15" rx="1.2"/><rect x="13.5" y="4.5" width="4" height="15" rx="1.2"/></svg>`,
  wind: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2"/><path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/></svg>`,
  flame: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>`,
  cloudRain: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.24"/><path d="M16 14v6M8 14v6M12 16v6"/></svg>`,
  disc: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.4"/><path d="M12 3a9 9 0 0 1 9 9"/></svg>`,

  /* ---- reader: bookmarks, notes, read-aloud, full screen ---- */
  bookmark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4.5h11a.5.5 0 0 1 .5.5v14.5l-6-4-6 4V5a.5.5 0 0 1 .5-.5z"/></svg>`,
  bookmarkFill: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4.5h11a.5.5 0 0 1 .5.5v14.5l-6-4-6 4V5a.5.5 0 0 1 .5-.5z"/></svg>`,
  notes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5v4h4"/><path d="M9 12h6M9 15.5h4"/></svg>`,
  headphones: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.5" y="13" width="4.5" height="7.5" rx="2.2"/><rect x="17" y="13" width="4.5" height="7.5" rx="2.2"/></svg>`,
  expand: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg>`,
  shrink: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg>`,
  insights: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20h17"/><path d="M6.5 20v-7M11 20V6M15.5 20v-9.5M20 20v-4.5"/></svg>`,
  quote: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 6C6.5 7.4 4.8 10 4.8 13.2c0 2.6 1.5 4.3 3.7 4.3 1.9 0 3.3-1.3 3.3-3.2 0-1.7-1.2-3-2.9-3-.3 0-.6 0-.8.1.3-1.4 1.3-2.6 2.8-3.4z"/><path d="M19.4 6c-3 1.4-4.7 4-4.7 7.2 0 2.6 1.5 4.3 3.7 4.3 1.9 0 3.3-1.3 3.3-3.2 0-1.7-1.2-3-2.9-3-.3 0-.6 0-.8.1.3-1.4 1.3-2.6 2.8-3.4z"/></svg>`,

  /* ---- tags ---- */
  quill: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z"/><path d="M16 8 2 22"/><path d="M17.5 15H9"/></svg>`,
  hash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/></svg>`,
  tag: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.4" cy="7.4" r="1" fill="currentColor" stroke="none"/></svg>`,

  /* ---- the writing workspace (v13) ---- */
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 2"/></svg>`,
  target: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.2"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/></svg>`,
  up: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>`,
  down: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg>`,
  history: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5V9H8"/><path d="M12 8v4.4l3 1.8"/></svg>`,
  star: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3.4l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17.2l-5.4 2.9 1.1-6.1L3.2 9.8l6.1-.8z"/></svg>`,
  message: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h16v10.5H10l-4.5 4v-4H4z"/><path d="M8 9.5h8M8 12.5h5"/></svg>`,
  pages: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3.5" width="11" height="14" rx="1.6"/><path d="M8 20.5h10a2 2 0 0 0 2-2V7.5"/><path d="M7 8h5M7 11.5h5"/></svg>`,
  retry: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 2.6-6.4"/><path d="M3 4v5h5"/></svg>`,
  cont: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5v6a4 4 0 0 0 4 4h11"/><path d="m15 11 4 4-4 4"/></svg>`,

  /* ---- media (v28) ---- */
  imageGen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6.5A2.5 2.5 0 0 1 6 4h7"/><path d="M3.5 6.5v11A2.5 2.5 0 0 0 6 20h8"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 4.5-4.2a1.6 1.6 0 0 1 2.2 0l2.6 2.4"/><path d="M18 2.5l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/><path d="M21.5 14.5l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6z"/></svg>`,
  paperclip: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5 12.3 19.2a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/></svg>`,
  exportOut: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="m8 7 4-4 4 4"/><path d="M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/></svg>`,
};

import { esc, initials, toast } from "./core.js";
import { coverArt, charArtByName } from "./art.js";

export function pageHead(title, sub, rightHtml = "") {
  return `<div class="pagehead"><div class="t"><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div><span class="grow"></span>${rightHtml}</div>`;
}
export function errorBox(err, retryAttr = "") {
  return `<div class="errorbox" role="alert"><p><b>Couldn't load this section.</b><br>${esc(err && err.message || err)}</p>
    ${retryAttr ? `<button class="btn sm ghost" ${retryAttr}>Retry</button> ` : ""}<button class="btn sm ghost" onclick="location.reload()">Reload</button></div>`;
}
export function emptyBox(msg, actionHtml = "") {
  return `<div class="empty">${esc(msg)}${actionHtml ? `<div style="margin-top:12px">${actionHtml}</div>` : ""}</div>`;
}
export function chip(text, cls = "", hrefTo = "") {
  return hrefTo ? `<a class="chip ${cls}" href="${hrefTo}">${esc(text)}</a>` : `<span class="chip ${cls}">${esc(text)}</span>`;
}
export function coverHtml(book, alt = "") {
  const src = book && (book.coverLocal || book.coverUrl);
  const title = esc(alt);
  // the patterned "no cover" plate always sits underneath: if the picture fails it is simply removed and the plate shows
  const plate = `<div class="nocover"><span class="big">✦</span><span class="t">${title}</span></div>`;
  if (src) return `<div class="coverwrap">${plate}<img src="${esc(src)}" alt="${esc(alt || "Cover")}" width="240" height="360" loading="lazy" decoding="async" draggable="false" onerror="this.remove()"></div>`;
  // no uploaded cover yet → one of four painted covers from the shared pool, with the title set over it
  const a = coverArt((book && (book.id || book.title)) || alt || "untitled");
  return `<div class="coverwrap artcov">${plate}<img src="${esc(a.src)}" alt="" width="${a.w}" height="${a.h}" loading="lazy" decoding="async" draggable="false" onerror="this.remove()"><span class="covttl">${title}</span></div>`;
}
/* Every avatar has a picture: the real one when it exists, otherwise the character's own portrait from the pool. */
export function avatarHtml(name, img, cls = "") {
  const src = img || charArtByName(name).src;
  return `<span class="avatar ${cls}"><span class="initials">${esc(initials(name))}</span><img src="${esc(src)}" alt="" width="240" height="360" loading="lazy" decoding="async" draggable="false" onerror="this.remove()"></span>`;
}
export function portraitTile(name, img, hrefTo, art = null) {
  const src = img || (art && art.src) || charArtByName(name).src;
  const inner = `<div class="ptile"><img src="${esc(src)}" alt="" width="${(art && art.w) || 240}" height="${(art && art.h) || 360}" loading="lazy" decoding="async" draggable="false"></div>
    <div class="body"><h3>${esc(name)}</h3></div>`;
  return hrefTo ? `<a class="card click" href="${hrefTo}">${inner}</a>` : `<div class="card">${inner}</div>`;
}

/* Progressive rendering for long lists: renders chunks as the sentinel scrolls into view. */
export function chunkList(container, items, renderItem, { chunk = 48 } = {}) {
  container.innerHTML = "";
  let i = 0;
  const sentinel = document.createElement("div");
  sentinel.style.height = "1px";
  let io = null;
  function more() {
    if (i >= items.length) { sentinel.remove(); io && io.disconnect(); return; }
    const frag = document.createDocumentFragment();
    const end = Math.min(i + chunk, items.length);
    for (; i < end; i++) { const d = document.createElement("div"); d.innerHTML = renderItem(items[i], i); frag.appendChild(d.firstElementChild || d); }
    if (sentinel.parentNode === container) container.insertBefore(frag, sentinel); else container.appendChild(frag);
    if (i < items.length && sentinel.parentNode !== container) { container.appendChild(sentinel); io.observe(sentinel); }
  }
  io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: "600px" });
  more();
}

/* ---------- layers: modal / palette ---------- */
let layerStack = [];
export function openLayer(html, { onMount, className = "layer", onClose } = {}) {
  const layer = document.createElement("div");
  layer.className = className;
  layer.innerHTML = html;
  const host = document.getElementById("layers");
  const shell = document.getElementById("shell");
  [...host.children].forEach(c => { c.inert = true; });   // the layer underneath can't be reached by Tab
  host.appendChild(layer);
  if (shell) shell.inert = true;                          // nor can the page behind the layers
  const close = () => {
    layer.remove();
    layerStack = layerStack.filter(l => l !== close);
    if (!layerStack.length && shell) shell.inert = false;
    [...host.children].forEach(c => { c.inert = false; });
    if (prevFocus && prevFocus.isConnected && (!document.activeElement || document.activeElement === document.body || layer.contains(document.activeElement))) {
      try { prevFocus.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }
    onClose && onClose();
  };
  layer.addEventListener("mousedown", e => { if (e.target === layer) close(); });
  const prevFocus = document.activeElement;
  layerStack.push(close);
  document.addEventListener("keydown", function escKey(e) { if (e.key === "Escape" && layerStack[layerStack.length - 1] === close) { close(); document.removeEventListener("keydown", escKey); prevFocus && prevFocus.focus && prevFocus.focus(); } });
  // Tab stays inside the top layer
  layer.addEventListener("keydown", e => {
    if (e.key !== "Tab") return;
    const f = [...layer.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
      .filter(el => el.getClientRects().length && !el.hidden && el.getAttribute("aria-hidden") !== "true" && !el.closest("[inert]"));
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1], cur = document.activeElement;
    if (!layer.contains(cur)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
    if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
  });
  onMount && onMount(layer, close);
  /* the first visible control in the sheet body gets the focus (not a hidden input, not the head's icon buttons);
     never steal a focus the sheet already set */
  const usable = el => !!el && !el.hidden && el.type !== "hidden" && el.getAttribute("aria-hidden") !== "true" && !el.closest("[hidden]") && el.getClientRects().length > 0;
  const focusable = [...layer.querySelectorAll(".sheetbody input, .sheetbody textarea, .sheetbody select, .sheetbody button")].find(usable)
    || [...layer.querySelectorAll("input,textarea,button")].find(usable);
  if (focusable) setTimeout(() => { if (layer.isConnected && !layer.contains(document.activeElement)) { try { focusable.focus(); } catch (e) { /* noop */ } } }, 30);
  return close;
}
export function closeTopLayer() { const c = layerStack[layerStack.length - 1]; if (c) c(); }
export function confirmDialog(title, text, onYes, yesLabel = "Delete") {
  openLayer(`<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <h3>${esc(title)}</h3><p class="small">${esc(text)}</p>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-no>Cancel</button><button class="btn danger" data-yes>${esc(yesLabel)}</button></div></div>`,
    { onClose: () => { }, onMount(layer, close) {
      layer.querySelector("[data-no]").onclick = close;
      layer.querySelector("[data-yes]").onclick = () => { close(); onYes(); };
    } });
}
export { toast };

/* ---------- motion: ripples, count-ups (skipped when the reader asked for less motion) ---------- */
let fxOn = false;
const fxReduce = () => {
  try { return document.documentElement.dataset.motion === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
};
function countUp(el) {
  const raw = el.getAttribute("data-count") || el.textContent;
  const m = String(raw).match(/([\d,]+)/);
  if (!m) return;
  const target = Number(m[1].replace(/,/g, ""));
  if (!target) return;
  const prefix = String(raw).slice(0, m.index), suffix = String(raw).slice(m.index + m[1].length);
  const dur = 780, t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / dur);
    el.textContent = prefix + Math.round(target * (1 - Math.pow(1 - k, 3))).toLocaleString("en-US") + suffix;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
export function initFx() {
  if (fxOn) return;
  fxOn = true;
  const RIP = ".btn, .iconbtn, .tile, .tgchip, .chip.btnlike, .stat, .listrow, .epcard, .card.click";
  document.addEventListener("pointerdown", e => {
    if (fxReduce() || !(e.target instanceof Element)) return;
    const el = e.target.closest(RIP);
    if (!el || el.disabled || el.classList.contains("no-rip")) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const d = Math.max(r.width, r.height) * 1.5;
    const sp = document.createElement("span");
    sp.className = "fxrip";
    sp.style.width = sp.style.height = d + "px";
    sp.style.left = (e.clientX - r.left - d / 2) + "px";
    sp.style.top = (e.clientY - r.top - d / 2) + "px";
    el.classList.add("fxrip-host");
    el.appendChild(sp);
    setTimeout(() => sp.remove(), 520);
  }, { passive: true });
  const io = "IntersectionObserver" in window ? new IntersectionObserver(es => {
    for (const en of es) if (en.isIntersecting) { io.unobserve(en.target); countUp(en.target); }
  }, { threshold: 0.35 }) : null;
  const scan = () => {
    document.querySelectorAll("[data-count]:not([data-counted])").forEach(el => {
      el.setAttribute("data-counted", "1");
      if (io && !fxReduce()) io.observe(el);
    });
  };
  scan();
  const host = document.getElementById("view") || document.body;
  new MutationObserver(() => scan()).observe(host, { childList: true, subtree: true });
}
