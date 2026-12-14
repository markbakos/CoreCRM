import { Notice } from "../../shared/ui/Notice";
import { ApiKeysPanel } from "./ApiKeysPanel";
import { AssistantPanel } from "./AssistantPanel";
import { WebhooksPanel } from "./WebhooksPanel";

/** Settings for connecting other programs: API keys, assistants and webhooks. Owners and admins only. */
export function DeveloperSettings({
  workspaceId,
  canEdit,
}: {
  workspaceId: string;
  canEdit: boolean;
}) {
  if (!canEdit)
    return (
      <Notice variant="info">
        Only owners and admins can manage API keys and webhooks.
      </Notice>
    );
  return (
    <>
      <ApiKeysPanel workspaceId={workspaceId} />
      <AssistantPanel />
      <WebhooksPanel workspaceId={workspaceId} />
    </>
  );
}
