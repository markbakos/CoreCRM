import { useState, type FormEvent } from "react";
import { RequestError } from "../../shared/lib/apiRequest";
import { Button } from "../../shared/ui/Button";
import { AuthPage, AuthPanel } from "../../shared/ui/AuthPage";
import { Form, FormField } from "../../shared/ui/FormField";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { signIn } from "./api";
import { Hint, Notice } from "../../shared/ui/Notice";

export type SignInFormProps = {
  onSignedIn: () => void;
  email?: string;
};

export function SignInForm({ onSignedIn, email }: SignInFormProps) {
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
    </Form>
  );
}

export type SignInPageProps = {
  onSignedIn: () => void;
};

export function SignInPage({ onSignedIn }: SignInPageProps) {
  return (
    <AuthPage>
      <AuthPanel>
        <h1>Sign in to CoreCRM</h1>
        <SignInForm onSignedIn={onSignedIn} />
      </AuthPanel>
    </AuthPage>
  );
}
