import { useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { isLocalMode } from "../../shared/lib/appMode";
import { Button } from "../../shared/ui/Button";
import { CurrencySelect } from "../../shared/ui/CurrencySelect";
import { Form, FormField } from "../../shared/ui/FormField";
import { signIn } from "../auth";
import { completeSetup, type PipelineTemplate, type SetupStatus } from "./api";
import { Hint, Notice } from "../../shared/ui/Notice";
import { AuthPage, AuthPanel } from "../../shared/ui/AuthPage";
import { RadioCard, RadioCardGroup } from "../../shared/ui/RadioCard";

type SetupPageProps = {
  status: SetupStatus;
  onFinished: () => void;
};

const pipelineTemplateOptions: readonly {
  id: PipelineTemplate;
  title: string;
  stages: string;
}[] = [
  {
    id: "sales",
    title: "Sales",
    stages: "New, Qualified, Proposal, Negotiation, Won, Lost",
  },
  {
    id: "services",
    title: "Services and projects",
    stages:
      "Enquiry, Discovery call, Quote sent, Negotiation, Booked, Declined",
  },
  {
    id: "simple",
    title: "Keep it simple",
    stages: "Lead, In conversation, Won, Lost",
  },
];

function guessCurrency() {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    return (region && regionCurrency[region]) || "USD";
  } catch {
    return "USD";
  }
}
const regionCurrency: Record<string, string> = {
  GB: "GBP",
  US: "USD",
  CA: "CAD",
  AU: "AUD",
  NZ: "NZD",
  IN: "INR",
  JP: "JPY",
  CH: "CHF",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  PL: "PLN",
  BR: "BRL",
  MX: "MXN",
  ZA: "ZAR",
  SG: "SGD",
  DE: "EUR",
  FR: "EUR",
  ES: "EUR",
  IT: "EUR",
  NL: "EUR",
  IE: "EUR",
  PT: "EUR",
  BE: "EUR",
  AT: "EUR",
  FI: "EUR",
};

export function SetupPage({ status, onFinished }: SetupPageProps) {
  const [workspace, setWorkspace] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [currency, setCurrency] = useState(guessCurrency);
  const [template, setTemplate] = useState<PipelineTemplate>("sales");
  const [setupCode, setSetupCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();

  return (
    <AuthPage>
      <AuthPanel>
        <h1>Set up CoreCRM</h1>
        <p>
          {isLocalMode
            ? "Name your workspace to start. Everything you enter is saved in this browser on this device only, with nothing sent anywhere. Back it up from Import and export."
            : "Create the owner account and your workspace. This only appears once; afterwards teammates join by invitation."}
        </p>
        <Form
          onSubmit={async (event) => {
            event.preventDefault();
            if (!isLocalMode && password.length < 12)
              return setError("Use a password with at least 12 characters.");
            if (!isLocalMode && password !== confirm)
              return setError("The passwords do not match.");
            setError(null);
            const done = await submit(async () => {
              try {
                // This device has no accounts, so the sign-in details are placeholders.
                const account = isLocalMode
                  ? {
                      email: "you@this-browser.invalid",
                      password: "this-browser-only",
                    }
                  : { email: email.trim(), password };
                await completeSetup({
                  workspace: workspace.trim(),
                  name: name.trim(),
                  ...account,
                  currency,
                  template,
                  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  ...(status.requiresSetupCode ? { setupCode } : {}),
                });
                await signIn(account);
                return true;
              } catch (failure) {
                setError(
                  failure instanceof Error
                    ? failure.message
                    : "Setup could not be completed.",
                );
                return false;
              }
            });
            if (done) onFinished();
          }}
        >
          {status.requiresSetupCode && !isLocalMode && (
            <FormField
              label="Setup code"
              hint="Shown in the terminal or host logs where you started CoreCRM."
            >
              <input
                required
                autoComplete="off"
                disabled={isPending}
                value={setupCode}
                onChange={(event) => setSetupCode(event.target.value)}
              />
            </FormField>
          )}
          <FormField label="Workspace name" hint="Usually your company name.">
            <input
              required
              maxLength={100}
              autoComplete="organization"
              disabled={isPending}
              value={workspace}
              onChange={(event) => setWorkspace(event.target.value)}
            />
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
          {!isLocalMode && (
            <FormField label="Your email">
              <input
                required
                type="email"
                maxLength={254}
                autoComplete="username"
                disabled={isPending}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </FormField>
          )}
          {!isLocalMode && (
            <FormField label="Password" hint="At least 12 characters.">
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
          )}
          {!isLocalMode && (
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
          )}
          <FormField
            label="Default currency"
            hint="You can set a different currency on each deal."
          >
            <CurrencySelect
              disabled={isPending}
              value={currency}
              onValueChange={setCurrency}
            />
          </FormField>
          <RadioCardGroup legend="Starting pipeline" disabled={isPending}>
            {pipelineTemplateOptions.map((option) => (
              <RadioCard
                key={option.id}
                name="template"
                title={option.title}
                description={option.stages}
                checked={template === option.id}
                onChange={() => setTemplate(option.id)}
              />
            ))}
            <Hint>You can change the stages later in Settings.</Hint>
          </RadioCardGroup>
          {error && <Notice variant="error">{error}</Notice>}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={isPending}
          >
            {isPending ? "Setting up…" : "Create workspace"}
          </Button>
        </Form>
      </AuthPanel>
    </AuthPage>
  );
}
