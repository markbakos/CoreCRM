import { useEffect, useState, type FormEvent } from "react";
import { RequestError } from "../../shared/lib/apiRequest";
import { Button } from "../../shared/ui/Button";
import { AuthPage, AuthPanel } from "../../shared/ui/AuthPage";
import { Form, FormField } from "../../shared/ui/FormField";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { getEmailStatus, signIn } from "./api";
import { ForgotPasswordForm } from "./PasswordReset";
import { Hint, Notice } from "../../shared/ui/Notice";

export type SignInFormProps = {
  onSignedIn: () => void;
  email?: string;
  /** Shows "Forgot password?" when set. */
  onForgotPassword?: () => void;
};

export function SignInForm({
  onSignedIn,
  email,
  onForgotPassword,
}: SignInFormProps) {
  const [draftEmail, setDraftEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  const emailValue = email ?? draftEmail;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const succeeded = await submit(async () => {
      setError(null);
      try {
        await signIn({ email: emailValue, password });
        return true;
      } catch (cause) {
        setError(
          cause instanceof RequestError
            ? cause.status === 401
              ? "Email or password is incorrect."
              : cause.message
            : "Unable to sign in. Please try again.",
        );
        return false;
      }
    });
    if (succeeded) onSignedIn();
  }

  return (
    <Form onSubmit={handleSubmit}>
      <FormField label="Email">
        <input
          disabled={isPending}
          autoComplete="username"
          type="email"
          required
          readOnly={email !== undefined}
          value={emailValue}
          onChange={(event) => setDraftEmail(event.currentTarget.value)}
        />
      </FormField>
      <FormField label="Password">
        <input
          disabled={isPending}
          autoComplete="current-password"
          type="password"
          required
          maxLength={128}
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
      </FormField>
      <Hint>Ask your workspace owner for access.</Hint>
      {error && <Notice variant="error">{error}</Notice>}
      <Button type="submit" variant="primary" size="lg" disabled={isPending}>
        {isPending ? "Signing in…" : "Sign in"}
      </Button>
      {onForgotPassword && (
        <Button variant="text" onClick={onForgotPassword}>
          Forgot password?
        </Button>
      )}
    </Form>
  );
}

export type SignInPageProps = {
  onSignedIn: () => void;
};

export function SignInPage({ onSignedIn }: SignInPageProps) {
  const [canReset, setCanReset] = useState(false);
  const [view, setView] = useState<"signin" | "forgot">("signin");
  // Offered only when the server can send email; if the check fails the page simply omits it.
  useEffect(() => {
    const controller = new AbortController();
    getEmailStatus(controller.signal).then(
      (status) => setCanReset(status.enabled),
      () => undefined,
    );
    return () => controller.abort();
  }, []);
  return (
    <AuthPage>
      <AuthPanel>
        <h1>
          {view === "forgot" ? "Reset your password" : "Sign in to CoreCRM"}
        </h1>
        {view === "forgot" ? (
          <ForgotPasswordForm onBack={() => setView("signin")} />
        ) : (
          <SignInForm
            onSignedIn={onSignedIn}
            {...(canReset ? { onForgotPassword: () => setView("forgot") } : {})}
          />
        )}
      </AuthPanel>
    </AuthPage>
  );
}
