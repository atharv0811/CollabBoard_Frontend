import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createCollabClient } from "../src/features/collaboration/lib/collabClient.ts";
import { createCollabStore } from "../src/features/collaboration/store/collabStore.ts";
import type {
  BoardRole,
  CollabSocket,
  PresenceUser,
  SyncIndicator,
  WireOperation,
} from "../src/features/collaboration/types/collabTypes.ts";
import { DEFAULT_STYLE, type CanvasElement } from "../src/features/workspace/canvas/elements.ts";
import { DEFAULT_VIEWPORT } from "../src/features/workspace/canvas/viewport.ts";
import { createWorkspaceStore } from "../src/features/workspace/store/workspaceStore.ts";

const BOARD = "b1";
const ALICE: PresenceUser = { userId: "alice", name: "Alice", avatarUrl: null, tone: "amber" };
const BOB: PresenceUser = { userId: "bob", name: "Bob", avatarUrl: null, tone: "sky" };
const IMAGE_KEY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png";

const rect = (id: string, x = 0): CanvasElement => ({
  id,
  type: "rectangle",
  style: DEFAULT_STYLE,
  x,
  y: 0,
  width: 40,
  height: 30,
});

const image = (id: string, objectKey: string): CanvasElement => ({
  id,
  type: "image",
  style: DEFAULT_STYLE,
  x: 0,
  y: 0,
  width: 40,
  height: 30,
  objectKey,
});

interface Emitted {
  event: string;
  payload: Record<string, unknown>;
  ack?: (response: unknown) => void;
}

class FakeSocket implements CollabSocket {
  connected = false;
  emitted: Emitted[] = [];
  private handlers = new Map<string, Set<(payload: unknown) => void>>();

  connect() {
    this.connected = true;
    this.fire("connect");
  }

  disconnect() {
    const wasConnected = this.connected;
    this.connected = false;
    if (wasConnected) this.fire("disconnect", "io client disconnect");
  }

  emit(event: string, payload: unknown, ack?: (response: unknown) => void) {
    this.emitted.push({ event, payload: payload as Record<string, unknown>, ack });
  }

  on(event: string, handler: (payload: unknown) => void) {
    const set = this.handlers.get(event) ?? new Set();
    set.add(handler);
    this.handlers.set(event, set);
  }

  off(event: string, handler: (payload: unknown) => void) {
    this.handlers.get(event)?.delete(handler);
  }

  fire(event: string, payload?: unknown) {
    for (const handler of [...(this.handlers.get(event) ?? [])]) handler(payload);
  }

  dropConnection() {
    this.connected = false;
    this.fire("disconnect", "transport close");
  }

  reconnect() {
    this.connected = true;
    this.fire("connect");
  }

  all(event: string) {
    return this.emitted.filter((entry) => entry.event === event);
  }

  last(event: string) {
    const entries = this.all(event);
    const entry = entries[entries.length - 1];
    assert.ok(entry, `expected a "${event}" emit`);
    return entry;
  }

  get listenerCount() {
    return [...this.handlers.values()].reduce((sum, set) => sum + set.size, 0);
  }
}

let revisionCounter = 0;

const op = (
  revision: number,
  body:
    | { type: "element.created" | "element.updated"; elements: CanvasElement[] }
    | { type: "element.deleted"; elementIds: string[] },
  userId = "bob",
  eventId = `evt-${++revisionCounter}`,
): WireOperation => ({ boardId: BOARD, eventId, revision, userId, createdAt: 0, ...body }) as WireOperation;

