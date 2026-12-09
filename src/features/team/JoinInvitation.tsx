import { useEffect, useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import { Form, FormField } from "../../shared/ui/FormField";
import { SignInForm, signIn } from "../auth";
import { invitationLinks, type InvitationPreview } from "./api";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Actions } from "../../shared/ui/Stack";

type JoinInvitationProps = {
  token: string;
  // The signed-in user, if any.
  user: { name: string; email: string } | null;
  onSignOut: () => void;
  // Called when the invitation is accepted, or the person gives up.
  onFinished: (joined: boolean) => void;
};

type View =
  | { status: "loading" }
  | { status: "invalid"; message: string }
  | { status: "ready"; preview: InvitationPreview };

const roleText = { admin: "an admin", member: "a member" } as const;

export function JoinInvitation({
  token,
  user,
  onSignOut,
  onFinished,
}: JoinInvitationProps) {
  const [view, setView] = useState<View>({ status: "loading" });
  useEffect(() => {
    let active = true;
    invitationLinks.lookup(token).then(
      (preview) => active && setView({ status: "ready", preview }),
      (error: unknown) =>
        active &&
        setView({
          status: "invalid",
          message:
            error instanceof Error
              ? error.message
              : "This invitation could not be opened.",
        }),
    );
    return () => {
      active = false;
    };
  }, [token]);

  if (view.status === "loading")
    return <Hint role="status">Checking your invitation…</Hint>;
  if (view.status === "invalid")
    return (
      <>
        <h1>Invitation unavailable</h1>
        <Notice variant="error">{view.message}</Notice>
        <Actions>
          <Button onClick={() => onFinished(false)}>Continue to CoreCRM</Button>
        </Actions>
      </>
    );
  const { preview } = view;
  const heading = (
    <>
      <h1>Join {preview.workspace}</h1>
      <p>
        {preview.invitedBy} invited <strong>{preview.email}</strong> to join as{" "}
        {roleText[preview.role]}.
      </p>
    </>
  );
  if (user && user.email.toLowerCase() !== preview.email)
    return (
      <>
        {heading}
        <Notice variant="warning">
          You are signed in as {user.email}. This invitation is for{" "}
          {preview.email}. Sign out, then open the link again.
        </Notice>
        <Actions>
          <Button onClick={onSignOut}>Sign out</Button>
          <Button onClick={() => onFinished(false)}>Not now</Button>
        </Actions>
      </>
    );
  if (user)
    return (
      <>
        {heading}
        <AcceptSignedIn
          token={token}
          workspace={preview.workspace}
          onFinished={onFinished}
        />
      </>
    );
  if (preview.hasAccount)
    return (
      <>
        {heading}
        <Hint>You already have an account. Sign in to accept.</Hint>
        <SignInForm
          email={preview.email}
          onSignedIn={() => {
            void invitationLinks.acceptSignedIn(token).then(
              () => onFinished(true),
              () => onFinished(false),
            );
          }}
        />
      </>
    );
  return (
    <>
      {heading}
      <CreateAccount token={token} preview={preview} onFinished={onFinished} />
    </>
  );
}

function AcceptSignedIn({
  token,
  workspace,
  onFinished,
}: {
  token: string;
  workspace: string;
  onFinished: (joined: boolean) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  return (
    <>
      {error && <Notice variant="error">{error}</Notice>}
      <Button
        variant="primary"
        size="lg"
        disabled={isPending}
        onClick={async () => {
          setError(null);
          const done = await submit(async () => {
            try {
              await invitationLinks.acceptSignedIn(token);
              return true;
            } catch (failure) {
              setError(
                failure instanceof Error ? failure.message : "Could not join.",
              );
              return false;
            }
          });
          if (done) onFinished(true);
        }}
      >
        {isPending ? "Joining…" : `Join ${workspace}`}
      </Button>
    </>
  );
}

function CreateAccount({
  token,
  preview,
  onFinished,
}: {
  token: string;
  preview: InvitationPreview;
  onFinished: (joined: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  return (
    <Form
      onSubmit={async (event) => {
        event.preventDefault();
        if (password.length < 12)
          return setError("Use a password with at least 12 characters.");
        if (password !== confirm)
          return setError("The passwords do not match.");
        setError(null);
        const done = await submit(async () => {
          try {
            await invitationLinks.accept({
              token,
              name: name.trim(),
              password,
            });
            await signIn({ email: preview.email, password });
            return true;
          } catch (failure) {
            setError(
              failure instanceof Error
                ? failure.message
                : "Could not create your account.",
            );
            return false;
          }
        });
        if (done) onFinished(true);
      }}
    >
      <FormField label="Email">
        <input readOnly value={preview.email} autoComplete="username" />
      </FormField>
      <FormField label="Your name">
        <input
          required
          maxLength={100}
          autoComplete="name"
          disabled={isPending}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>
      <FormField label="Choose a password" hint="At least 12 characters.">
        <input
          required
          type="password"
          maxLength={128}
          autoComplete="new-password"
          disabled={isPending}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </FormField>
      <FormField label="Confirm password">
        <input
          required
          type="password"
          maxLength={128}
          autoComplete="new-password"
          disabled={isPending}
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
        />
      </FormField>
      {error && <Notice variant="error">{error}</Notice>}
      <Button type="submit" variant="primary" size="lg" disabled={isPending}>
        {isPending ? "Creating account…" : "Create account and join"}
      </Button>
    </Form>
  );
}
