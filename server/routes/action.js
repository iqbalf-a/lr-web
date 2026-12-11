import { readJsonBody, sendJson, sendError } from "../http-utils.js";
import { addAction, renameAction, setRunOrder } from "../project/actionManager.js";
import { resolveScriptDir } from "../project/paths.js";

export async function handleActionPost(req, res) {
  const { path: scriptDir, name } = await readJsonBody(req);
  if (!scriptDir || !name) return sendError(res, 400, "Fields 'path' and 'name' required.");
  const result = await addAction(await resolveScriptDir(scriptDir), name);
  sendJson(res, 201, result);
}

export async function handleActionRename(req, res) {
  const { path: scriptDir, oldName, newName } = await readJsonBody(req);
  if (!scriptDir || !oldName || !newName) return sendError(res, 400, "Fields 'path', 'oldName', 'newName' required.");
  const result = await renameAction(await resolveScriptDir(scriptDir), oldName, newName);
  sendJson(res, 200, result);
}

export async function handleActionOrder(req, res) {
  const { path: scriptDir, actions } = await readJsonBody(req);
  if (!scriptDir || !Array.isArray(actions)) return sendError(res, 400, "Fields 'path' and 'actions' required.");
  const result = await setRunOrder(await resolveScriptDir(scriptDir), actions);
  sendJson(res, 200, result);
}