function setup(options: { role?: BoardRole; elements?: CanvasElement[]; revision?: number } = {}) {
  const { role = "EDITOR", elements = [], revision = 0 } = options;
  const socket = new FakeSocket();
  const workspace = createWorkspaceStore();
  workspace.getState().loadDocument(BOARD, { elements: [], viewport: DEFAULT_VIEWPORT });
  const collab = createCollabStore();
  const indicators: SyncIndicator[] = [];
  const notices: string[] = [];
  let accessLost = 0;
  let counter = 0;
  const client = createCollabClient({
    boardId: BOARD,
    socket,
    workspace,
    collab,
    createId: () => `local-${++counter}`,
    now: () => clock,
    onSyncIndicator: (indicator) => indicators.push(indicator),
    onNotice: (message) => notices.push(message),
    onAccessLost: () => {
      accessLost += 1;
    },
  });
  let clock = 1000;

  const joinAck = (extra: { presence?: PresenceUser[]; sync?: unknown } = {}) =>
    socket.last("board.join").ack?.({
      ok: true,
      role,
      self: ALICE,
      presence: extra.presence ?? [ALICE],
      sync: extra.sync ?? { type: "snapshot", revision, document: { elements, viewport: DEFAULT_VIEWPORT } },
    });

  const start = () => {
    client.start();
    joinAck();
  };

  return {
    socket,
    workspace,
    collab,
    client,
    indicators,
    notices,
    start,
    joinAck,
    tick: (ms: number) => {
      clock += ms;
    },
    get accessLost() {
      return accessLost;
    },
    elements: () => workspace.getState().elements,
    ackOk: (event: string, revision: number) =>
      socket.last(event).ack?.({ ok: true, revision, eventId: socket.last(event).payload.eventId, duplicate: false }),
  };
}

describe("socket connection lifecycle", () => {
  test("connects, joins the board room with no revision on first join, and reports connected", () => {
    const t = setup();
    t.client.start();

    assert.equal(t.collab.getState().status, "connecting");
    assert.equal(t.socket.connected, true);
    assert.deepEqual(t.socket.last("board.join").payload, { boardId: BOARD });

    t.joinAck({ presence: [ALICE, BOB] });

    assert.equal(t.collab.getState().status, "connected");
    assert.equal(t.collab.getState().role, "EDITOR");
    assert.equal(t.collab.getState().selfId, "alice");
    assert.deepEqual(Object.keys(t.collab.getState().users).sort(), ["alice", "bob"]);
  });

  test("replaces the REST-loaded document with the server snapshot and tracks its revision", () => {
    const t = setup({ elements: [rect("a"), rect("b")], revision: 7 });
    t.workspace.getState().loadDocument(BOARD, { elements: [rect("stale")], viewport: DEFAULT_VIEWPORT });
    t.start();

    assert.deepEqual(
      t.elements().map((element) => element.id),
      ["a", "b"],
    );
    assert.equal(t.collab.getState().revision, 7);
    assert.equal(t.workspace.getState().history.past.length, 0);
    assert.equal(t.socket.all("element.created").length, 0, "loading a snapshot must not echo operations");
  });

  test("a failed join (no access) stops collaboration and tells the user", () => {
    const t = setup();
    t.client.start();
    t.socket.last("board.join").ack?.({ ok: false, code: "BOARD_NOT_FOUND", message: "Board not found" });

    assert.equal(t.collab.getState().status, "error");
    assert.equal(t.accessLost, 1);
    assert.equal(t.socket.connected, false);
    assert.equal(t.workspace.getState().readOnly, true);
    assert.equal(t.notices.length, 1);
  });

  test("an expired token ends the connection instead of retrying forever", () => {
    const t = setup();
    t.client.start();
    t.socket.fire("connect_error", "UNAUTHORIZED");

    assert.equal(t.collab.getState().status, "error");
    assert.equal(t.socket.connected, false);
    assert.match(t.notices[0] ?? "", /session has expired/i);
  });

  test("other connection errors keep trying and show the connecting state", () => {
    const t = setup();
    t.client.start();
    t.socket.fire("connect_error", "xhr poll error");

    assert.equal(t.collab.getState().status, "connecting");
  });

  test("stopping removes every listener, disconnects and resets presence", () => {
    const t = setup();
    t.start();
    assert.ok(t.socket.listenerCount > 0);

    t.client.stop();

    assert.equal(t.socket.listenerCount, 0);
    assert.equal(t.socket.connected, false);
    assert.equal(t.collab.getState().status, "idle");
    assert.deepEqual(t.collab.getState().users, {});
    t.workspace.getState().addElement(rect("late"));
    assert.equal(t.socket.all("element.created").length, 0, "no operations after stop");
  });

  test("start is idempotent", () => {
    const t = setup();
    t.client.start();
    const before = t.socket.listenerCount;
    t.client.start();
    assert.equal(t.socket.listenerCount, before);
    assert.equal(t.socket.all("board.join").length, 1);
  });
});

