// Pieces every panel uses: the panel frame, popup menus, dialogs, and text with `code` in it.
import { useCallback, useState, type ReactNode } from "react";
import { useClickOutside, useEscape } from "../../../core/client/hooks.tsx";
import { parseBlocks } from "../../../shared/blocks.ts";
import { Icon } from "./Icon.tsx";

export function Panel(props: { title: string; count?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; foot?: ReactNode }) {
  return (
    <section className={`panel ${props.className ?? ""}`} aria-label={props.title}>
      <header className="panel-head">
        <h2 className="panel-title">{props.title}</h2>
        {props.count !== undefined && <span className="panel-count">{props.count}</span>}
        <span className="spacer" />
        {props.actions}
      </header>
      <div className="panel-body">{props.children}</div>
      {props.foot}
    </section>
  );
}

export interface MenuEntry {
  label: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  active?: boolean;
  disabled?: boolean;
  /** A line between groups of entries. */
  sep?: boolean;
}

/** A button that opens a menu under it. */
export function MenuButton(props: { label: ReactNode; title: string; entries: MenuEntry[]; className?: string; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useClickOutside(open, close);
  return (
    <div className="menu-anchor" ref={ref}>
      <button
        className={props.className ?? "btn small ghost icon"}
        title={props.title}
        aria-label={props.title}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {props.label}
      </button>
      {open && <MenuList entries={props.entries} close={close} align={props.align} />}
    </div>
  );
}

export function MenuList({ entries, close, align }: { entries: MenuEntry[]; close: () => void; align?: "left" | "right" }) {
  return (
    <div className={`menu ${align === "right" ? "menu-right" : ""}`} role="menu" onClick={(e) => e.stopPropagation()}>
      {entries.map((e, i) =>
        e.sep ? (
          <div key={i} className="menu-sep" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={`menu-item ${e.danger ? "danger" : ""} ${e.active ? "active" : ""}`}
            disabled={e.disabled}
            onClick={() => {
              close();
              e.onClick?.();
            }}
          >
            {e.label}
          </button>
        ),
      )}
    </div>
  );
}

export function Dialog(props: { title: string; onClose: () => void; children: ReactNode; actions: ReactNode; wide?: boolean }) {
  useEscape(props.onClose);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={`modal ${props.wide ? "" : "narrow"}`} role="dialog" aria-modal="true" aria-label={props.title}>
        <h2>{props.title}</h2>
        {props.children}
        <div className="modal-actions">{props.actions}</div>
      </div>
    </div>
  );
}

/** Text with markdown's `code` spans shown as code. */
export function CodeText({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) => (p.length > 2 && p.startsWith("`") && p.endsWith("`") ? <code key={i}>{p.slice(1, -1)}</code> : p))}
    </>
  );
}

/** A step's detail or results: paragraphs, lists and tables. */
export function BlockText({ text }: { text: string }) {
  return (
    <>
      {parseBlocks(text).map((b, i) =>
        b.kind === "text" ? (
          <p key={i}>
            <CodeText text={b.text} />
          </p>
        ) : b.kind === "list" ? (
          <ul key={i}>
            {b.items.map((x, j) => (
              <li key={j}>
                <CodeText text={x} />
              </li>
            ))}
          </ul>
        ) : (
          <div key={i} className="block-table">
            <table>
              <thead>
                <tr>
                  {b.head.map((x, j) => (
                    <th key={j}>
                      <CodeText text={x} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>
                    {r.map((x, k) => (
                      <td key={k}>
                        <CodeText text={x} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      )}
    </>
  );
}

/** A link that opens outside (in Cerulean, in the browser). */
export function ExternalLink({ href, children, className, title }: { href: string; children: ReactNode; className?: string; title?: string }) {
  return (
    <a className={className ?? "btn small ghost"} href={href} target="_blank" rel="noreferrer" title={title ?? href}>
      {children}
      <Icon name="external" size={12} />
    </a>
  );
}

/** Puts `text` on the clipboard, the old way where the page isn't allowed to (some embedded browsers). */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (!ok) throw new Error("The clipboard isn't available here.");
  }
}

/** Copies `text`; the button says so for a moment. */
export function CopyButton({ text, label, title }: { text: string; label?: string; title: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn small ghost"
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        void copyText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1400);
        });
      }}
    >
      <Icon name="copy" size={13} />
      {copied ? "Copied" : label}
    </button>
  );
}
