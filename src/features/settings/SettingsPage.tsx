import { useMemo } from "react";
import { Settings } from "lucide-react";
import { isLocalMode } from "../../shared/lib/appMode";
import { Button } from "../../shared/ui/Button";
import { PageHeading } from "../../shared/ui/PageHeading";
import { useWorkspaceSetup, type DealsApi } from "../deals";
import { FieldsSettings, TagsSettings } from "../fields";
import { AuditLog } from "../audit";
import { DeveloperSettings } from "../developers";
import { HealthPanel } from "../health";
import { MailSettings } from "../mail";
import { TeamPanel, createServerTeamApi } from "../team";
import { GeneralSettings } from "./GeneralSettings";
import { PipelineSettings } from "./PipelineSettings";
import { Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Stack } from "../../shared/ui/Stack";
import { Surface } from "../../shared/ui/Surface";
import { TabNav } from "../../shared/ui/TabNav";

export type SettingsSection =
  | "general"
  | "pipelines"
  | "fields"
  | "email"
  | "team"
  | "developers"
  | "audit"
  | "health";
const settingsSections: readonly {
  id: SettingsSection;
  label: string;
}[] = [
  { id: "general", label: "General" },
  { id: "pipelines", label: "Pipelines" },
  { id: "fields", label: "Fields and tags" },
  { id: "email", label: "Email" },
  { id: "team", label: "Team" },
  { id: "developers", label: "Developers" },
  { id: "audit", label: "Audit log" },
  { id: "health", label: "Health" },
];

type SettingsPageProps = {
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
      <TabNav
        label="Settings sections"
        currentId={section}
        tabs={settingsSections
          .filter(
            (item) =>
              !(
                isLocalMode &&
                (item.id === "team" ||
                  item.id === "email" ||
                  item.id === "developers" ||
                  item.id === "audit" ||
                  item.id === "health")
              ) &&
              !(
                (item.id === "health" ||
                  item.id === "developers" ||
                  item.id === "audit") &&
                setup.status === "ready" &&
                setup.value.settings.role === "member"
              ),
          )
          .map((item) => ({
            id: item.id,
            label: item.label,
            href: sectionHref(item.id),
          }))}
      />
      {setup.status === "loading" && (
        <StatusMessage>Loading settings…</StatusMessage>
      )}
      {setup.status === "error" && (
        <Surface>
          <Stack gap="sm">
            <Notice variant="error">{setup.message}</Notice>
            <Actions>
              <Button onClick={reload}>Retry</Button>
            </Actions>
          </Stack>
        </Surface>
      )}
      {setup.status === "ready" && (
        <Surface measure="form">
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
          {section === "fields" && (
            <>
              <FieldsSettings
                workspaceId={workspaceId}
                defaultCurrency={setup.value.settings.defaultCurrency}
                canEdit={setup.value.settings.role !== "member"}
              />
              <TagsSettings
                workspaceId={workspaceId}
                canEdit={setup.value.settings.role !== "member"}
              />
            </>
          )}
          {section === "email" && (
            <MailSettings
              workspaceId={workspaceId}
              canEdit={setup.value.settings.role !== "member"}
            />
          )}
          {section === "health" && setup.value.settings.role !== "member" && (
            <HealthPanel workspaceId={workspaceId} />
          )}
          {section === "developers" &&
            setup.value.settings.role !== "member" && (
              <DeveloperSettings workspaceId={workspaceId} canEdit />
            )}
          {section === "audit" && setup.value.settings.role !== "member" && (
            <AuditLog workspaceId={workspaceId} canView />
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
        </Surface>
      )}
    </>
  );
}