describe("sending local operations", () => {
  test("a local edit is sent as a persistent operation with a client-generated event id", () => {
    const t = setup();
    t.start();

    t.workspace.getState().addElement(rect("a"));

    const sent = t.socket.last("element.created");
    assert.equal(sent.payload.boardId, BOARD);
    assert.equal(sent.payload.eventId, "local-1");
    assert.deepEqual(sent.payload.elements, [rect("a")]);
    assert.equal("userId" in sent.payload, false, "identity comes from the verified token, not the payload");
    assert.equal("revision" in sent.payload, false);
    assert.equal(t.collab.getState().pending, 1);
    assert.equal(t.indicators.at(-1), "saving");

    t.ackOk("element.created", 1);

    assert.equal(t.collab.getState().pending, 0);
    assert.equal(t.indicators.at(-1), "saved");
  });

  test("updates and deletes are sent as whole-element updates and id lists", () => {
    const t = setup({ elements: [rect("a"), rect("b")] });
    t.start();

    t.workspace.getState().updateElements([rect("a", 50)]);
    assert.deepEqual(t.socket.last("element.updated").payload.elements, [rect("a", 50)]);
    t.ackOk("element.updated", 1);

    t.workspace.getState().deleteElements(["b"]);
    assert.deepEqual(t.socket.last("element.deleted").payload.elementIds, ["b"]);
  });

  test("operations are sent one at a time, in order", () => {
    const t = setup();
    t.start();

    t.workspace.getState().addElement(rect("a"));
    t.workspace.getState().addElement(rect("b"));
    assert.equal(t.socket.all("element.created").length, 1);

    t.ackOk("element.created", 1);
    assert.equal(t.socket.all("element.created").length, 2);
    assert.deepEqual(t.socket.last("element.created").payload.elements, [rect("b")]);
  });

  test("a drag that moves a shape and its connector goes out as one atomic update", () => {
    const t = setup({ elements: [rect("a"), rect("b")] });
    t.start();

    t.workspace.getState().updateElements([rect("a", 5), rect("b", 5)]);

    assert.equal(t.socket.all("element.updated").length, 1);
    assert.equal((t.socket.last("element.updated").payload.elements as unknown[]).length, 2);
  });

  test("an undo that reverts nothing new sends nothing", () => {
    const t = setup();
    t.start();
    assert.equal(t.workspace.getState().undo(), false);
    assert.equal(t.socket.all("element.created").length + t.socket.all("element.deleted").length, 0);
  });

  test("view-only users cannot create operations", () => {
    const t = setup({ role: "VIEWER" });
    t.start();

    assert.equal(t.workspace.getState().readOnly, true);
    t.workspace.getState().addElement(rect("a"));
    t.workspace.getState().deleteElements(["x"]);

    assert.deepEqual(t.elements(), []);
    assert.equal(t.socket.all("element.created").length, 0);
  });

  test("a role change to viewer takes effect immediately", () => {
    const t = setup();
    t.start();
    t.socket.fire("member.role.changed", { boardId: BOARD, role: "VIEWER" });

    assert.equal(t.workspace.getState().readOnly, true);
    assert.equal(t.collab.getState().role, "VIEWER");

    t.socket.fire("member.role.changed", { boardId: BOARD, role: "EDITOR" });
    assert.equal(t.workspace.getState().readOnly, false);
  });
});

describe("images", () => {
  test("an image that is still uploading is never broadcast", () => {
    const t = setup();
    t.start();

    t.workspace.getState().finishDrawing(image("img", ""));
    t.workspace.getState().updateElements([{ ...image("img", ""), x: 10 }]);

    assert.equal(t.socket.all("element.created").length, 0);
    assert.equal(t.socket.all("element.updated").length, 0);
  });

  test("the element is created with its object key only once the upload is confirmed", () => {
    const t = setup();
    t.start();
    t.workspace.getState().finishDrawing(image("img", ""));

    assert.equal(t.workspace.getState().completeImageUpload("img", IMAGE_KEY), true);

    const sent = t.socket.last("element.created");
    assert.deepEqual(sent.payload.elements, [image("img", IMAGE_KEY)]);
  });

  test("an upload that is discarded or deleted while uploading sends nothing", () => {
    const t = setup();
    t.start();
    t.workspace.getState().finishDrawing(image("img", ""));
    t.workspace.getState().discardElement("img");

    assert.equal(t.socket.all("element.created").length, 0);
    assert.equal(t.socket.all("element.deleted").length, 0);
  });

  test("a snapshot does not wipe an image that is still uploading locally", () => {
    const t = setup({ elements: [rect("a")] });
    t.workspace.getState().finishDrawing(image("img", ""));
    t.start();

    assert.deepEqual(
      t.elements().map((element) => element.id),
      ["a", "img"],
    );
  });

  test("remote image elements arrive with their object key", () => {
    const t = setup();
    t.start();
    t.socket.fire("element.created", op(1, { type: "element.created", elements: [image("remote", IMAGE_KEY)] }));

    assert.deepEqual(t.elements(), [image("remote", IMAGE_KEY)]);
  });
});

