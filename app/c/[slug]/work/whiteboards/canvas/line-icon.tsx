import type { ReactNode } from 'react';

// The whiteboard's own line icons, drawn as the shell's are (components/shell-icon.tsx: 24px box, 1.75 stroke) and kept here:
// that list is loaded by every page, and each action of the map brings its own drawing in its own file.
export function Icon({ children }: { children: ReactNode }) {
 return <svg className="gw-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}
