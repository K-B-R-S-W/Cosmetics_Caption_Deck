"use client";
import React, { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { ProjectActivity } from "@/lib/projects/projectActivity";
import { readThumbnail } from "@/lib/projects/projectThumbnails";
import type { ProjectSummary } from "@/lib/projects/projectState";
import type { ProjectStorageInfo } from "@/lib/projects/projectStorageInfo";
import { ActionMenu } from "./ActionMenu";
import { CaptionIcon } from "./icons";
import styles from "./projects.module.css";

export function formatDuration(seconds: number | undefined): string | null {
  if (!seconds) return null;
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function useThumbnail(accountId: string | undefined, projectId: string) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    let created: string | null = null;
    void readThumbnail(accountId, projectId).then((blob) => {
      if (cancelled || !blob) return;
      created = URL.createObjectURL(blob);
      setUrl(created);
    });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [accountId, projectId]);
  return url;
}

const noChanges = () => () => undefined;

const badges: Record<ProjectActivity, string> = {
  generating: "Generating captions",
  ready: "Ready",
  empty: "No captions yet",
};

export function ProjectTile({
  project, accountId, activity, storage, deleteEnabled, duplicatePending, onRename, onDuplicate, onDelete,
}: {
  project: ProjectSummary;
  accountId?: string;
  activity?: ProjectActivity;
  storage?: ProjectStorageInfo;
  deleteEnabled: boolean;
  duplicatePending: boolean;
  onRename: (project: ProjectSummary) => void;
  onDuplicate: (project: ProjectSummary, opener: HTMLElement | null) => void;
  onDelete: (project: ProjectSummary, opener: HTMLElement | null) => void;
}) {
  const router = useRouter();
  // The server does not know the reader's time zone: the first drawing matches it, the next is local time.
  const here = useSyncExternalStore(noChanges, () => true, () => false);
  // This browser's own frame first; the stored one is what other devices show.
  const thumbnail = useThumbnail(accountId, project.id) ?? storage?.thumbnailUrl ?? null;
  const duration = formatDuration(project.source.duration);
  const href = `/editor?project=${encodeURIComponent(project.id)}`;
  return (
    <li className={styles.tile}>
      <div className={styles.thumb}>
        {thumbnail
          // eslint-disable-next-line @next/next/no-img-element -- a blob or signed bucket URL, nothing to optimise
          ? <img src={thumbnail} alt="" className={styles.thumbImage} />
          : <span className={styles.thumbEmpty} aria-hidden="true"><CaptionIcon /></span>}
        {activity && <span className={styles.badge} data-state={activity}>{badges[activity]}</span>}
        {duration && <span className={styles.duration}>{duration}</span>}
        {storage?.warning && (
          <span className={styles.expiry}>
            {storage.daysLeft <= 1 ? "Deletes tomorrow unless opened" : `Deletes in ${storage.daysLeft} days unless opened`}
          </span>
        )}
        {activity === "generating" && <span className={styles.progress} aria-hidden="true" />}
      </div>
      <div className={styles.tileBody}>
        <div className={styles.tileText}>
          <h2 className={styles.tileTitle}>
            <a className={styles.tileLink} href={href} title={project.title}>{project.title}</a>
          </h2>
          <p className={styles.tileMeta}>
            <time dateTime={project.updatedAt}>
              {new Date(project.updatedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: here ? undefined : "UTC" })}
            </time>
          </p>
        </div>
        <ActionMenu label={`Actions for ${project.title}`} items={[
          { label: "Open", onSelect: () => router.push(href) },
          { label: "Rename", onSelect: () => onRename(project) },
          { label: "Duplicate", disabled: duplicatePending, onSelect: (opener) => onDuplicate(project, opener) },
          {
            label: "Delete", danger: true, disabled: !deleteEnabled,
            hint: deleteEnabled ? undefined : "Available after cleanup-safe deletion is added",
            onSelect: (opener) => onDelete(project, opener),
          },
        ]} />
      </div>
    </li>
  );
}