describe("applying remote operations", () => {
  test("remote creates, updates and deletes are applied to the workspace store", () => {
    const t = setup({ elements: [rect("a"), rect("b")] });
    t.start();

    t.socket.fire("element.created", op(1, { type: "element.created", elements: [rect("c")] }));
    t.socket.fire("element.updated", op(2, { type: "element.updated", elements: [rect("a", 90)] }));
    t.socket.fire("element.deleted", op(3, { type: "element.deleted", elementIds: ["b"] }));

    assert.deepEqual(t.elements(), [rect("a", 90), rect("c")]);
    assert.equal(t.collab.getState().revision, 3);
  });

  test("remote operations never trigger outbound operations (no autosave feedback loop)", () => {
    const t = setup({ elements: [rect("a")] });
    t.start();

    t.socket.fire("element.created", op(1, { type: "element.created", elements: [rect("c")] }));
    t.socket.fire("element.updated", op(2, { type: "element.updated", elements: [rect("a", 9)] }));
    t.socket.fire("element.deleted", op(3, { type: "element.deleted", elementIds: ["c"] }));

    for (const event of ["element.created", "element.updated", "element.deleted"]) {
      assert.equal(t.socket.all(event).length, 0, `${event} must not be echoed`);
    }
    assert.equal(t.collab.getState().pending, 0);
  });

  test("remote operations do not add undo history entries", () => {
    const t = setup();
    t.start();
    t.socket.fire("element.created", op(1, { type: "element.created", elements: [rect("c")] }));

    assert.equal(t.workspace.getState().history.past.length, 0);
    assert.equal(t.workspace.getState().undo(), false);
  });

  test("selection of a remotely deleted element is dropped", () => {
    const t = setup({ elements: [rect("a")] });
    t.start();
    t.workspace.getState().setSelection(["a"]);

    t.socket.fire("element.deleted", op(1, { type: "element.deleted", elementIds: ["a"] }));

    assert.deepEqual(t.workspace.getState().selectedIds, []);
  });

  test("ignores operations for other boards and malformed events", () => {
    const t = setup();
    t.start();

    t.socket.fire("element.created", {
      ...op(1, { type: "element.created", elements: [rect("x")] }),
      boardId: "other",
    });
    t.socket.fire("element.created", { nonsense: true });
    t.socket.fire("element.created", null);

    assert.deepEqual(t.elements(), []);
    assert.equal(t.collab.getState().revision, 0);
  });

  test("the echo of our own accepted operation advances the revision without being re-applied", () => {
    const t = setup();
    t.start();
    t.workspace.getState().addElement(rect("a"));
    t.workspace.getState().updateElements([rect("a", 5)]);
    const own = t.socket.last("element.created").payload.eventId as string;

    t.socket.fire("element.created", op(1, { type: "element.created", elements: [rect("a")] }, "alice", own));

    assert.equal(t.collab.getState().revision, 1);
    assert.deepEqual(t.elements(), [rect("a", 5)], "our newer local edit must not be reverted by the echo");
  });

  test("a remote change to an element we have an unsent local change on does not override ours (last update wins by server order)", () => {
    const t = setup({ elements: [rect("a")] });
    t.start();
    t.workspace.getState().updateElements([rect("a", 100)]);

    t.socket.fire("element.updated", op(1, { type: "element.updated", elements: [rect("a", 7)] }));

    assert.deepEqual(t.elements(), [rect("a", 100)]);
    assert.equal(t.collab.getState().revision, 1);
  });

  test("once our operation is accepted later remote changes apply normally", () => {
    const t = setup({ elements: [rect("a")] });
    t.start();
    t.workspace.getState().updateElements([rect("a", 100)]);
    t.ackOk("element.updated", 1);
    t.socket.fire(
      "element.updated",
      op(1, { type: "element.updated", elements: [rect("a", 100)] }, "alice", "local-1"),
    );

    t.socket.fire("element.updated", op(2, { type: "element.updated", elements: [rect("a", 7)] }));

    assert.deepEqual(t.elements(), [rect("a", 7)]);
  });
});

