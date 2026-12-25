// Small line icons in Cherry's and Iris's style: a 16×16 path stroked in the current color.

export const ICONS = {
  file: "M4 1.75h5.25L12.5 5v9.25H4z M9 1.75V5.25h3.5",
  folder: "M1.75 4.25v8.5h12.5v-7H7.5L6 4.25z",
  external: "M9 2.5h4.5V7 M13.5 2.5 7.5 8.5 M11.5 9.5v4h-9v-9h4",
  sync: "M13 3v3.5H9.5 M3 13V9.5h3.5 M12.6 6.5A5 5 0 0 0 3.6 5 M3.4 9.5a5 5 0 0 0 9 1.5",
  plus: "M8 3v10 M3 8h10",
  pencil: "M10.5 2.5l3 3-8 8H2.5v-3z",
  trash: "M2.5 4h11 M6 4V2.5h4V4 M3.75 4l.75 9.5h7l.75-9.5 M6.5 6.5v4.5 M9.5 6.5v4.5",
  close: "M4 4l8 8 M12 4l-8 8",
  more: "M3.5 8h.01 M8 8h.01 M12.5 8h.01",
  copy: "M5.5 5.5h7.75v8H5.5z M10.5 5.5V2.75H2.75v8H5.5",
  up: "M8 13V3 M4 7l4-4 4 4",
  down: "M8 3v10 M4 9l4 4 4-4",
  branch: "M4.5 2.5v11 M4.5 9.5c0-3 7-2 7-5 M11.5 4.5a1.5 1.5 0 1 0 0-.01 M4.5 13.5a1.5 1.5 0 1 0 0-.01",
  terminal: "M1.75 2.75h12.5v10.5H1.75z M4.5 6l2 2-2 2 M8 10.5h3.5",
  gear: "M6.86 3.44L7.1 1.56L8.9 1.56L9.14 3.44A4.7 4.7 0 0 1 10.42 3.97L11.91 2.81L13.19 4.09L12.03 5.58A4.7 4.7 0 0 1 12.56 6.86L14.44 7.1L14.44 8.9L12.56 9.14A4.7 4.7 0 0 1 12.03 10.42L13.19 11.91L11.91 13.19L10.42 12.03A4.7 4.7 0 0 1 9.14 12.56L8.9 14.44L7.1 14.44L6.86 12.56A4.7 4.7 0 0 1 5.58 12.03L4.09 13.19L2.81 11.91L3.97 10.42A4.7 4.7 0 0 1 3.44 9.14L1.56 8.9L1.56 7.1L3.44 6.86A4.7 4.7 0 0 1 3.97 5.58L2.81 4.09L4.09 2.81L5.58 3.97A4.7 4.7 0 0 1 6.86 3.44Z M8 5.9a2.1 2.1 0 1 1 0 4.2a2.1 2.1 0 1 1 0-4.2z",
  sidebar: "M2 2.75h12v10.5H2z M6 2.75v10.5",
  chart: "M2.5 13.5h11 M4.5 11V8 M7.5 11V4.5 M10.5 11V6.5",
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 14, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={`icon ${className ?? ""}`} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth={name === "more" ? 2.4 : 1.4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Chevron({ open, size = 12 }: { open: boolean; size?: number }) {
  return (
    <svg className={`chevron ${open ? "down" : ""}`} width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
      <path d="M4 2.5 7.5 6 4 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
