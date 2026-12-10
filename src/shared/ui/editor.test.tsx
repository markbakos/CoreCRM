import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DataTable } from "./DataTable";
import { EditorDialog } from "./EditorDialog";
import { FormField } from "./FormField";

describe("shared editor primitives", () => {
  it("labels the dialog and keeps native child controls inside its body", () => {
    const markup = renderToStaticMarkup(
      <EditorDialog
        title="Edit article"
        description="Update the draft."
        isDirty={false}
        onClose={() => {}}
        className="custom"
      >
        <form>
          <FormField label="Headline" hint="Keep it brief.">
            <input name="headline" required />
          </FormField>
        </form>
      </EditorDialog>,
    );
    expect(markup).toContain('class="editor-dialog custom"');
    expect(markup).toMatch(
      /aria-labelledby="([^"]+)".*<h2 id="\1">Edit article<\/h2>/,
    );
    expect(markup).toMatch(
      /aria-describedby="([^"]+)".*<p id="\1">Update the draft\.<\/p>/,
    );
    expect(markup).toContain('aria-label="Close editor"');
    expect(markup).toContain('type="button"');
    expect(markup).toContain('<div class="editor-body">');
    expect(markup).toContain(
      '<label class="ui-field">Headline<input required="" name="headline"/><small>Keep it brief.</small></label>',
    );
    expect(markup).not.toContain('open=""');
  });

  it("renders native table semantics and forwards native table props", () => {
    const markup = renderToStaticMarkup(
      <DataTable
        items={[{ id: "a", name: "Article" }]}
        getId={(item) => item.id}
        columns={[{ id: "name", header: "Name", render: (item) => item.name }]}
        caption="Drafts"
        empty={<p>No drafts.</p>}
        className="custom"
      />,
    );
    expect(markup).toContain(
      '<div class="ui-table-scroll ui-data-table"><table class="custom">',
    );
    expect(markup).toContain("<caption>Drafts</caption>");
    expect(markup).toContain('<th scope="col">Name</th>');
    expect(markup).toContain("<tbody><tr><td>Article</td></tr></tbody>");
    expect(markup).not.toContain("No drafts.");
  });

  it("renders composed empty content without calling row renderers", () => {
    expect(
      renderToStaticMarkup(
        <DataTable
          items={[]}
          getId={() => {
            throw new Error("No row exists");
          }}
          columns={[]}
          caption="Drafts"
          empty={<p>No drafts.</p>}
        />,
      ),
    ).toBe("<p>No drafts.</p>");
  });
});