describe("ordering, duplicates and gaps", () => {
  test("duplicate and stale events are ignored", () => {
    const t = setup();
    t.start();
    const first = op(1, { type: "element.created", elements: [rect("a")] });

    t.socket.fire("element.created", first);
    t.socket.fire("element.created", first);
    t.socket.fire("element.created", op(0, { type: "element.created", elements: [rect("zombie")] }));

    assert.deepEqual(t.elements(), [rect("a")]);
    assert.equal(t.collab.getState().revision, 1);
    assert.equal(t.socket.all("board.sync").length, 0);
  });

  test("an event that skips a revision is held back and a resync is requested", () => {
    const t = setup();
    t.start();

    t.socket.fire("element.created", op(3, { type: "element.created", elements: [rect("c")] }));

    assert.deepEqual(t.elements(), [], "out-of-order event must not be applied yet");
    assert.deepEqual(t.socket.last("board.sync").payload, { boardId: BOARD, afterRevision: 0 });
  });

  test("the missing events from the resync are applied in order, then held-back events follow", () => {
    const t = setup();
    t.start();
    t.socket.fire("element.created", op(3, { type: "element.created", elements: [rect("c")] }));

    t.socket.last("board.sync").ack?.({
      ok: true,
      role: "EDITOR",
      sync: {
        type: "events",
        revision: 2,
        events: [
          op(1, { type: "element.created", elements: [rect("a")] }),
          op(2, { type: "element.created", elements: [rect("b")] }),
        ],
      },
    });

    assert.deepEqual(
      t.elements().map((element) => element.id),
      ["a", "b", "c"],
    );
    assert.equal(t.collab.getState().revision, 3);
  });

  test("events arriving in reverse order are applied in revision order", () => {
    const t = setup();
    t.start();
    t.socket.fire("element.created", op(2, { type: "element.created", elements: [rect("b")] }));
    t.socket.fire("element.created", op(1, { type: "element.created", elements: [rect("a")] }));

    assert.deepEqual(
      t.elements().map((element) => element.id),
      ["a", "b"],
    );
    assert.equal(t.collab.getState().revision, 2);
  });

  test("when the server can only offer a snapshot the document is replaced", () => {
    const t = setup({ elements: [rect("a")] });
    t.start();
    t.socket.fire("element.created", op(9, { type: "element.created", elements: [rect("z")] }));

    t.socket.last("board.sync").ack?.({
      ok: true,
      role: "EDITOR",
      sync: {
        type: "snapshot",
        revision: 9,
        document: { elements: [rect("a"), rect("z")], viewport: DEFAULT_VIEWPORT },
      },
    });

    assert.deepEqual(
      t.elements().map((element) => element.id),
      ["a", "z"],
    );
    assert.equal(t.collab.getState().revision, 9);
  });

  test("a full-document replacement forces a snapshot resync", () => {
    const t = setup();
    t.start();
    t.socket.fire("document.replaced", {
      boardId: BOARD,
      eventId: "x",
      revision: 1,
      userId: "bob",
      type: "document.replaced",
    });

    assert.deepEqual(t.socket.last("board.sync").payload, { boardId: BOARD });
  });

  test("only one resync is in flight at a time", () => {
    const t = setup();
    t.start();
    t.socket.fire("element.created", op(5, { type: "element.created", elements: [rect("e")] }));
    t.socket.fire("element.created", op(6, { type: "element.created", elements: [rect("f")] }));

    assert.equal(t.socket.all("board.sync").length, 1);
  });
});

