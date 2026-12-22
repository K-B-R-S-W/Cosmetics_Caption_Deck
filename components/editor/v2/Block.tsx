import React from "react";

/** One group of related settings, with its own title, so a panel reads as separate blocks. */
export function Block({ title, desc, children, testId, label }: Readonly<{
  title?: React.ReactNode;
  desc?: React.ReactNode;
  children?: React.ReactNode;
  testId?: string;
  /** Only where something needs to find the block by name. */
  label?: string;
}>) {
  return (
    <section className="cd-block" data-testid={testId} aria-label={label}>
      {title && <h3 className="cd-block-title">{title}</h3>}
      {desc && <p className="cd-block-desc">{desc}</p>}
      {children}
    </section>
  );
}

/** A panel made of blocks. */
export function BlockStack({ children, testId, className }: Readonly<{ children: React.ReactNode; testId?: string; className?: string }>) {
  return <div className={`cd-panel-section cd-block-stack${className ? ` ${className}` : ""}`} data-testid={testId}>{children}</div>;
}
