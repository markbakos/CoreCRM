import { useState, type FormEvent } from "react";
import { RequestError } from "../../shared/lib/apiRequest";
import { Button } from "../../shared/ui/Button";
import { FormField } from "../../shared/ui/FormField";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { signIn } from "./api";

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
    <form className="auth-form" onSubmit={handleSubmit}>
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
      <small>Ask your workspace owner for access.</small>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={isPending}>
        {isPending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}

export type SignInPageProps = {
  onSignedIn: () => void;
};

export function SignInPage({ onSignedIn }: SignInPageProps) {
  return (
    <main className="auth-page">
      <section className="auth-panel">
        <h1>Sign in to CoreCRM</h1>
        <SignInForm onSignedIn={onSignedIn} />
      </section>
    </main>
  );
}