describe("rejected operations", () => {
  test("a rejected operation discards the queue, refreshes from the server and tells the user", () => {
    const t = setup({ elements: [rect("a")] });
    t.start();
    t.workspace.getState().updateElements([rect("a", 5)]);
    t.workspace.getState().addElement(rect("b"));

    t.socket.last("element.updated").ack?.({ ok: false, code: "ELEMENT_NOT_FOUND", message: "gone" });

    assert.equal(t.collab.getState().pending, 0);
    assert.equal(t.socket.all("element.created").length, 0, "queued operations built on the rejected one are dropped");
    assert.deepEqual(t.socket.last("board.sync").payload, { boardId: BOARD });
    assert.equal(t.indicators.at(-1), "error");
    assert.equal(t.notices.length, 1);

    t.socket.last("board.sync").ack?.({
      ok: true,
      role: "EDITOR",
      sync: { type: "snapshot", revision: 4, document: { elements: [], viewport: DEFAULT_VIEWPORT } },
    });
    assert.deepEqual(t.elements(), []);
    assert.equal(t.collab.getState().revision, 4);
  });

  test("a forbidden operation switches the editor to view-only after the refresh", () => {
    const t = setup();
    t.start();
    t.workspace.getState().addElement(rect("a"));

    t.socket.last("element.created").ack?.({ ok: false, code: "FORBIDDEN", message: "no" });
    t.socket.last("board.sync").ack?.({
      ok: true,
      role: "VIEWER",
      sync: { type: "snapshot", revision: 1, document: { elements: [], viewport: DEFAULT_VIEWPORT } },
    });

    assert.equal(t.workspace.getState().readOnly, true);
    assert.match(t.notices[0] ?? "", /view-only/i);
  });

  test("transient server errors keep the operation queued for retry", async () => {
    const t = setup();
    t.start();
    t.workspace.getState().addElement(rect("a"));

    t.socket.last("element.created").ack?.({ ok: false, code: "INTERNAL", message: "boom" });

    assert.equal(t.collab.getState().pending, 1);
    assert.equal(t.notices.length, 0);
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(t.socket.all("element.created").length, 2);
    assert.equal(
      t.socket.all("element.created")[1]?.payload.eventId,
      "local-1",
      "same event id is reused so retries stay idempotent",
    );
    t.client.stop();
  });

  test("losing access mid-session makes the board read-only and notifies the app", () => {
    const t = setup();
    t.start();
    t.workspace.getState().addElement(rect("a"));

    t.socket.last("element.created").ack?.({ ok: false, code: "BOARD_NOT_FOUND", message: "Board not found" });

    assert.equal(t.accessLost, 1);
    assert.equal(t.workspace.getState().readOnly, true);
  });

  test("a revoked-access event from the server is handled the same way", () => {
    const t = setup();
    t.start();
    t.socket.fire("board.access.revoked", { boardId: BOARD });

    assert.equal(t.accessLost, 1);
    assert.equal(t.collab.getState().status, "error");
    assert.equal(t.socket.connected, false);
  });
});

describe("disconnection and reconnection", () => {
  test("a dropped connection shows reconnecting, clears presence and keeps unsent work", () => {
    const t = setup();
    t.start();
    t.workspace.getState().addElement(rect("a"));

    t.socket.dropConnection();

    assert.equal(t.collab.getState().status, "reconnecting");
    assert.deepEqual(t.collab.getState().users, {});
    assert.equal(t.collab.getState().pending, 1);
    assert.equal(t.indicators.at(-1), "temporary");
  });

  test("edits made while offline are queued, then sent after reconnecting with the same ids", () => {
    const t = setup();
    t.start();
    t.socket.dropConnection();

    t.workspace.getState().addElement(rect("offline"));
    assert.equal(t.socket.all("element.created").length, 0);

    t.socket.reconnect();
    t.socket.last("board.join").ack?.({
      ok: true,
      role: "EDITOR",
      self: ALICE,
      presence: [ALICE],
      sync: { type: "events", revision: 0, events: [] },
    });

    assert.equal(t.collab.getState().status, "connected");
    const sent = t.socket.last("element.created");
    assert.equal(sent.payload.eventId, "local-1");
    assert.deepEqual(sent.payload.elements, [rect("offline")]);
  });

  test("an operation in flight when the connection dropped is resent (the server de-duplicates by event id)", () => {
    const t = setup();
    t.start();
    t.workspace.getState().addElement(rect("a"));
    const first = t.socket.last("element.created");

    t.socket.dropConnection();
    first.ack?.({ ok: true, revision: 1, eventId: "local-1", duplicate: false });
    t.socket.reconnect();
    t.socket.last("board.join").ack?.({
      ok: true,
      role: "EDITOR",
      self: ALICE,
      presence: [ALICE],
      sync: { type: "events", revision: 0, events: [] },
    });

    const resent = t.socket.all("element.created");
    assert.equal(resent.length, 2);
    assert.equal(resent[1]?.payload.eventId, "local-1");
    resent[1]?.ack?.({ ok: true, revision: 1, eventId: "local-1", duplicate: true });
    assert.equal(t.collab.getState().pending, 0);
  });

  test("rejoin asks only for events after the last confirmed revision and applies them", () => {
    const t = setup({ revision: 4 });
    t.start();
    t.socket.dropConnection();
    t.socket.reconnect();

    assert.deepEqual(t.socket.last("board.join").payload, { boardId: BOARD, lastRevision: 4 });

    t.socket.last("board.join").ack?.({
      ok: true,
      role: "EDITOR",
      self: ALICE,
      presence: [ALICE, BOB],
      sync: {
        type: "events",
        revision: 6,
        events: [
          op(5, { type: "element.created", elements: [rect("x")] }),
          op(6, { type: "element.created", elements: [rect("y")] }),
        ],
      },
    });

    assert.deepEqual(
      t.elements().map((element) => element.id),
      ["x", "y"],
    );
    assert.equal(t.collab.getState().revision, 6);
    assert.deepEqual(Object.keys(t.collab.getState().users).sort(), ["alice", "bob"]);
  });

  test("a snapshot on rejoin discards queued offline edits that can no longer be merged", () => {
    const t = setup({ elements: [rect("a")], revision: 1 });
    t.start();
    t.socket.dropConnection();
    t.workspace.getState().updateElements([rect("a", 77)]);

    t.socket.reconnect();
    t.socket.last("board.join").ack?.({
      ok: true,
      role: "EDITOR",
      self: ALICE,
      presence: [ALICE],
      sync: { type: "snapshot", revision: 900, document: { elements: [rect("a", 3)], viewport: DEFAULT_VIEWPORT } },
    });

    assert.deepEqual(t.elements(), [rect("a", 3)]);
    assert.equal(t.collab.getState().pending, 0);
    assert.equal(t.socket.all("element.updated").length, 0);
    assert.equal(t.notices.length, 1);
  });

  test("events that race ahead of the join acknowledgement are held and applied afterwards", () => {
    const t = setup({ revision: 2 });
    t.client.start();
    t.socket.fire("element.created", op(3, { type: "element.created", elements: [rect("early")] }));
    assert.deepEqual(t.elements(), []);

    t.joinAck();

    assert.deepEqual(
      t.elements().map((element) => element.id),
      ["early"],
    );
    assert.equal(t.collab.getState().revision, 3);
  });
});

