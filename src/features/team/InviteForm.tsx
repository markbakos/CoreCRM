import { useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import { Form, FormField, FormRow } from "../../shared/ui/FormField";
import type { CreatedInvitation, InviteRole, TeamApi } from "./api";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Panel } from "../../shared/ui/Panel";
import { Section } from "../../shared/ui/Stack";

type InviteFormProps = {
  api: TeamApi;
  onInvited: () => void;
};

export function InviteForm({ api, onInvited }: InviteFormProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("member");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const { isPending, submit } = useAsyncSubmit();

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  }

  return (
    <Section aria-labelledby="invite-heading">
      <h3 id="invite-heading">Invite someone</h3>
      <Form
        onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          setCreated(null);
          setCopied(null);
          await submit(async () => {
            try {
              const invitation = await api.invite(email.trim(), role);
              setCreated(invitation);
              setEmail("");
              onInvited();
              return true;
            } catch (failure) {
              setError(
                failure instanceof Error
                  ? failure.message
                  : "Could not create the invitation.",
              );
              return false;
            }
          });
        }}
      >
        <FormRow>
          <FormField label="Email address">
            <input
              required
              type="email"
              maxLength={254}
              autoComplete="off"
              disabled={isPending}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </FormField>
          <FormField label="Role">
            <select
              disabled={isPending}
              value={role}
              onChange={(event) =>
                setRole(event.target.value === "admin" ? "admin" : "member")
              }
            >
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </FormField>
          <Button
            variant="primary"
            type="submit"
            disabled={isPending || !email}
          >
            {isPending ? "Creating…" : "Create invitation link"}
          </Button>
        </FormRow>
      </Form>
      <Hint>
        Members work with companies, contacts and deals. Admins also manage
        pipelines, settings and the team. The link only works for this email
        address, once, for seven days.
      </Hint>
      {error && <Notice variant="error">{error}</Notice>}
      {created && (
        <Panel role="status">
          <p>
            Invitation for <strong>{created.email}</strong> is ready.{" "}
            {created.emailed === "queued"
              ? "We are also emailing it to them. "
              : created.emailed === "limited"
                ? "The hourly email limit was reached, so it was not emailed. "
                : ""}
            Share this link privately; it is shown only now.
          </p>
          <input
            readOnly
            aria-label="Invitation link"
            value={created.link}
            onFocus={(event) => event.target.select()}
          />
          <Button onClick={() => void copy(created.link)}>Copy link</Button>
          {copied === "yes" && <span> Copied.</span>}
          {copied === "no" && (
            <span> Copy failed. Select the link and copy it manually.</span>
          )}
        </Panel>
      )}
    </Section>
  );
}
