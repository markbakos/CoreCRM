export function LocalStartNotice({
  outcome,
}: {
  outcome: "open-elsewhere" | "unsupported" | "failed";
}) {
  return (
    <main className="auth-page">
      <section className="auth-panel">
        <h1>CoreCRM</h1>
        <p role="alert">
          {outcome === "open-elsewhere"
            ? "CoreCRM is already open in another tab or window. Close this one and use that one, or close both and reopen. Only one can use the data saved in this browser at a time."
            : outcome === "unsupported"
              ? "This browser cannot store CoreCRM data on this device. Use a current version of Chrome, Edge, Firefox or Safari, and not a private window."
              : "CoreCRM could not open its saved data. Reload the page. If this keeps happening, the browser may be blocking storage for this site."}
        </p>
      </section>
    </main>
  );
}