describe("presence and ephemeral events", () => {
  test("tracks users joining and leaving", () => {
    const t = setup();
    t.start();

    t.socket.fire("user.joined", BOB);
    assert.ok(t.collab.getState().users.bob);

    t.socket.fire("user.left", { userId: "bob" });
    assert.equal(t.collab.getState().users.bob, undefined);
  });

  test("ignores a user.joined for ourselves", () => {
    const t = setup();
    t.start();
    t.socket.fire("user.joined", { ...ALICE, name: "Alice again" });

    assert.equal(t.collab.getState().users.alice?.name, "Alice");
  });

  test("tracks remote cursors and selections and drops them when the user leaves", () => {
    const t = setup();
    t.start();
    t.socket.fire("user.joined", BOB);

    t.socket.fire("cursor.moved", { userId: "bob", x: 12, y: 34 });
    t.socket.fire("selection.changed", { userId: "bob", elementIds: ["a", "b"] });
    assert.deepEqual(t.collab.getState().cursors.bob, { x: 12, y: 34 });
    assert.deepEqual(t.collab.getState().selections.bob, ["a", "b"]);

    t.socket.fire("selection.changed", { userId: "bob", elementIds: [] });
    assert.equal(t.collab.getState().selections.bob, undefined);

    t.socket.fire("user.left", { userId: "bob" });
    assert.equal(t.collab.getState().cursors.bob, undefined);
  });

  test("ignores cursors from users who are not present", () => {
    const t = setup();
    t.start();
    t.socket.fire("cursor.moved", { userId: "ghost", x: 1, y: 1 });

    assert.deepEqual(t.collab.getState().cursors, {});
  });

  test("throttles outgoing cursor updates and de-duplicates selections", () => {
    const t = setup();
    t.start();

    t.client.sendCursor(1, 1);
    t.client.sendCursor(2, 2);
    assert.equal(t.socket.all("cursor.moved").length, 1);
    t.tick(100);
    t.client.sendCursor(3, 3);
    assert.equal(t.socket.all("cursor.moved").length, 2);
    assert.deepEqual(t.socket.last("cursor.moved").payload, { boardId: BOARD, x: 3, y: 3 });

    t.client.sendSelection(["a"]);
    t.client.sendSelection(["a"]);
    t.client.sendSelection([]);
    assert.equal(t.socket.all("selection.changed").length, 2);
  });

  test("does not send ephemeral events before the board is joined", () => {
    const t = setup();
    t.client.start();
    t.client.sendCursor(1, 1);
    t.client.sendSelection(["a"]);

    assert.equal(t.socket.all("cursor.moved").length, 0);
    assert.equal(t.socket.all("selection.changed").length, 0);
  });
});

