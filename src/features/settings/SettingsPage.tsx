import { useMemo } from "react";
import { Settings } from "lucide-react";
import { isLocalMode } from "../../shared/lib/appMode";
import { Button } from "../../shared/ui/Button";
import { PageHeading } from "../../shared/ui/PageHeading";
import { useWorkspaceSetup, type DealsApi } from "../deals";
import { TeamPanel, createServerTeamApi } from "../team";
import { GeneralSettings } from "./GeneralSettings";
import { PipelineSettings } from "./PipelineSettings";

export type SettingsSection = "general" | "pipelines" | "team";
export const settingsSections: readonly {
  id: SettingsSection;
  label: string;
}[] = [
  { id: "general", label: "General" },
  { id: "pipelines", label: "Pipelines" },
  { id: "team", label: "Team" },
];

export type SettingsPageProps = {
  workspaceId: string;
  currentUserId: string;
  api: DealsApi;
  section: SettingsSection;
  sectionHref: (section: SettingsSection) => string;
  // Called when something the sidebar shows (name, role, membership) may have changed.
  onSessionChanged: () => void;
};

export function SettingsPage({
  workspaceId,
  currentUserId,
  api,
  section,
  sectionHref,
  onSessionChanged,
}: SettingsPageProps) {
  const { setup, reload } = useWorkspaceSetup(api);
  const teamApi = useMemo(
    () => createServerTeamApi(workspaceId),
    [workspaceId],
  );
  return (
    <>
      <PageHeading
        title="Settings"
        icon={<Settings size={18} aria-hidden="true" />}
      />
      <nav className="settings-tabs" aria-label="Settings sections">
        {settingsSections
          .filter((item) => !(isLocalMode && item.id === "team"))
          .map((item) => (
            <a
              key={item.id}
              href={sectionHref(item.id)}
              aria-current={section === item.id ? "page" : undefined}
            >
              {item.label}
            </a>
          ))}
      </nav>
      {setup.status === "loading" && (
        <p role="status" className="list-message">
          Loading settings…
        </p>
      )}
      {setup.status === "error" && (
        <div role="alert" className="list-message">
          <p>{setup.message}</p>
          <Button onClick={reload}>Retry</Button>
        </div>
      )}
      {setup.status === "ready" && (
        <section className="settings-surface">
          {section === "general" && (
            <GeneralSettings
              api={api}
              settings={setup.value.settings}
              onSaved={() => {
                reload();
                onSessionChanged();
              }}
            />
          )}
          {section === "pipelines" && (
            <PipelineSettings
              api={api}
              pipelines={setup.value.pipelines}
              canEdit={setup.value.settings.role !== "member"}
              onChanged={reload}
            />
          )}
          {section === "team" && (
            <TeamPanel
              api={teamApi}
              members={setup.value.members}
              currentUserId={currentUserId}
              currentRole={setup.value.settings.role}
              onChanged={reload}
              onSelfChanged={onSessionChanged}
            />
          )}
        </section>
      )}
    </>
  );
}
