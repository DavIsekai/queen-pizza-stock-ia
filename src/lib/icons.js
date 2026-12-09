/**
 * Iconografia SVG vectorial limpia (stroke-width="1.75", sin emojis).
 */

function svgWrap(paths, className = 'w-4 h-4') {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export const icons = {
  mail: (cls = 'w-4 h-4') =>
    svgWrap(
      '<rect width="20" height="16" x="2" y="4" rx="2"></rect><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path>',
      cls
    ),
  lock: (cls = 'w-4 h-4') =>
    svgWrap(
      '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path>',
      cls
    ),
  eye: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle>',
      cls
    ),
  eyeOff: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"></path><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"></path><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"></path><line x1="2" x2="22" y1="2" y2="22"></line>',
      cls
    ),
  check: (cls = 'w-4 h-4') => svgWrap('<polyline points="20 6 9 17 4 12"></polyline>', cls),
  checkCircle: (cls = 'w-3.5 h-3.5') =>
    svgWrap(
      '<circle cx="12" cy="12" r="9"></circle><polyline points="9 12 11 14 15 10"></polyline>',
      cls
    ),
  alertTriangle: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><line x1="12" x2="12" y1="9" y2="13"></line><line x1="12" x2="12.01" y1="17" y2="17"></line>',
      cls
    ),
  alertCircle: (cls = 'w-4 h-4') =>
    svgWrap(
      '<circle cx="12" cy="12" r="10"></circle><line x1="12" x2="12" y1="8" y2="12"></line><line x1="12" x2="12.01" y1="16" y2="16"></line>',
      cls
    ),
  cloudCheck: (cls = 'w-3.5 h-3.5') =>
    svgWrap(
      '<path d="M20 16.2A4.5 4.5 0 0 0 17.5 8h-1.8A7 7 0 1 0 4 14.9"></path><polyline points="9 15 12 18 17 13"></polyline>',
      cls
    ),
  cloudOff: (cls = 'w-3.5 h-3.5') =>
    svgWrap(
      '<path d="m2 2 20 20"></path><path d="M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193"></path><path d="M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07"></path>',
      cls
    ),
  truck: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"></path><path d="M15 18H9"></path><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"></path><circle cx="17" cy="18" r="2"></circle><circle cx="7" cy="18" r="2"></circle>',
      cls
    ),
  store: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline>',
      cls
    ),
  table: (cls = 'w-4 h-4') =>
    svgWrap(
      '<rect width="18" height="18" x="3" y="3" rx="2"></rect><path d="M3 9h18"></path><path d="M9 21V9"></path>',
      cls
    ),
  refresh: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"></path><path d="M16 16h5v5"></path>',
      cls
    ),
  scale: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"></path><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"></path><path d="M7 21h10"></path><path d="M12 3v18"></path><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"></path>',
      cls
    ),
  fileSpreadsheet: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path><polyline points="14 2 14 8 20 8"></polyline><path d="M8 13h2"></path><path d="M8 17h2"></path><path d="M14 13h2"></path><path d="M14 17h2"></path>',
      cls
    ),
  copy: (cls = 'w-4 h-4') =>
    svgWrap(
      '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path>',
      cls
    ),
  logout: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" x2="9" y1="12" y2="12"></line>',
      cls
    ),
  minus: (cls = 'w-4 h-4') => svgWrap('<line x1="5" x2="19" y1="12" y2="12"></line>', cls),
  plus: (cls = 'w-4 h-4') =>
    svgWrap('<line x1="12" x2="12" y1="5" y2="19"></line><line x1="5" x2="19" y1="12" y2="12"></line>', cls),
  trash: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>',
      cls
    ),
  search: (cls = 'w-4 h-4') =>
    svgWrap('<circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path>', cls),
  edit: (cls = 'w-4 h-4') =>
    svgWrap('<path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path>', cls),
  clock: (cls = 'w-4 h-4') =>
    svgWrap('<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>', cls),
  calendar: (cls = 'w-4 h-4') =>
    svgWrap(
      '<rect width="18" height="18" x="3" y="4" rx="2" ry="2"></rect><line x1="16" x2="16" y1="2" y2="6"></line><line x1="8" x2="8" y1="2" y2="6"></line><line x1="3" x2="21" y1="10" y2="10"></line>',
      cls
    ),
  trend: (cls = 'w-4 h-4') =>
    svgWrap('<path d="M3 3v18h18"></path><path d="m19 9-5 5-4-4-3 3"></path>', cls),
  sparkles: (cls = 'w-4 h-4') =>
    svgWrap(
      '<path d="M12 3v18"></path><path d="M3 12h18"></path><path d="m5.6 5.6 12.8 12.8"></path><path d="m18.4 5.6-12.8 12.8"></path>',
      cls
    ),
  chevronRight: (cls = 'w-4 h-4') => svgWrap('<polyline points="9 18 15 12 9 6"></polyline>', cls),
  x: (cls = 'w-4 h-4') =>
    svgWrap('<line x1="18" x2="6" y1="6" y2="18"></line><line x1="6" x2="18" y1="6" y2="18"></line>', cls),
};
