/**
 * Unit tests for uploaded images: file validation, upload completion and failure, persistence
 * filtering and which storage objects are still reachable through undo/redo.
 * Run: bun run test:unit
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checkImageFile, MAX_IMAGE_SIZE_BYTES } from "../src/features/uploads/lib/imageFile.ts";
import { DEFAULT_STYLE, type CanvasElement, type ImageElement } from "../src/features/workspace/canvas/elements.ts";
import { collectImageObjectKeys, withoutUploadingImages } from "../src/features/workspace/canvas/images.ts";
import { translateElement } from "../src/features/workspace/canvas/transform.ts";
import { DEFAULT_VIEWPORT } from "../src/features/workspace/canvas/viewport.ts";
import { createWorkspaceStore } from "../src/features/workspace/store/workspaceStore.ts";

const imageElement = (id: string, objectKey = ""): ImageElement => ({
  id,
  type: "image",
  style: DEFAULT_STYLE,
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  objectKey,
});

const objectKeyOf = (elements: readonly CanvasElement[], id: string) => {
  const element = elements.find((candidate) => candidate.id === id);
  return element?.type === "image" ? element.objectKey : undefined;
};

describe("image file validation", () => {
  test("accepts PNG, JPEG and WebP up to 5 MB", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) {
      assert.deepEqual(checkImageFile({ type, size: MAX_IMAGE_SIZE_BYTES }), { ok: true });
    }
  });

  test("rejects other types and larger files", () => {
    assert.equal(checkImageFile({ type: "image/gif", size: 10 }).ok, false);
    assert.equal(checkImageFile({ type: "image/svg+xml", size: 10 }).ok, false);
    assert.equal(checkImageFile({ type: "image/png", size: MAX_IMAGE_SIZE_BYTES + 1 }).ok, false);
  });
});

describe("image uploads in the workspace store", () => {
  test("completing an upload sets the key without adding an undo step", () => {
    const store = createWorkspaceStore();
    store.getState().addElement(imageElement("img"));
    const pastLength = store.getState().history.past.length;

    assert.equal(store.getState().completeImageUpload("img", "key-1"), true);
    assert.equal(objectKeyOf(store.getState().elements, "img"), "key-1");
    assert.equal(store.getState().history.past.length, pastLength);
  });

  test("an upload completed after undo is kept for redo", () => {
    const store = createWorkspaceStore();
    store.getState().addElement(imageElement("img"));
    store.getState().undo();

    assert.equal(store.getState().completeImageUpload("img", "key-1"), true);
    store.getState().redo();
    assert.equal(objectKeyOf(store.getState().elements, "img"), "key-1");
  });

  test("completing an upload for an element that no longer exists reports it", () => {
    const store = createWorkspaceStore();
    assert.equal(store.getState().completeImageUpload("missing", "key-1"), false);
  });

  test("moving an image while it uploads keeps the finished key", () => {
    const store = createWorkspaceStore();
    const uploading = imageElement("img");
    store.getState().addElement(uploading);
    store.getState().completeImageUpload("img", "key-1");

    store.getState().updateElements([translateElement(uploading, 10, 0)]);
    assert.equal(objectKeyOf(store.getState().elements, "img"), "key-1");
  });

  test("a failed upload removes the image from the board and from history", () => {
    const store = createWorkspaceStore();
    store.getState().addElement(imageElement("img"));
    store.getState().discardElement("img");

    assert.equal(store.getState().elements.length, 0);
    store.getState().undo();
    assert.equal(store.getState().elements.length, 0);
  });

  test("loading a document drops images whose upload never finished", () => {
    const store = createWorkspaceStore();
    store.getState().loadDocument("board", {
      elements: [imageElement("uploading"), imageElement("done", "key-1")],
      viewport: DEFAULT_VIEWPORT,
    });
    assert.deepEqual(
      store.getState().elements.map((element) => element.id),
      ["done"],
    );
  });
});

describe("image persistence helpers", () => {
  test("saved documents leave out images that are still uploading", () => {
    const saved = withoutUploadingImages([imageElement("uploading"), imageElement("done", "key-1")]);
    assert.deepEqual(
      saved.map((element) => element.id),
      ["done"],
    );
  });

  test("an image deleted on the board stays reachable while undo can restore it", () => {
    const store = createWorkspaceStore();
    store.getState().addElement(imageElement("img", "key-1"));
    store.getState().deleteElements(["img"]);

    const { elements, history } = store.getState();
    const reachable = collectImageObjectKeys([elements, ...history.past, ...history.future]);
    assert.ok(reachable.has("key-1"));
  });
});
