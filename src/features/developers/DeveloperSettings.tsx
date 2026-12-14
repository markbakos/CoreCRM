import { Notice } from "../../shared/ui/Notice";
import { ApiKeysPanel } from "./ApiKeysPanel";
import { WebhooksPanel } from "./WebhooksPanel";

/** Settings for connecting other programs: API keys and webhooks. Owners and admins only. */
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
      <WebhooksPanel workspaceId={workspaceId} />
    </>
  );
}
