import { useCallback, useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button } from "../../shared/ui/Button";
import { DataTable } from "../../shared/ui/DataTable";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { Form, FormField, FormPair } from "../../shared/ui/FormField";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Section } from "../../shared/ui/Stack";
import {
  getMailLog,
  getMailStatus,
  removeMailSettings,
  saveMailSettings,
  sendTestEmail,
  type MailSecurity,
  type MailStatus,
} from "./api";
import { mailProviders } from "./providers";

const securityLabels: Record<MailSecurity, string> = {
  starttls: "STARTTLS (usually port 587)",
  tls: "SSL/TLS (usually port 465)",
  none: "None (only on a trusted network)",
};
const when = (value: string) => new Date(value).toLocaleString();

/** Optional email: an owner or admin sets it up here, tests it, and sees what was sent. */
export function MailSettings({
  workspaceId,
  canEdit,
}: {
  workspaceId: string;
  canEdit: boolean;
}) {
  const loadStatus = useCallback(
    (signal: AbortSignal) => getMailStatus(workspaceId, signal),
    [workspaceId],
  );
  const loadLog = useCallback(
    (signal: AbortSignal) => getMailLog(workspaceId, signal),
    [workspaceId],
  );
  const status = useLoad(loadStatus, { isEnabled: canEdit });
  const log = useLoad(loadLog, { isEnabled: canEdit });
  const reloadAll = () => {
    status.reload();
    log.reload();
  };

  return (
    <Section aria-labelledby="mail-title">
      <h2 id="mail-title">Email</h2>
      <Hint>
        Optional. CoreCRM works fully without email. Set it up to send
        invitations and reminders by email as well.
      </Hint>
      {!canEdit && (
        <Notice variant="info">
          Only owners and admins can change email settings.
        </Notice>
      )}
      {canEdit && status.state.status === "loading" && (
        <StatusMessage>Loading email settings…</StatusMessage>
      )}
      {canEdit && status.state.status === "error" && (
        <ErrorState message={status.state.message} onRetry={status.reload} />
      )}
      {canEdit && status.state.status === "ready" && (
        <>
          <MailState value={status.state.value} />
          <MailForm
            key={`${status.state.value.source}:${JSON.stringify(status.state.value.settings)}`}
            workspaceId={workspaceId}
            status={status.state.value}
            onChanged={reloadAll}
          />
          {status.state.value.enabled && (
            <TestEmail workspaceId={workspaceId} onSent={reloadAll} />
          )}
          {log.state.status === "ready" && log.state.value.length > 0 && (
            <DataTable
              caption="Recent emails"
              items={log.state.value}
              getId={(entry) => entry.id}
              empty={<EmptyState title="Nothing sent yet" />}
              columns={[
                { id: "at", header: "When", render: (e) => when(e.createdAt) },
                { id: "to", header: "To", render: (e) => e.toAddress },
                { id: "kind", header: "Kind", render: (e) => e.kind },
                {
                  id: "status",
                  header: "Status",
                  render: (e) =>
                    e.error ? `${e.status}: ${e.error}` : e.status,
                },
              ]}
            />
          )}
        </>
      )}
    </Section>
  );
}

function MailState({ value }: { value: MailStatus }) {
  if (!value.enabled)
    return (
      <Notice variant="info">
        Email is off. Invitations are shared as links, and nothing is sent.
      </Notice>
    );
  if (value.source === "server")
    return (
      <Notice variant="success">
        Email is on for the whole server, set by the server's SMTP_URL. Save
        settings below only if this workspace should send through something
        else.
      </Notice>
    );
  const test = value.lastTest;
  return (
    <Notice variant={test && !test.ok ? "warning" : "success"}>
      Email is on with this workspace's settings.{" "}
      {test
        ? test.ok
          ? `The last test, on ${when(test.at)}, worked.`
          : `The last test, on ${when(test.at)}, failed: ${test.error ?? "unknown error"}`
        : "Send a test email to check them."}
    </Notice>
  );
}

