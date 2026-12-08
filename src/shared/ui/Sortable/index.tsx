import { type ComponentProps, type ReactNode } from "react";
import { Accessibility } from "@dnd-kit/dom";
import {
  DragDropProvider,
  DragOverlay,
  useDroppable,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { SortableKeyboardPlugin } from "@dnd-kit/dom/sortable";

export type SortableGroup = { id: string; itemIds: readonly string[] };
export type SortableMove = {
  itemId: string;
  groupId: string;
  beforeId: string | null;
};
export type RootProps = {
  groups: readonly SortableGroup[];
  onMove: (move: SortableMove) => boolean;
  children: ReactNode;
  renderOverlay: (itemId: string) => ReactNode;
};
const accessibility = Accessibility.configure({
  screenReaderInstructions: {
    draggable:
      "Press Space to pick up, arrow keys to move, Space to drop, or Escape to cancel. The Move button also provides destination and position controls.",
  },
  announcements: {
    dragstart: ({ operation }: DragStartEvent) =>
      `Picked up ${operation.source?.data.label ?? "item"}.`,
    dragover: ({ operation }: DragOverEvent) => {
      const { target } = operation;
      return isSortable(target)
        ? `Over ${target.data.label}, position ${target.index + 1} in ${target.group}.`
        : target
          ? `Over ${target.data.groupId}.`
          : undefined;
    },
    dragend: ({ canceled }: DragEndEvent) =>
      canceled ? "Move canceled." : "Drag ended.",
  },
});

export function Root({ groups, onMove, children, renderOverlay }: RootProps) {
  return (
    <DragDropProvider
      plugins={(defaults) => [
        ...defaults.filter((plugin) => plugin !== Accessibility),
        accessibility,
      ]}
      onDragEnd={(event, manager) => {
        const { source, target } = event.operation;
        if (event.canceled || !target || !isSortable(source)) return;
        if (source.id === target.id) return;
        const groupId = isSortable(target)
          ? String(target.group)
          : String(target.data.groupId);
        const destination = groups.find((group) => group.id === groupId);
        if (!destination) return;
        const itemId = String(source.id);
        const peers = destination.itemIds.filter((id) => id !== itemId);
        let index = peers.length;
        if (isSortable(target)) {
          index = peers.indexOf(String(target.id));
          if (index < 0) return;
          const isKeyboard =
            event.operation.activatorEvent instanceof KeyboardEvent;
          const isAfter = isKeyboard
            ? source.initialGroup === target.group &&
              source.initialIndex < target.index
            : target.shape != null &&
              event.operation.position.current.y > target.shape.center.y;
          if (isAfter) index += 1;
        }
        if (source.initialGroup === groupId && source.initialIndex === index)
          return;
        if (!onMove({ itemId, groupId, beforeId: peers[index] ?? null }))
          event.suspend().abort();
        if (event.operation.activatorEvent instanceof KeyboardEvent) {
          requestAnimationFrame(() => {
            const handle = manager.registry.draggables.get(itemId)?.handle;
            if (handle instanceof HTMLElement) handle.focus();
          });
        }
      }}
    >
      {children}
      <DragOverlay dropAnimation={null}>
        {(source) => (
          <div aria-hidden="true" inert>
            {renderOverlay(String(source.id))}
          </div>
        )}
      </DragOverlay>
    </DragDropProvider>
  );
}

export type GroupProps = Omit<ComponentProps<"div">, "ref"> & {
  groupId: string;
};
export function Group({ groupId, className = "", ...props }: GroupProps) {
  const { ref, isDropTarget } = useDroppable({
    id: `group:${groupId}`,
    type: "sortable-group",
    accept: "sortable-item",
    collisionPriority: -1,
    data: { groupId },
  });
  return (
    <div
      {...props}
      ref={ref}
      data-drop-target={isDropTarget || undefined}
      className={`sortable-group ${className}`.trim()}
    />
  );
}

export type ItemProps = Omit<ComponentProps<"div">, "children" | "ref"> & {
  itemId: string;
  groupId: string;
  index: number;
  label: string;
  children: (controls: {
    handleRef: (node: Element | null) => void;
  }) => ReactNode;
};
export function Item({
  itemId,
  groupId,
  index,
  label,
  children,
  className = "",
  ...props
}: ItemProps) {
  const { ref, handleRef, isDragSource, isDropTarget } = useSortable({
    id: itemId,
    index,
    group: groupId,
    type: "sortable-item",
    accept: "sortable-item",
    data: { label },
    transition: null,
    plugins: [SortableKeyboardPlugin],
  });
  return (
    <div
      {...props}
      ref={ref}
      data-item-id={itemId}
      data-dragging={isDragSource || undefined}
      data-drop-target={(isDropTarget && !isDragSource) || undefined}
      className={`sortable-item ${className}`.trim()}
    >
      {children({ handleRef })}
    </div>
  );
}
