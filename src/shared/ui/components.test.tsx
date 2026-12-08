import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import * as ActionCard from "./ActionCard";
import * as Board from "./Board";
import { Avatar } from "./Avatar";
import { Button } from "./Button";
describe("shared UI public contracts", () => {
  it("composes non-CRM board content without a domain model", () => {
    const markup = renderToStaticMarkup(
      <Board.Root aria-label="Editorial work">
        <Board.Column title="Drafts" count={1} summary="1 article">
          <ActionCard.Root aria-label="Edit article" disabled>
            <ActionCard.Header>Editorial</ActionCard.Header>
            <ActionCard.Title>Accessible forms</ActionCard.Title>
            <ActionCard.Footer>Ready for review</ActionCard.Footer>
          </ActionCard.Root>
        </Board.Column>
      </Board.Root>,
    );
    expect(markup).toContain('aria-label="Editorial work"');
    expect(markup).toContain('aria-label="Edit article"');
    expect(markup).toContain('disabled=""');
    expect(markup).toContain("Ready for review");
  });
  it("preserves native form semantics and defaults standalone actions to button", () => {
    expect(renderToStaticMarkup(<Button>Cancel</Button>)).toContain(
      'type="button"',
    );
    expect(
      renderToStaticMarkup(
        <Button type="submit" form="preferences" disabled>
          Save
        </Button>,
      ),
    ).toContain('form="preferences"');
  });
  it("handles whitespace and missing avatar names safely", () => {
    expect(
      renderToStaticMarkup(<Avatar name="  Ada   Lovelace  " />),
    ).toContain(">AL</span>");
    expect(renderToStaticMarkup(<Avatar name=" " />)).toContain(">?</span>");
  });
});
