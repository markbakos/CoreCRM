import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CheckboxGrid } from "./CheckboxGrid";
import { Chip } from "./Chip";
import { CodeBlock } from "./CodeBlock";
import { CopyField } from "./CopyField";
import { CommandPalette } from "./CommandPalette";
import { EditorTabs } from "./EditorTabs";
import { TabPanel, Tabs } from "./Tabs";
import * as Timeline from "./Timeline";
import { ToastProvider } from "./Toast";

describe("task and timeline primitives", () => {
  it("renders a tab list that names its panels and marks the selected tab", () => {
    const markup = renderToStaticMarkup(
      <>
        <Tabs
          label="Sections"
          idPrefix="x"
          value="b"
          onValueChange={() => undefined}
          tabs={[
            { id: "a", label: "Details" },
            { id: "b", label: "Activity" },
          ]}
        />
        <TabPanel idPrefix="x" tabId="a" value="b">
          one
        </TabPanel>
      </>,
    );
    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('aria-label="Sections"');
    expect(markup).toMatch(
      /aria-selected="true"[^>]*>Activity|Activity<\/button>/,
    );
    // The hidden panel stays in the page so its draft survives.
    expect(markup).toContain("hidden");
    expect(markup).toContain("one");
  });

  it("keeps every editor panel mounted and shows tabs only when there are several", () => {
    const one = renderToStaticMarkup(
      <EditorTabs
        label="Parts"
        tabs={[{ id: "a", label: "A", content: "alpha" }]}
      />,
    );
    expect(one).not.toContain('role="tablist"');
    const two = renderToStaticMarkup(
      <EditorTabs
        label="Parts"
        tabs={[
          { id: "a", label: "A", content: "alpha" },
          { id: "b", label: "B", content: "beta" },
        ]}
      />,
    );
    expect(two).toContain("alpha");
    expect(two).toContain("beta");
  });

  it("renders chips by variant and timeline items with a time element", () => {
    expect(
      renderToStaticMarkup(<Chip variant="danger">Overdue</Chip>),
    ).toContain("Overdue");
    const markup = renderToStaticMarkup(
      <Timeline.Root aria-label="History">
        <Timeline.Item marker="•">
          <Timeline.Header>
            Sam moved it
            <Timeline.Time dateTime="2027-01-01T10:00:00Z">Jan 1</Timeline.Time>
          </Timeline.Header>
          <Timeline.Body>Body text</Timeline.Body>
        </Timeline.Item>
      </Timeline.Root>,
    );
    expect(markup).toContain('aria-label="History"');
    expect(markup).toContain('dateTime="2027-01-01T10:00:00Z"');
    expect(markup).toContain("Body text");
  });

  it("provides an announced, empty toast region", () => {
    const markup = renderToStaticMarkup(
      <ToastProvider>
        <p>page</p>
      </ToastProvider>,
    );
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain("page");
  });

  it("labels the command palette and its option list", () => {
    const markup = renderToStaticMarkup(
      <CommandPalette
        label="Search"
        placeholder="Find"
        query=""
        onQueryChange={() => undefined}
        onSelect={() => undefined}
        onClose={() => undefined}
        statusText="Nothing found"
        groups={[
          {
            id: "g",
            label: "Actions",
            items: [{ id: "1", label: "New task" }],
          },
        ]}
      />,
    );
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('role="listbox"');
    expect(markup).toContain("New task");
    expect(markup).toContain("Nothing found");
  });
});

describe("developer primitives", () => {
  it("shows a read-only value that can be copied", () => {
    const markup = renderToStaticMarkup(
      <CopyField label="API key" value="crm_live_abc" />,
    );
    expect(markup).toContain("readOnly");
    expect(markup).toContain('value="crm_live_abc"');
    expect(markup).toContain(">Copy<");
  });

  it("names a code block and keeps its scroll area reachable by keyboard", () => {
    const markup = renderToStaticMarkup(
      <CodeBlock title="Claude Code" code="claude mcp add" />,
    );
    expect(markup).toContain('aria-label="Copy Claude Code"');
    expect(markup).toContain('role="region"');
    expect(markup).toContain('tabindex="0"');
  });

  it("labels every cell of a checkbox grid with its row and column", () => {
    const markup = renderToStaticMarkup(
      <CheckboxGrid
        caption="Access"
        rows={[{ id: "deals", label: "Deals" }]}
        columns={[
          { id: "read", label: "Read" },
          { id: "write", label: "Write" },
        ]}
        selected={new Set(["deals:read"])}
        onChange={() => undefined}
      />,
    );
    expect(markup).toContain('aria-label="Deals, Read"');
    expect(markup).toContain('aria-label="Deals, Write"');
    expect(markup.match(/checked=""/g)).toHaveLength(1);
  });
});