function MailForm({
  workspaceId,
  status,
  onChanged,
}: {
  workspaceId: string;
  status: MailStatus;
  onChanged: () => void;
}) {
  const saved = status.settings;
  const [provider, setProvider] = useState("");
  const [host, setHost] = useState(saved?.host ?? "");
  const [port, setPort] = useState(String(saved?.port ?? 587));
  const [security, setSecurity] = useState<MailSecurity>(
    saved?.security ?? "starttls",
  );
  const [username, setUsername] = useState(saved?.username ?? "");
  const [password, setPassword] = useState("");
  const [fromName, setFromName] = useState(saved?.fromName ?? "");
  const [fromAddress, setFromAddress] = useState(saved?.fromAddress ?? "");
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  const chosen = mailProviders.find((item) => item.id === provider);
  const hasPassword = saved?.hasPassword === true && !!saved;

  function choose(id: string) {
    setProvider(id);
    const next = mailProviders.find((item) => item.id === id);
    if (!next) return;
    setHost(next.host);
    setPort(String(next.port));
    setSecurity(next.security);
  }

  return (
    <Form
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        const done = await submit(async () => {
          try {
            await saveMailSettings(workspaceId, {
              host: host.trim(),
              port: Number(port),
              security,
              username: username.trim(),
              ...(password || !hasPassword ? { password } : {}),
              fromName: fromName.trim(),
              fromAddress: fromAddress.trim(),
            });
            return true;
          } catch (failure) {
            setError(
              failure instanceof Error ? failure.message : "Could not save.",
            );
            return false;
          }
        });
        if (done) {
          setPassword("");
          onChanged();
        }
      }}
    >
      <FormField
        label="Provider"
        hint="Fills in the server details. Choose Other to type your own."
      >
        <select value={provider} onChange={(e) => choose(e.target.value)}>
          <option value="">Other</option>
          {mailProviders.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </FormField>
      {chosen && <Hint>{chosen.help}</Hint>}
      <FormPair>
        <FormField label="Server">
          <input
            required
            value={host}
            autoComplete="off"
            placeholder="smtp.example.com"
            onChange={(e) => setHost(e.target.value)}
          />
        </FormField>
        <FormField label="Port">
          <input
            required
            type="number"
            min={1}
            max={65535}
            value={port}
            onChange={(e) => setPort(e.target.value)}
          />
        </FormField>
      </FormPair>
      <FormField label="Security">
        <select
          value={security}
          onChange={(e) => setSecurity(e.target.value as MailSecurity)}
        >
          {(Object.keys(securityLabels) as MailSecurity[]).map((key) => (
            <option key={key} value={key}>
              {securityLabels[key]}
            </option>
          ))}
        </select>
      </FormField>
      <FormPair>
        <FormField label="Username">
          <input
            value={username}
            autoComplete="off"
            onChange={(e) => setUsername(e.target.value)}
          />
        </FormField>
        <FormField
          label="Password"
          hint={
            hasPassword
              ? "A password is saved. Leave this empty to keep it."
              : undefined
          }
        >
          <input
            type="password"
            value={password}
            autoComplete="new-password"
            onChange={(e) => setPassword(e.target.value)}
          />
        </FormField>
      </FormPair>
      <FormPair>
        <FormField label="Sender name (optional)">
          <input
            value={fromName}
            placeholder="Acme CRM"
            onChange={(e) => setFromName(e.target.value)}
          />
        </FormField>
        <FormField label="Sender address">
          <input
            required
            type="email"
            value={fromAddress}
            placeholder="crm@example.com"
            onChange={(e) => setFromAddress(e.target.value)}
          />
        </FormField>
      </FormPair>
      {error && <Notice variant="error">{error}</Notice>}
      <Actions>
        <Button variant="primary" type="submit" disabled={isPending}>
          {isPending ? "Saving…" : "Save email settings"}
        </Button>
        {status.source === "workspace" && (
          <Button
            disabled={isPending}
            onClick={() =>
              void submit(async () => {
                await removeMailSettings(workspaceId);
                onChanged();
                return true;
              })
            }
          >
            {status.enabled ? "Remove these settings" : "Remove"}
          </Button>
        )}
      </Actions>
    </Form>
  );
}

function TestEmail({
  workspaceId,
  onSent,
}: {
  workspaceId: string;
  onSent: () => void;
}) {
  const [to, setTo] = useState("");
  const [result, setResult] = useState<
    | { ok: boolean; to: string; error: string | null }
    | { message: string }
    | null
  >(null);
  const { isPending, submit } = useAsyncSubmit();
  return (
    <Form
      onSubmit={async (event) => {
        event.preventDefault();
        setResult(null);
        await submit(async () => {
          try {
            setResult(await sendTestEmail(workspaceId, to.trim() || undefined));
            onSent();
          } catch (failure) {
            setResult({
              message:
                failure instanceof Error ? failure.message : "Could not send.",
            });
          }
          return true;
        });
      }}
    >
      <FormField
        label="Send a test email to"
        hint="Leave empty to send it to your own address."
      >
        <input
          type="email"
          value={to}
          placeholder="you@example.com"
          onChange={(e) => setTo(e.target.value)}
        />
      </FormField>
      {result && "message" in result && (
        <Notice variant="error">{result.message}</Notice>
      )}
      {result && "ok" in result && (
        <Notice variant={result.ok ? "success" : "error"}>
          {result.ok
            ? `Sent to ${result.to}. Check the inbox, and the spam folder if it is not there.`
            : result.error}
        </Notice>
      )}
      <Actions>
        <Button type="submit" disabled={isPending}>
          {isPending ? "Sending…" : "Send test email"}
        </Button>
      </Actions>
    </Form>
  );
}
