import { browserSourceHandleStore, sourceHandleKey, type SourceHandleStore } from "@/lib/media/sourceHandleStore";
import { classifyUnavailableProject } from "./projectDeletionClient";
import { clearThumbnail } from "./projectThumbnails";

export type DeletedProjectNotice = { accountId: string; projectId: string };
const listeners = new Set<(notice: DeletedProjectNotice) => void>();
const unavailableListeners = new Set<(projectId: string) => void>();
export function notifyProjectUnavailable(projectId: string) { unavailableListeners.forEach(listener => listener(projectId)); }
export function onProjectUnavailable(listener: (projectId: string) => void) {
  unavailableListeners.add(listener);
  return () => { unavailableListeners.delete(listener); };
}
const channelName = "captiondeck-project-deletion-v1";
export function onProjectDeleted(listener: (notice: DeletedProjectNotice) => void) {
  listeners.add(listener);
  let channel: BroadcastChannel | undefined;
  const controller = new AbortController();
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(channelName);
      channel.onmessage = async event => {
        const value = event.data;
        if (value && typeof value.accountId === "string" && typeof value.projectId === "string" && await classifyUnavailableProject(value.projectId, controller.signal) === "deleted" && !controller.signal.aborted) listener(value);
      };
    }
  } catch { /* This tab still fences through the local listener. */ }
  return () => { controller.abort(); listeners.delete(listener); channel?.close(); };
}
export async function confirmProjectDeleted(accountId: string, projectId: string, store: SourceHandleStore = browserSourceHandleStore) {
  const key = sourceHandleKey(accountId, projectId);
  const notice = { accountId, projectId };
  // Notify before IndexedDB: a delayed accepted-handle write must see the fence.
  listeners.forEach(listener => listener(notice));
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(channelName);
      channel.postMessage(notice); channel.close();
    }
  } catch { /* Receipt lookup on a later mutation remains authoritative. */ }
  void clearThumbnail(accountId, projectId);
  await store.clear(key);
}
