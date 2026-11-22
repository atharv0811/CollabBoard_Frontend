/**
 * Unit tests for removing deleted images from storage: an image is only deleted once the saved
 * board no longer contains it and undo/redo can no longer bring it back.
 * Run: bun run test:unit
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createImageCleanup } from "../src/features/uploads/lib/imageCleanup.ts";
import { DEFAULT_STYLE, type CanvasElement, type ImageElement } from "../src/features/workspace/canvas/elements.ts";
import { DEFAULT_VIEWPORT } from "../src/features/workspace/canvas/viewport.ts";
import { createWorkspaceStore, type WorkspaceState } from "../src/features/workspace/store/workspaceStore.ts";

const imageElement = (id: string, objectKey: string): ImageElement => ({
  id,
  type: "image",
  style: DEFAULT_STYLE,
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  objectKey,
});

const rectangle: CanvasElement = {
  id: "rect",
  type: "rectangle",
  style: DEFAULT_STYLE,
  x: 0,
  y: 0,
  width: 10,
  height: 10,
};

const restorable = ({ elements, history }: WorkspaceState) => [elements, ...history.past, ...history.future];

function setUp(options: { failWith?: unknown } = {}) {
  const deleteRequests: string[] = [];
  const deleted: string[] = [];
  const failed: string[] = [];
  let failWith = options.failWith;
  const cleanup = createImageCleanup({
    deleteImage: async (objectKey) => {
      deleteRequests.push(objectKey);
      if (failWith) throw failWith;
    },
    onImageDeleted: (objectKey) => deleted.push(objectKey),
    onImageDeleteFailed: (objectKey) => failed.push(objectKey),
  });
  const store = createWorkspaceStore();
  store.getState().loadDocument("board", {
    elements: [imageElement("img", "key-1"), rectangle],
    viewport: DEFAULT_VIEWPORT,
  });
  cleanup.boardOpened("board", store.getState().elements);

  const editAndSave = (edit: () => void) => {
    edit();
    cleanup.restorableImagesChanged("board", restorable(store.getState()));
    cleanup.documentSaved("board", store.getState().elements);
    return cleanup.deletePermanentlyDeletedImages();
  };

  return {
    cleanup,
    store,
    editAndSave,
    deleteRequests,
    deleted,
    failed,
    stopFailing: () => (failWith = undefined),
  };
}

describe("deleting images from storage", () => {
  test("a deleted image is kept in storage while undo can restore it", async () => {
    const { store, editAndSave, deleteRequests } = setUp();
    await editAndSave(() => store.getState().deleteElements(["img"]));

    assert.deepEqual(
      store.getState().elements.map((element) => element.id),
      ["rect"],
    );
    assert.deepEqual(deleteRequests, []);

    store.getState().undo();
    assert.equal(store.getState().elements[0]?.type, "image");
  });

  test("the image is deleted once its deletion is saved and can no longer be undone", async () => {
    const { cleanup, store, editAndSave, deleteRequests, deleted } = setUp();
    await editAndSave(() => store.getState().deleteElements(["img"]));

    cleanup.restorableImagesChanged("board", [store.getState().elements]);
    await cleanup.deletePermanentlyDeletedImages();

    assert.deepEqual(deleteRequests, ["key-1"]);
    assert.deepEqual(deleted, ["key-1"]);
  });

  test("the image is deleted when undoing its upload and then editing discards the redo step", async () => {
    const { store, editAndSave, deleteRequests } = setUp();
    await editAndSave(() => store.getState().addElement(imageElement("new", "key-2")));
    await editAndSave(() => store.getState().undo());
    assert.deepEqual(deleteRequests, []);

    await editAndSave(() => store.getState().deleteElements(["rect"]));
    assert.deepEqual(deleteRequests, ["key-2"]);
  });

  test("an unsaved deletion never deletes the stored image", async () => {
    const { cleanup, store, deleteRequests } = setUp();
    store.getState().deleteElements(["img"]);
    cleanup.restorableImagesChanged("board", [store.getState().elements]);
    await cleanup.deletePermanentlyDeletedImages();

    assert.deepEqual(deleteRequests, []);
  });

  test("deleting a shape never calls the image delete API", async () => {
    const { cleanup, store, editAndSave, deleteRequests } = setUp();
    await editAndSave(() => store.getState().deleteElements(["rect"]));
    cleanup.restorableImagesChanged("board", [store.getState().elements]);
    await cleanup.deletePermanentlyDeletedImages();

    assert.deepEqual(deleteRequests, []);
  });

  test("leaving a board deletes images only its cleared history referenced", async () => {
    const { cleanup, store, editAndSave, deleteRequests } = setUp();
    await editAndSave(() => store.getState().deleteElements(["img"]));
    assert.deepEqual(deleteRequests, []);

    cleanup.restorableImagesChanged("board", [store.getState().elements]);
    store.getState().loadDocument("other", { elements: [], viewport: DEFAULT_VIEWPORT });
    cleanup.boardOpened("other", store.getState().elements);
    await cleanup.deletePermanentlyDeletedImages();

    assert.deepEqual(deleteRequests, ["key-1"]);
  });

  test("a failed delete is reported, not forgotten, and retried later", async () => {
    const { cleanup, store, editAndSave, deleteRequests, deleted, failed, stopFailing } = setUp({
      failWith: new Error("network"),
    });
    await editAndSave(() => store.getState().deleteElements(["img"]));
    cleanup.restorableImagesChanged("board", [store.getState().elements]);
    await cleanup.deletePermanentlyDeletedImages();

    assert.deepEqual(failed, ["key-1"]);
    assert.deepEqual(deleted, []);
    assert.deepEqual(cleanup.permanentlyDeletedImageKeys(), ["key-1"]);

    stopFailing();
    await cleanup.deletePermanentlyDeletedImages();
    assert.deepEqual(deleteRequests, ["key-1", "key-1"]);
    assert.deepEqual(deleted, ["key-1"]);
    assert.deepEqual(cleanup.permanentlyDeletedImageKeys(), []);
  });

  test("an image is not requested twice while its delete is in progress", async () => {
    const { cleanup, store, editAndSave, deleteRequests } = setUp();
    await editAndSave(() => store.getState().deleteElements(["img"]));
    cleanup.restorableImagesChanged("board", [store.getState().elements]);

    await Promise.all([cleanup.deletePermanentlyDeletedImages(), cleanup.deletePermanentlyDeletedImages()]);
    assert.deepEqual(deleteRequests, ["key-1"]);
  });

  test("reopening the saved board does not bring the deleted image back", async () => {
    const { cleanup, store, editAndSave } = setUp();
    await editAndSave(() => store.getState().deleteElements(["img"]));
    cleanup.restorableImagesChanged("board", [store.getState().elements]);
    await cleanup.deletePermanentlyDeletedImages();

    const savedDocument = { elements: store.getState().elements, viewport: DEFAULT_VIEWPORT };
    const reloaded = createWorkspaceStore();
    reloaded.getState().loadDocument("board", savedDocument);
    assert.equal(
      reloaded.getState().elements.some((element) => element.type === "image"),
      false,
    );
    reloaded.getState().undo();
    assert.equal(
      reloaded.getState().elements.some((element) => element.type === "image"),
      false,
    );
  });
});
