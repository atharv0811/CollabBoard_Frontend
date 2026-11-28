import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { diffElements, isEmptyDiff } from "../src/features/collaboration/lib/elementDiff.ts";
import { createCollabStore } from "../src/features/collaboration/store/collabStore.ts";
import { DEFAULT_STYLE, type CanvasElement } from "../src/features/workspace/canvas/elements.ts";
import { DEFAULT_VIEWPORT } from "../src/features/workspace/canvas/viewport.ts";
import { createWorkspaceStore } from "../src/features/workspace/store/workspaceStore.ts";

const rect = (id: string, x = 0): CanvasElement => ({
  id,
  type: "rectangle",
  style: DEFAULT_STYLE,
  x,
  y: 0,
  width: 10,
  height: 10,
});

const image = (id: string, objectKey: string): CanvasElement => ({
  id,
  type: "image",
  style: DEFAULT_STYLE,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  objectKey,
});

const load = (elements: CanvasElement[] = []) => {
  const store = createWorkspaceStore();
  store.getState().loadDocument("b", { elements, viewport: DEFAULT_VIEWPORT });
  return store;
};

describe("diffElements", () => {
  test("classifies created, updated and deleted elements by id", () => {
    const diff = diffElements([rect("a"), rect("b")], [rect("a", 5), rect("c")]);

    assert.deepEqual(diff.updated, [rect("a", 5)]);
    assert.deepEqual(diff.created, [rect("c")]);
    assert.deepEqual(diff.deletedIds, ["b"]);
  });

  test("reports nothing for structurally equal elements", () => {
    assert.equal(isEmptyDiff(diffElements([rect("a")], [rect("a")])), true);
    assert.equal(isEmptyDiff(diffElements([rect("a")], [{ ...rect("a") }])), true);
  });

  test("hides images that are still uploading and creates them once the key arrives", () => {
    assert.equal(isEmptyDiff(diffElements([], [image("i", "")])), true);
    assert.equal(isEmptyDiff(diffElements([image("i", "")], [])), true);
    assert.deepEqual(diffElements([image("i", "")], [image("i", "k")]).created, [image("i", "k")]);
  });
});

describe("workspace store: collaboration support", () => {
  test("read-only mode blocks every edit and history travel", () => {
    const store = load([rect("a")]);
    store.getState().updateElements([rect("a", 3)]);
    store.getState().setReadOnly(true);

    store.getState().addElement(rect("b"));
    store.getState().updateElements([rect("a", 9)]);
    store.getState().deleteElements(["a"]);

    assert.deepEqual(store.getState().elements, [rect("a", 3)]);
    assert.equal(store.getState().undo(), false);
    assert.deepEqual(store.getState().elements, [rect("a", 3)]);

    store.getState().setReadOnly(false);
    assert.equal(store.getState().undo(), true);
  });

  test("loading another board clears read-only mode", () => {
    const store = load();
    store.getState().setReadOnly(true);
    store.getState().loadDocument("other", { elements: [], viewport: DEFAULT_VIEWPORT });

    assert.equal(store.getState().readOnly, false);
  });

  test("applyRemoteChanges upserts and deletes without recording history", () => {
    const store = load([rect("a"), rect("b")]);

    store.getState().applyRemoteChanges({ created: [rect("c")], updated: [rect("a", 4)], deletedIds: ["b"] });

    assert.deepEqual(store.getState().elements, [rect("a", 4), rect("c")]);
    assert.equal(store.getState().history.past.length, 0);
    assert.equal(store.getState().history.future.length, 0);
  });

  test("applyRemoteChanges keeps element identity when nothing changed", () => {
    const store = load([rect("a")]);
    const before = store.getState().elements;

    store.getState().applyRemoteChanges({ created: [], updated: [rect("a")], deletedIds: ["ghost"] });

    assert.equal(store.getState().elements, before);
  });

  test("remote changes are rebased into undo and redo snapshots", () => {
    const store = load([rect("a")]);
    store.getState().addElement(rect("mine"));
    store.getState().undo();
    store.getState().redo();

    store.getState().applyRemoteChanges({ created: [rect("theirs")], updated: [rect("a", 8)], deletedIds: [] });
    store.getState().undo();

    assert.deepEqual(
      store
        .getState()
        .elements.map((element) => element.id)
        .sort(),
      ["a", "theirs"],
    );
    assert.equal((store.getState().elements.find((element) => element.id === "a") as { x: number }).x, 8);

    store.getState().applyRemoteChanges({ created: [], updated: [], deletedIds: ["theirs"] });
    store.getState().redo();
    assert.deepEqual(
      store
        .getState()
        .elements.map((element) => element.id)
        .sort(),
      ["a", "mine"],
    );
  });

  test("a remote update does not resurrect an element that a snapshot did not contain", () => {
    const store = load();
    store.getState().addElement(rect("mine"));

    store.getState().applyRemoteChanges({ created: [], updated: [rect("mine", 6)], deletedIds: [] });
    store.getState().undo();

    assert.deepEqual(store.getState().elements, []);
  });

  test("replaceElements swaps in the server snapshot, resets history and keeps uploading images", () => {
    const store = load([rect("old")]);
    store.getState().addElement(rect("local"));
    store.getState().finishDrawing(image("uploading", ""));
    store.getState().setSelection(["old", "uploading"]);

    store.getState().replaceElements([rect("server")]);

    assert.deepEqual(
      store.getState().elements.map((element) => element.id),
      ["server", "uploading"],
    );
    assert.equal(store.getState().history.past.length, 0);
    assert.deepEqual(store.getState().selectedIds, ["uploading"]);
  });
});

describe("collab store", () => {
  test("presence, cursors and selections follow users joining and leaving", () => {
    const store = createCollabStore();
    const bob = { userId: "bob", name: "Bob", avatarUrl: null, tone: "sky" as const };
    store.getState().setPresence(null, [bob]);
    store.getState().cursorMoved("bob", { x: 1, y: 2 });
    store.getState().selectionChanged("bob", ["a"]);

    assert.deepEqual(store.getState().cursors.bob, { x: 1, y: 2 });

    store.getState().userLeft("bob");
    assert.deepEqual(store.getState().users, {});
    assert.deepEqual(store.getState().cursors, {});
    assert.deepEqual(store.getState().selections, {});
  });

  test("reset returns to the initial state", () => {
    const store = createCollabStore();
    store.getState().setStatus("connected");
    store.getState().setRevision(3);
    store.getState().reset();

    assert.equal(store.getState().status, "idle");
    assert.equal(store.getState().revision, null);
  });
});
