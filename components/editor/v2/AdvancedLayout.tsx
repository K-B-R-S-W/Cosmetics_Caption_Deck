"use client";
import React, { useState, useSyncExternalStore } from "react";
import styles from "./advanced.module.css";

export type RailSection = Readonly<{
  id: string;
  label: string;
  content: React.ReactNode;
  /** The section edits caption appearance, so it gets the "Apply to" control. */
  scoped?: boolean;
}>;
export type RailTab = Readonly<{
  id: string;
  label: string;
  icon: React.ReactNode;
  sections: readonly RailSection[];
}>;

const icon = {
  width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
} as const;

export const railIcons = {
  captions: <svg {...icon}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 10a2.5 2.500 0 1 0 0 4M17 10a2.5 2.500 0 1 0 0 4" /></svg>,
  styles: <svg {...icon}><path d="M4 19 10 5l6 14M6.2 14h7.600M17 9h4M19 9v10" /></svg>,
  animation: <svg {...icon}><path d="M12 3l9 9-9 9-9-9z" /><path d="M12 8.500 15.500 12 12 15.500 8.500 12z" /></svg>,
  customize: <svg {...icon}><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>,
  correct: <svg {...icon}><path d="M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4" /></svg>,
  grade: <svg {...icon}><circle cx="12" cy="12" r="8.500" /><path d="M12 3.500v17" /><path d="M12 3.500a8.500 8.500 0 0 1 0 17z" fill="currentColor" fillOpacity=".35" /></svg>,
  position: <svg {...icon}><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" /></svg>,
};

const NARROW_QUERY = "(max-width: 1199px)";
function subscribeNarrow(listener: () => void) {
  const media = window.matchMedia?.(NARROW_QUERY);
  media?.addEventListener("change", listener);
  return () => media?.removeEventListener("change", listener);
}
const readNarrow = () => window.matchMedia?.(NARROW_QUERY).matches ?? false;

/**
 * Rail | sub-menu + controls | preview over timeline | position.
 * Below 1200px there is no room for a fourth column, so position becomes a rail tab.
 */
export function AdvancedLayout({
  tabs,
  position,
  applyTo,
  applySummary,
  applyLocked,
  activeTab,
  onTabChange,
  sections,
  onSectionChange,
  stage,
  timeline,
  basic = false,
  railFooter,
}: Readonly<{
  /** Sits at the bottom of the tool rail (the account menu). */
  railFooter?: React.ReactNode;
  /**
   * Basic keeps the same tree, so the preview's <video> survives switching modes.
   * It drops the sub-menu, timeline and properties, and puts the panel on the right.
   */
  basic?: boolean;
  tabs: readonly RailTab[];
  position: React.ReactNode;
  applyTo: React.ReactNode;
  applySummary: string;
  /** "Selected" is on but no caption is ticked, so there is nothing to edit yet. */
  applyLocked: boolean;
  activeTab: string;
  onTabChange: (id: string) => void;
  sections: Readonly<Record<string, string>>;
  onSectionChange: (tab: string, section: string) => void;
  stage: React.ReactNode;
  timeline: React.ReactNode;
}>) {
  const narrow = useSyncExternalStore(subscribeNarrow, readNarrow, () => false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [focus, setFocus] = useState(false);
  const allTabs: readonly RailTab[] = narrow && !basic
    ? [...tabs, { id: "position", label: "Position", icon: railIcons.position, sections: [{ id: "position", label: "Position", content: position, scoped: true }] }]
    : tabs;
  const index = Math.max(0, allTabs.findIndex((tab) => tab.id === activeTab));
  const tab = allTabs[index];
  const section = tab.sections.find((item) => item.id === sections[tab.id]) ?? tab.sections[0];
  const open = basic || (panelOpen && !focus);

  return (
    <div className={styles.body} data-panel={open} data-focus={focus && !basic} data-basic={basic}>
      <nav className={styles.rail} aria-label="Editor tools" data-index={index}>
        <span className={styles.railThumb} data-visible={open} aria-hidden="true" />
        {allTabs.map((item) => {
          const current = item.id === tab.id;
          return (
            <button key={item.id} type="button" className={styles.railButton}
              aria-pressed={current && open} aria-controls="cd-advanced-panel"
              onClick={() => {
                // Clicking the open tool again slides its panel away.
                setPanelOpen(basic || !(current && open));
                setFocus(false);
                onTabChange(item.id);
              }}>
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
        {railFooter && <div className={styles.railFooter}>{railFooter}</div>}
      </nav>
      <div className={styles.panelClip} inert={!open}>
        <aside className={styles.panel} id="cd-advanced-panel" aria-label={tab.label} data-single={!basic && tab.sections.length === 1} data-preview-frame="neutral">
          <div className={styles.subMenu}>
            <h2 className={styles.subTitle}>{tab.label}</h2>
            {!basic && tab.sections.length > 1 && tab.sections.map((item) => (
              <button key={item.id} type="button" className={styles.subButton}
                aria-pressed={item.id === section.id}
                onClick={() => onSectionChange(tab.id, item.id)}>
                {item.label}
              </button>
            ))}
          </div>
          <div className={styles.controls} key={`${tab.id}:${section.id}`} data-section={section.id}>
            <h3 className={styles.controlsTitle}>{section.label}</h3>
            {section.scoped && applyTo}
            {section.scoped
              ? <div className={styles.scopedContent} inert={applyLocked}>{section.content}</div>
              : section.content}
          </div>
        </aside>
      </div>
      <main className={styles.center} id="main-content" tabIndex={-1}>
        <div className={styles.stage}>
          {stage}
          {!basic && <div className={styles.viewToggle} role="group" aria-label="Editor view" data-focus={focus}>
            <span className={styles.viewThumb} aria-hidden="true" />
            <button type="button" aria-pressed={!focus} onClick={() => setFocus(false)}>Standard</button>
            <button type="button" aria-pressed={focus} onClick={() => setFocus(true)}>Focus</button>
          </div>}
        </div>
        {!basic && <div className={styles.timeline}>{timeline}</div>}
      </main>
      {!narrow && !basic && (
        <div className={styles.propertiesClip} inert={focus}>
          <aside className={styles.properties} aria-label="Position">
            <h2 className={styles.subTitle}>Position</h2>
            {/* One control on screen at a time: the open panel owns it when it has one. */}
            {section.scoped && open
              ? <p className={styles.applySummary}>{applySummary}</p>
              : applyTo}
            <div className={styles.scopedContent} inert={applyLocked}>{position}</div>
          </aside>
        </div>
      )}
    </div>
  );
}
