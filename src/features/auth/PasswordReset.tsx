import { useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import { Form, FormField } from "../../shared/ui/FormField";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Actions } from "../../shared/ui/Stack";
import { completePasswordReset, requestPasswordReset } from "./api";

/** Asks for a reset link. The answer is the same whether or not the address has an account. */
export function ForgotPasswordForm({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  if (sent)
    return (
      <>
        <Notice variant="success">
          If that address has an account, a link to choose a new password is on
          its way. It works once and expires in an hour.
        </Notice>
        <Actions>
          <Button onClick={onBack}>Back to sign in</Button>
        </Actions>
      </>
    );
  return (
    <Form
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        const done = await submit(async () => {
          try {
            await requestPasswordReset(email.trim());
            return true;
          } catch (failure) {
            setError(
              failure instanceof Error ? failure.message : "Could not send.",
            );
            return false;
          }
        });
        if (done) setSent(true);
      }}
    >
      <FormField label="Email">
        <input
          required
          type="email"
          autoComplete="username"
          disabled={isPending}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </FormField>
      <Hint>We will email you a link to choose a new password.</Hint>
      {error && <Notice variant="error">{error}</Notice>}
      <Actions>
        <Button variant="primary" type="submit" disabled={isPending}>
          {isPending ? "Sending…" : "Send reset link"}
        </Button>
        <Button onClick={onBack}>Back to sign in</Button>
      </Actions>
    </Form>
  );
}

/** Choosing a new password from an emailed link. */
export function ResetPasswordForm({
  token,
  onFinished,
}: {
  token: string;
  onFinished: () => void;
}) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const { isPending, submit } = useAsyncSubmit();
  if (changed)
    return (
      <>
        <Notice variant="success">
          Your password was changed. Sign in with the new one.
        </Notice>
        <Actions>
          <Button variant="primary" onClick={onFinished}>
            Go to sign in
          </Button>
        </Actions>
      </>
    );
  const mismatch = again !== "" && again !== password;
  return (
    <Form
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        const done = await submit(async () => {
          try {
            await completePasswordReset(token, password);
            return true;
          } catch (failure) {
            setError(
              failure instanceof Error
                ? failure.message
                : "Could not change the password.",
            );
            return false;
          }
        });
        if (done) setChanged(true);
      }}
    >
      <FormField label="New password" hint="At least 12 characters.">
        <input
          required
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          disabled={isPending}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </FormField>
      <FormField label="Repeat the new password">
        <input
          required
          type="password"
          autoComplete="new-password"
          maxLength={128}
          disabled={isPending}
          value={again}
          onChange={(event) => setAgain(event.target.value)}
        />
      </FormField>
      {mismatch && <Notice variant="error">The passwords do not match.</Notice>}
      {error && <Notice variant="error">{error}</Notice>}
      <Actions>
        <Button
          variant="primary"
          type="submit"
          disabled={isPending || password.length < 12 || password !== again}
        >
          {isPending ? "Saving…" : "Change password"}
        </Button>
      </Actions>
    </Form>
  );
}