describe("undo and redo in collaborative mode", () => {
  test("undo is sent as a new inverse operation instead of restoring an old document", () => {
    const t = setup();
    t.start();
    t.workspace.getState().addElement(rect("mine"));
    t.ackOk("element.created", 1);

    t.workspace.getState().undo();

    assert.deepEqual(t.socket.last("element.deleted").payload.elementIds, ["mine"]);
  });

  test("undo never erases another user's later changes", () => {
    const t = setup({ elements: [rect("base")] });
    t.start();
    t.workspace.getState().addElement(rect("mine"));
    t.ackOk("element.created", 1);
    t.socket.fire("element.created", op(1, { type: "element.created", elements: [rect("mine")] }, "alice", "local-1"));

    t.socket.fire("element.created", op(2, { type: "element.created", elements: [rect("theirs")] }));
    t.socket.fire("element.updated", op(3, { type: "element.updated", elements: [rect("base", 55)] }));

    t.workspace.getState().undo();

    assert.deepEqual(
      t
        .elements()
        .map((element) => element.id)
        .sort(),
      ["base", "theirs"],
    );
    assert.equal(
      t.elements().find((element) => element.id === "base")?.type === "rectangle" &&
        (t.elements().find((element) => element.id === "base") as { x: number }).x,
      55,
    );
    assert.deepEqual(t.socket.last("element.deleted").payload.elementIds, ["mine"]);
  });

  test("undoing an edit to an element someone else changed afterwards keeps their version", () => {
    const t = setup({ elements: [rect("shared")] });
    t.start();
    t.workspace.getState().updateElements([rect("shared", 10)]);
    t.ackOk("element.updated", 1);
    t.socket.fire(
      "element.updated",
      op(1, { type: "element.updated", elements: [rect("shared", 10)] }, "alice", "local-1"),
    );
    t.socket.fire("element.updated", op(2, { type: "element.updated", elements: [rect("shared", 99)] }));

    const sentBefore = t.socket.all("element.updated").length;
    t.workspace.getState().undo();

    assert.deepEqual(t.elements(), [rect("shared", 99)]);
    assert.equal(t.socket.all("element.updated").length, sentBefore, "nothing to undo, so nothing is sent");
  });

  test("a remote deletion removes the element from the undo history too", () => {
    const t = setup({ elements: [rect("a")] });
    t.start();
    t.workspace.getState().deleteElements(["a"]);
    t.ackOk("element.deleted", 1);
    t.socket.fire("element.deleted", op(1, { type: "element.deleted", elementIds: ["a"] }, "alice", "local-1"));
    t.socket.fire("element.created", op(2, { type: "element.created", elements: [rect("a", 3)] }, "bob"));
    t.socket.fire("element.deleted", op(3, { type: "element.deleted", elementIds: ["a"] }, "bob"));

    t.workspace.getState().undo();

    assert.deepEqual(t.elements(), [], "cannot resurrect an element that another user deleted afterwards");
  });

  test("redo re-applies our change as a new operation", () => {
    const t = setup();
    t.start();
    t.workspace.getState().addElement(rect("mine"));
    t.ackOk("element.created", 1);
    t.workspace.getState().undo();
    t.ackOk("element.deleted", 2);

    t.workspace.getState().redo();

    assert.deepEqual(t.socket.last("element.created").payload.elements, [rect("mine")]);
  });

  test("single-user undo/redo keeps working exactly as before when nobody else edits", () => {
    const t = setup();
    t.start();
    t.workspace.getState().addElement(rect("a"));
    t.workspace.getState().updateElements([rect("a", 10)]);

    assert.equal(t.workspace.getState().undo(), true);
    assert.deepEqual(t.elements(), [rect("a")]);
    assert.equal(t.workspace.getState().undo(), true);
    assert.deepEqual(t.elements(), []);
    assert.equal(t.workspace.getState().redo(), true);
    assert.deepEqual(t.elements(), [rect("a")]);
  });
});
