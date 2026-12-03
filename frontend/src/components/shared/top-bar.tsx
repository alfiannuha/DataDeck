"use client";

import { Bookmark, Download, HelpCircle, History, Menu, RefreshCw, Settings } from "lucide-react";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BUILD_INFO } from "@/lib/build-info";
import { useConnections } from "@/hooks/use-connections";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { activateUpdate } from "@/lib/pwa/service-worker";
import { useConnectionStore } from "@/store/useConnectionStore";
import { usePwaStore } from "@/store/usePwaStore";
import { useUpdateStore } from "@/store/useUpdateStore";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";

import { HistoryDialog } from "./history-dialog";
import { KeyboardShortcutsDialog } from "./keyboard-shortcuts-dialog";
import { ReportBugDialog } from "./report-bug-dialog";
import { SavedQueriesDialog } from "./saved-queries-dialog";
import { SettingsDialog } from "./settings-dialog";

/**
 * Top bar / connection context. Owns the sidebar toggle and the query history
 * entry point; the active connection name is derived from the connections query
 * (server state) rather than duplicated into a client store.
 */
export function TopBar() {
  const sidebarCollapsed = useWorkspaceStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useWorkspaceStore((state) => state.toggleSidebar);
  const activeConnectionId = useConnectionStore(
    (state) => state.activeConnectionId,
  );
  const { data: connections } = useConnections();
  const { canInstall, install } = usePwaInstall();
  const updateReady = usePwaStore((state) => state.updateReady);
  const hasDirtyTabs = useWorkspaceStore((state) =>
    state.tabs.some((tab) => tab.kind === "query" && tab.dirty),
  );
  // v0.2.0: environment badge reflects the ACTIVE TAB's immutable binding
  // (connection + database + driver), not the Explorer selection.
  const activeTab = useWorkspaceStore((state) =>
    state.tabs.find((tab) => tab.id === state.activeTabId),
  );
  const tabConnection = connections?.find(
    (candidate) => candidate.id === activeTab?.connectionId,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [confirmUpdate, setConfirmUpdate] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const updateAvailable = useUpdateStore((state) => state.status === "available");
  const latestVersion = useUpdateStore((state) => state.latest?.latest_version ?? null);
  const checkForUpdates = useUpdateStore((state) => state.check);
  const openUpdateDialog = useUpdateStore((state) => state.openDialog);

  function requestUpdate() {
    if (hasDirtyTabs) {
      setConfirmUpdate(true);
      return;
    }
    activateUpdate();
  }

  const activeConnection = connections?.find(
    (connection) => connection.id === activeConnectionId,
  );
  const contextLabel = activeConnection
    ? activeConnection.name
    : activeConnectionId
      ? activeConnectionId
      : "No active connection";

  return (
    <header
      className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border bg-panel px-3"
      aria-label="Application toolbar"
    >
      <div className="flex min-w-0 items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleSidebar}
          aria-label="Toggle schema explorer"
          aria-controls="schema-explorer"
          aria-expanded={!sidebarCollapsed}
        >
          <Menu size={16} aria-hidden="true" />
        </Button>
        <span className="text-sm font-semibold tracking-tight text-foreground">
          DataDeck
        </span>
        <span
          className="text-xs text-subtle-foreground"
          data-testid="app-version"
          title={`${BUILD_INFO.channel} · ${BUILD_INFO.commit}`}
        >
          v{BUILD_INFO.version}
        </span>
      </div>

      <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        {activeTab ? (
          <span
            data-testid="env-badge"
            className="shrink-0 rounded border border-border px-1.5 py-0.5 text-xs text-subtle-foreground"
            title={
              tabConnection?.driver ? `driver: ${tabConnection.driver}` : undefined
            }
          >
            {tabConnection?.name ?? activeTab.connectionId ?? "no connection"}
            {" / "}
            {activeTab.database ?? "(default)"}
            {tabConnection?.driver ? ` · ${tabConnection.driver}` : ""}
          </span>
        ) : null}
        <span className="truncate" aria-live="polite">
          {contextLabel}
        </span>
        {updateReady && (
          <Button
            variant="ghost"
            size="sm"
            aria-label="Update available"
            title="A new version of DataDeck is available"
            onClick={requestUpdate}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Update
          </Button>
        )}
        {updateAvailable && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={latestVersion ? `Update to ${latestVersion}` : "New update available"}
            title={latestVersion ? `Update to ${latestVersion}` : "A new version is available"}
            data-testid="update-badge"
            onClick={openUpdateDialog}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {latestVersion ? `Update to ${latestVersion}` : "Update"}
          </Button>
        )}
        {canInstall && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Install DataDeck"
            title="Install DataDeck as an app"
            onClick={() => void install()}
          >
            <Download size={15} aria-hidden="true" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label="Saved queries"
          title="Saved queries"
          onClick={() => setSavedOpen(true)}
        >
          <Bookmark size={15} aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Query history"
          title="Query history"
          onClick={() => setHistoryOpen(true)}
        >
          <History size={15} aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Settings"
          title="Settings"
          data-testid="settings-button"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings size={15} aria-hidden="true" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Help" title="Help">
              <HelpCircle size={15} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void checkForUpdates({ manual: true })}>
              Check for updates
            </DropdownMenuItem>
            <DropdownMenuItem
              data-testid="shortcuts-menu-item"
              onSelect={() => setShortcutsOpen(true)}
            >
              Keyboard shortcuts
            </DropdownMenuItem>
            <DropdownMenuItem
              data-testid="report-bug-menu-item"
              onSelect={() => setReportOpen(true)}
            >
              Report a bug
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <HistoryDialog open={historyOpen} onOpenChange={setHistoryOpen} />
      <SavedQueriesDialog open={savedOpen} onOpenChange={setSavedOpen} />
      <ReportBugDialog open={reportOpen} onOpenChange={setReportOpen} />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
      <KeyboardShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      <AlertDialog open={confirmUpdate} onOpenChange={setConfirmUpdate}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Update DataDeck?</AlertDialogTitle>
            <AlertDialogDescription>
              Reloading applies the new version. You have unsaved SQL in one or
              more tabs that will be lost. Save your work first if you need it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmUpdate(false);
                activateUpdate();
              }}
            >
              Reload and update
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  );
}
