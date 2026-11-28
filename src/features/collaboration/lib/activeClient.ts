import type { CollabClient } from "./collabClient";

let active: CollabClient | null = null;

export const setActiveCollabClient = (client: CollabClient | null) => {
  active = client;
};

export const getActiveCollabClient = () => active;
