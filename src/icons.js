// Local symbols on a 20-unit grid. Ink, secondary planes and outlines all
// inherit the control's colour, including the accent of a user theme.
const iconPaths = {
    // Notes and workspace
    'brand': '<path d="M5 1.8h7l4.3 4.4v10A2 2 0 0 1 14.3 18H5a2 2 0 0 1-2-2V3.8a2 2 0 0 1 2-2ZM11.5 2v3A1.5 1.5 0 0 0 13 6.5h3"/>',
    'compose': '<path d="M9 3H5.4Q2 3 2 6.4v8.2Q2 18 5.4 18h8.2q3.4 0 3.4-3.4V11" fill="currentColor" fill-opacity=".09"/><path d="m7.2 12.9.7-3L15.5 2a1.7 1.7 0 0 1 2.4 2.4L10 12.2Z" fill="currentColor" fill-opacity=".2"/><path d="m14.1 3.6 2.2 2.2"/>',
    'file': '<path d="M11 1.7H6.1Q3.5 1.7 3.5 4.3v11.4q0 2.6 2.6 2.6h7.8q2.6 0 2.6-2.6V7.2Z" fill="currentColor" fill-opacity=".1"/><path d="M10.8 2v3.2q0 2 2 2H16M6.7 10.1h6.6M6.7 13.5h4.5"/>',
    'markdown': '<path d="M11.5 1.5H6q-2.6 0-2.6 2.6v11.8q0 2.6 2.6 2.6h8q2.6 0 2.6-2.6V6.6Z" fill="currentColor" fill-opacity=".12"/><path d="M11.5 2v3.2q0 1.4 1.4 1.4H16M7 14.6V9.4l3 3.8 3-3.8v5.2" stroke-width="1.7"/>',
    'book': '<rect x="3" y="2" width="14" height="16" rx="2.8" fill="currentColor" fill-opacity=".1"/><path d="M6.6 2.4v15.2M2 6h2m-2 4h2m-2 4h2"/><path d="M10 2.4v7.1l2-1.6 2 1.6V2.4" fill="currentColor" stroke="none"/>',
    'windows': '<path d="M2 7.3v7.5Q2 18 5.2 18H13"/><rect x="5.6" y="2.3" width="12.6" height="12.1" rx="2.6" fill="currentColor" fill-opacity=".11"/><path d="M9.3 8.3h5.2m-2.6-2.6v5.2"/>',
    'documents': '<path d="M2.4 6.6v8.5q0 2.9 2.9 2.9h7.4"/><rect x="5.7" y="2" width="11.9" height="12.7" rx="2.5" fill="currentColor" fill-opacity=".1"/><path d="M8.7 6.2h5.9m-5.9 3.6h4"/>',
    'folder': '<path d="M1.7 8.1V5q0-2.1 2.2-2.1h3.4c1.4 0 1.8 2.3 3.2 2.3h5.7q2 0 2 2v1"/><path d="M1.7 8.1h16.6v6.2q0 2.8-2.8 2.8h-11q-2.8 0-2.8-2.8Z" fill="currentColor" fill-opacity=".16"/>',
    'save': '<path d="M2 10.8v4.4q0 2.6 2.6 2.6h10.8q2.6 0 2.6-2.6v-4.4h-3.2l-1.8 3H7l-1.8-3Z" fill="currentColor" fill-opacity=".16"/><path d="M10 1.8v8.3M6.6 6.8l3.4 3.4 3.4-3.4" stroke-width="1.8"/>',
    'download': '<path d="M10 2v10.6m-4.5-4.5 4.5 4.6 4.5-4.6M2.5 14.1v1.4q0 2.1 2.1 2.1h10.8q2.1 0 2.1-2.1v-1.4"/>',
    'drawing': '<path d="M2 15.8c1.8-4.3 4.6-5.1 3.6-.7-.7 3.3 2.7 1.5 4.4.4 2.4-1.4 3.6 1.8 7.7.2"/><path d="m8 12.4 1.1-3.8 6-6.1c1.9-1.8 4.4 1 2.7 2.7l-6 6.1Z" fill="currentColor" fill-opacity=".17"/><path d="m13.7 4 2.6 2.6"/>',
    'calendar': '<rect x="2" y="3.3" width="16" height="14.6" rx="3" fill="currentColor" fill-opacity=".08"/><path d="M2.4 7.4h15.2M6.1 1.7v3.2m7.8-3.2v3.2"/><path d="M6 11h.1m3.9 0h.1m3.9 0h.1M6 14.4h.1m3.9 0h.1" stroke-width="2.2"/>',
    'refresh': '<path d="M3.3 8.3a7 7 0 0 1 12-3L17 7.1M17 3v4.2h-4.2M16.7 11.7a7 7 0 0 1-12 3L3 12.9M3 17v-4.2h4.2"/>',
    'assistant': '<path d="M17.9 9.5c0 4.1-3.4 7.1-7.9 7.1-1 0-1.9-.1-2.7-.4l-4.1 1.7.9-3.8a6.6 6.6 0 0 1-2-4.6c0-4 3.4-7.2 7.9-7.2s7.9 3.2 7.9 7.2Z" fill="currentColor" fill-opacity=".1"/><path d="M10 4.8q.6 4 4.8 4.6-4.2.6-4.8 4.6-.6-4-4.8-4.6 4.2-.6 4.8-4.6Z" fill="currentColor" stroke="none"/>',
    'sparkles': '<path d="M7.8 3.4Q8.7 9 14 10q-5.3 1-6.2 6.6Q7 11 1.6 10q5.4-1 6.2-6.6Z" fill="currentColor" fill-opacity=".2"/><path d="M15.5 1.8v5.4M12.8 4.5h5.4m-2.7 8.3V17m-2.1-2.1h4.2"/>',

    // Modes and preferences
    'edit': '<path d="M2.4 17.6 3.5 13 14 2.5a1.8 1.8 0 0 1 2.6 0l.9.9a1.8 1.8 0 0 1 0 2.6L7 16.5Z" fill="currentColor" fill-opacity=".12"/><path d="m12.4 4.1 3.5 3.5M3.6 13l3.5 3.4"/>',
    'live': '<path d="M2 6V3.8h10V6M7 4.2v11.9M4.6 16.1h4.8" stroke-width="1.8"/><path d="M12.1 9h6m-6 3.5h4.1m-4.1 3.6h5.2"/>',
    'columns': '<rect x="1.7" y="3" width="16.6" height="14" rx="3.2"/><path d="M10 3v14"/><path d="M10 3.4H5Q2 3.4 2 6.5v7q0 3.1 3 3.1h5Z" fill="currentColor" fill-opacity=".22" stroke="none"/>',
    'eye': '<path d="M1.2 10S4.3 4.1 10 4.1s8.8 5.9 8.8 5.9-3.1 5.9-8.8 5.9S1.2 10 1.2 10Z"/><circle cx="10" cy="10" r="3" fill="currentColor" stroke="none"/><circle cx="11" cy="9" r=".75" fill="var(--card-bg)" stroke="none"/>',
    'settings': '<path d="M8.63 3.54L8.84 1.73 11.16 1.73 11.37 3.54A6.6 6.6 0 0 1 13.59 4.46L15.03 3.33 16.67 4.97 15.54 6.41A6.6 6.6 0 0 1 16.46 8.63L18.27 8.84 18.27 11.16 16.46 11.37A6.6 6.6 0 0 1 15.54 13.59L16.67 15.03 15.03 16.67 13.59 15.54A6.6 6.6 0 0 1 11.37 16.46L11.16 18.27 8.84 18.27 8.63 16.46A6.6 6.6 0 0 1 6.41 15.54L4.97 16.67 3.33 15.03 4.46 13.59A6.6 6.6 0 0 1 3.54 11.37L1.73 11.16 1.73 8.84 3.54 8.63A6.6 6.6 0 0 1 4.46 6.41L3.33 4.97 4.97 3.33 6.41 4.46A6.6 6.6 0 0 1 8.63 3.54Z" fill="currentColor" fill-opacity=".08"/><circle cx="10" cy="10" r="3.1"/>',
    'keyboard': '<rect x="1.3" y="3.6" width="17.4" height="12.8" rx="2.6"/><path d="M4.7 7h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1M4.7 10h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1M6.8 13h6.4" stroke-width="1.8"/>',
    'extensions': '<rect x="2" y="2" width="6.3" height="6.3" rx="1.6"/><rect x="2" y="11.7" width="6.3" height="6.3" rx="1.6"/><rect x="11.7" y="11.7" width="6.3" height="6.3" rx="1.6"/><path d="M15 2v6m-3-3h6"/>',
    'palette': '<path d="M18.1 9.5c0-4.4-3.6-7.4-8-7.4a8 8 0 0 0 0 16c2.6 0 3.3-1.6 2.3-3.4-.7-1.2.1-2.4 1.7-2.4 2.1 0 4-.6 4-2.8Z" fill="currentColor" fill-opacity=".09"/><path d="M5.5 10.6h.1m1.6-3.8h.1m3.7-1h.1m3.2 2.5h.1" stroke-width="2.5"/>',
    'sliders': '<path d="M2 6h2m4.7 0H18M2 14h9.3m4.7 0h2"/><circle cx="6.4" cy="6" r="2.2"/><circle cx="13.6" cy="14" r="2.2"/>',
    'sun': '<circle cx="10" cy="10" r="4" fill="currentColor" fill-opacity=".16"/><path d="M10 1.5v1.7m0 13.6v1.7M1.5 10h1.7m13.6 0h1.7M4 4l1.2 1.2m9.6 9.6L16 16M4 16l1.2-1.2m9.6-9.6L16 4"/>',
    'moon': '<path d="M17.6 11.5A7.8 7.8 0 0 1 8.5 2.4a7.8 7.8 0 1 0 9.1 9.1Z" fill="currentColor" fill-opacity=".12"/>',

    // Formatting and notebook actions
    'heading': '<path d="M2.5 4v12m8-12v12m-8-6h8m3.5.6 2.6-1.7V16" stroke-width="1.9"/>',
    'proofread': '<path d="M2 4.5h9M2 9h6M2 13.5h3.5" opacity=".8"/><path d="m8 13 3.2 3.1L18 8.3" stroke-width="2"/>',
    'translate': '<path d="M2 4.5h10M7 2v2.5m3 0c-.5 4.2-3.3 7.3-7.6 9.2M4.6 7.5a15 15 0 0 0 4.5 4"/><path d="m10.5 17.5 3.8-10 3.8 10m-6.3-3.1h5" stroke-width="1.7"/>',
    'bold': '<path d="M5.4 10V3.5h5.3a3.1 3.1 0 0 1 0 6.2H5.4h5.9a3.4 3.4 0 0 1-.2 6.8H5.4V10"/>',
    'italic': '<path d="M8 3.7h7.2M4.8 16.3H12M12.1 4 7.9 16"/>',
    'strike': '<path d="M14.2 6.1c-.4-1.9-2-2.9-4.2-2.9-2.4 0-4.3 1.1-4.3 3.1 0 1.5.8 2.3 2.5 2.9m4.3 1.6c1.3.6 1.9 1.5 1.9 2.7 0 2.1-1.9 3.3-4.4 3.3-2.6 0-4.3-1.1-4.7-3.1M2 10h16"/>',
    'underline': '<path d="M5.2 3v6a4.8 4.8 0 0 0 9.6 0V3M4 17h12"/>',
    'list': '<path d="M7.7 4.5H18m-10.3 5.5H18m-10.3 5.5H18"/><path d="M2.9 4.5H3M2.9 10H3m-.1 5.5H3" stroke-width="3"/>',
    'sort': '<path d="M2 4.5h9.5M2 9h6.5M2 13.5h3.5M14.7 3v14m-3.6-3.7 3.6 3.7 3.6-3.7"/>',
    'check-square': '<rect x="2.3" y="2.3" width="15.4" height="15.4" rx="4" fill="currentColor" fill-opacity=".08"/><path d="m6 10.1 2.6 2.8 5.5-6" stroke-width="1.9"/>',
    'quote': '<path d="M2.2 10.7q0-5.2 6-7l.5 1.8Q5 7 5 9.5h3.5v6H2.2Zm9 0q0-5.2 6-7l.5 1.8Q14 7 14 9.5h3.5v6h-6.3Z" fill="currentColor" stroke="none"/>',
    'link': '<path d="m9.4 5.1 1.8-1.8a4 4 0 0 1 5.6 5.6L14 11.7a4 4 0 0 1-5.6 0m3.2-3.4a4 4 0 0 0-5.6 0l-2.8 2.8a4 4 0 0 0 5.6 5.6l1.8-1.8"/>',
    'image': '<rect x="1.6" y="3" width="16.8" height="14" rx="3"/><circle cx="6" cy="7.5" r="1.7" fill="currentColor" stroke="none"/><path d="m2 14.7 4-4 3.1 2.9 4.7-5.1 4.3 4.8V15l-1.6 1.6H4Z" stroke-linejoin="round" fill="currentColor" fill-opacity=".12"/>',
    'code': '<path d="m6.3 4.8-5 5.2 5 5.2m7.4-10.4 5 5.2-5 5.2"/>',
    'sup': '<path d="m2.2 7.4 7.4 9m0-9-7.4 9m10.2-12c.5-2.6 5.1-2.4 5.1.1 0 1.8-3.9 2.8-5 5h5.2"/>',
    'sub': '<path d="m2.2 3.6 7.4 9m0-9-7.4 9m10.2-.3c.5-2.6 5.1-2.4 5.1.1 0 1.8-3.9 2.8-5 5h5.2"/>',
    'bulb': '<path d="M7 14.7c0-4.1-3-3.7-3-7.2a6 6 0 0 1 12 0c0 3.5-3 3.1-3 7.2Zm1 3.1h4M10 14V9.5M8 8l2 1.7L12 8"/>',
    'play': '<path d="M5 3.8q0-1.6 1.4-.8l10.1 6.2q1.3.8 0 1.6L6.4 17q-1.4.8-1.4-.8Z" fill="currentColor" fill-opacity=".16"/>',
    'stop': '<rect x="3.4" y="3.4" width="13.2" height="13.2" rx="3.2" fill="currentColor" stroke="none"/>',

    // Navigation and controls
    'menu': '<path d="M2.3 5.1h15.4m-15.4 5h15.4m-15.4 5H13"/>',
    'plus': '<path d="M10 2.9v14.2M2.9 10h14.2" stroke-width="1.85"/>',
    'close': '<path d="m4.3 4.3 11.4 11.4m0-11.4L4.3 15.7"/>',
    'check': '<path d="m2.8 10.1 4.8 5 9.6-10.4" stroke-width="2"/>',
    'more': '<path d="M3.8 10h.1m6.1 0h.1m6.1 0h.1" stroke-width="3.4"/>',
    'chevron': '<path d="m7 4 6.1 6L7 16"/>',
    'chevron-up': '<path d="m4 13 6-6.1 6 6.1"/>',
    'chevron-down': '<path d="m4 7 6 6.1L16 7"/>',
    'send': '<path d="M10 17V3M4 9l6-6.1L16 9" stroke-width="2.1"/>',
    'copy': '<path d="M13.5 4.2v-.4Q13.5 2 11.4 2H4.1Q2 2 2 4.1v7.3q0 2.1 1.8 2.1h.4"/><rect x="6" y="6" width="12" height="12" rx="2.4" fill="currentColor" fill-opacity=".12"/>',
    'history': '<path d="M2.6 7.5a7.6 7.6 0 1 1 .5 6M2 3.8l.2 4.3L6.6 8M10 5.7v4.7l3 1.9"/>',
    'expand': '<path d="M11.5 3H17v5.5M8.5 17H3v-5.5M17 3l-5.6 5.6M3 17l5.6-5.6"/>',
    'collapse': '<path d="M17 8.3h-5.3V3M3 11.7h5.3V17M11.7 8.3l6-6m-9.4 9.4-6 6"/>',
    'pin': '<path d="M6.2 2h7.6l-.6 5.9 2.6 3v1.3H4.2v-1.3l2.6-3Z" fill="currentColor" fill-opacity=".14"/><path d="M10 12.2v6"/>',
    'trash': '<path d="M2.1 5h15.8m-11 0 .4-2.6h5.4l.4 2.6m-9.2.3.6 10.3q.1 2.3 2.3 2.3h6.4q2.2 0 2.3-2.3l.6-10.3M8 8.3v6m4-6v6"/>',
    'info': '<circle cx="10" cy="10" r="8.1"/><path d="M8.5 9h1.8v5h1.3M8.5 14h1.8"/><circle cx="10" cy="5.8" r="1.1" fill="currentColor" stroke="none"/>',
    'external': '<path d="M11 2.6h6.4V9m0-6.4L9 11m-1-7H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-3"/>',
    'search': '<circle cx="8.3" cy="8.3" r="6.1"/><path d="m13 13 4.8 4.8" stroke-width="2.2"/>'
};

function icon(name) {
    const symbol = Object.hasOwn(iconPaths, name) ? iconPaths[name] : iconPaths.file;
    return `<svg class="icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${symbol}</svg>`;
}
document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = icon(element.dataset.icon); });
});
