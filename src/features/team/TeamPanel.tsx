import { useEffect, useState } from "react";
import { Button } from "../../shared/ui/Button";
import type { Invitation, InviteRole, TeamApi } from "./api";
import { InviteForm } from "./InviteForm";
import { RemoveMemberDialog } from "./RemoveMemberDialog";
import { TransferOwnershipDialog } from "./TransferOwnershipDialog";
import { Hint, Notice } from "../../shared/ui/Notice";
import { TableScroll } from "../../shared/ui/TableScroll";
import { VisuallyHidden } from "../../shared/ui/VisuallyHidden";
import { Section, Stack } from "../../shared/ui/Stack";
import { ControlList, ControlRow } from "../../shared/ui/Panel";

export type TeamMember = {
  userId: string;
  name: string;
  email: string;
  role: "owner" | "admin" | "member";
};
type TeamPanelProps = {
  api: TeamApi;
  members: readonly TeamMember[];
  currentUserId: string;
  currentRole: TeamMember["role"];
  // Called after any change so the parent can reload the member list.
  onChanged: () => void;
  // Called after the current user leaves the workspace or hands over ownership.
  onSelfChanged: () => void;
};

const roleLabel = { owner: "Owner", admin: "Admin", member: "Member" } as const;

export function TeamPanel({
  api,
  members,
  currentUserId,
  currentRole,
  onChanged,
  onSelfChanged,
}: TeamPanelProps) {
  const canManage = currentRole !== "member";
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [invitationRevision, setInvitationRevision] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const [transferring, setTransferring] = useState<TeamMember | null>(null);

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    api.getInvitations(controller.signal).then(
      (items) => {
        if (controller.signal.aborted) return;
        setInvitations(items);
        setLoadError(null);
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setLoadError(
            error instanceof Error
              ? error.message
              : "Could not load invitations.",
          );
      },
    );
    return () => controller.abort();
  }, [api, canManage, invitationRevision]);

  const canRemove = (member: TeamMember) =>
    member.role !== "owner" &&
    (member.userId === currentUserId ||
      currentRole === "owner" ||
      (currentRole === "admin" && member.role === "member"));

  async function handleChangeRole(member: TeamMember, role: InviteRole) {
    setMessage(null);
    try {
      await api.changeRole(member.userId, role);
      setMessage({
        kind: "ok",
        text: `${member.name} is now ${roleLabel[role].toLowerCase()}.`,
      });
    } catch (error) {
      setMessage({
        kind: "error",
        text:
          error instanceof Error ? error.message : "Could not change the role.",
      });
    }
    onChanged();
  }

  return (
    <Stack>
      <h2>Team</h2>
      {message && (
        <Notice variant={message.kind === "error" ? "error" : "success"}>
          {message.text}
        </Notice>
      )}
      <TableScroll>
        <table>
          <caption>
            <VisuallyHidden>Workspace members</VisuallyHidden>
          </caption>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>
                <VisuallyHidden>Actions</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const isSelf = member.userId === currentUserId;
              return (
                <tr key={member.userId}>
                  <td>
                    {member.name}
                    {isSelf ? " (you)" : ""}
                  </td>
                  <td>{member.email}</td>
                  <td>
                    {canManage && member.role !== "owner" ? (
                      <select
                        aria-label={`Role for ${member.name}`}
                        value={member.role}
                        onChange={(event) =>
                          void handleChangeRole(
                            member,
                            event.target.value === "admin" ? "admin" : "member",
                          )
                        }
                      >
                        <option value="admin">Admin</option>
                        <option value="member">Member</option>
                      </select>
                    ) : (
                      roleLabel[member.role]
                    )}
                  </td>
                  <td>
                    {currentRole === "owner" && member.role !== "owner" && (
                      <Button onClick={() => setTransferring(member)}>
                        Make owner
                      </Button>
                    )}{" "}
                    {canRemove(member) && (
                      <Button onClick={() => setRemoving(member)}>
                        {isSelf ? "Leave" : `Remove ${member.name}`}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      {canManage ? (
        <>
          <InviteForm
            api={api}
            onInvited={() => setInvitationRevision((value) => value + 1)}
          />
          <Section aria-labelledby="pending-heading">
            <h3 id="pending-heading">Pending invitations</h3>
            {loadError && <Notice variant="error">{loadError}</Notice>}
            {invitations.length === 0 ? (
              <Hint>No invitations are waiting.</Hint>
            ) : (
              <ControlList>
                {invitations.map((invitation) => (
                  <ControlRow key={invitation.id}>
                    <span>
                      {invitation.email} · {roleLabel[invitation.role]} ·
                      expires{" "}
                      {new Date(invitation.expiresAt).toLocaleDateString()}
                    </span>
                    <Button
                      aria-label={`Revoke invitation for ${invitation.email}`}
                      onClick={async () => {
                        try {
                          await api.revokeInvitation(invitation.id);
                          setMessage({
                            kind: "ok",
                            text: `Invitation for ${invitation.email} revoked.`,
                          });
                        } catch (error) {
                          setMessage({
                            kind: "error",
                            text:
                              error instanceof Error
                                ? error.message
                                : "Could not revoke.",
                          });
                        }
                        setInvitationRevision((value) => value + 1);
                      }}
                    >
                      Revoke
                    </Button>
                  </ControlRow>
                ))}
              </ControlList>
            )}
          </Section>
        </>
      ) : (
        <Hint>
          Only workspace owners and admins can invite people or change roles.
        </Hint>
      )}
      {removing && (
        <RemoveMemberDialog
          api={api}
          target={removing}
          isSelf={removing.userId === currentUserId}
          candidates={members.filter(
            (member) => member.userId !== removing.userId,
          )}
          onRemoved={() => {
            if (removing.userId === currentUserId) onSelfChanged();
            else onChanged();
          }}
          onClose={() => setRemoving(null)}
        />
      )}
      {transferring && (
        <TransferOwnershipDialog
          api={api}
          target={transferring}
          onTransferred={() => {
            onChanged();
            onSelfChanged();
          }}
          onClose={() => setTransferring(null)}
        />
      )}
    </Stack>
  );
}
