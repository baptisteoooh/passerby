/** Stands in for the part of Chrome that the panel uses, when the panel runs inside the trial page. */
import type { Picked } from "../extension/background";

let picked: Picked | undefined;
const hear: ((changes: object) => void)[] = [];
addEventListener("message", ({ data, source, origin }) => {
  if (source !== parent || origin !== location.origin || data?.type !== "pick") return;
  picked = { text: String(data.text), tabId: 0, frameId: 0, canReplace: true, at: Date.now() };
  for (const tell of hear) tell({ picked: { newValue: picked } });
});

export const chrome = {
  storage: { session: { get: async () => ({ picked }), remove: async () => { picked = undefined; }, onChanged: { addListener: (tell: (changes: object) => void) => { hear.push(tell); } } } },
  scripting: { executeScript: async ({ args }: { args: [string] }) => { parent.postMessage({ type: "put", text: args[0] }, location.origin); return [{ result: true }]; } },
};
