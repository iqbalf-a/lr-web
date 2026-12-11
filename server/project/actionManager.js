/**
 * Manage actions: add, rename, set run order.
 * Updates .c files and [RunLogicRunRoot] RunLogicActionOrder in .usr / default.usp.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { atomicWrite } from "./save.js";

const PROTECTED = new Set(["vuser_init", "vuser_end"]);

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function validateName(name) {
  if (!name || typeof name !== "string") throw new Error("Action name required.");
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("Invalid action name — use letters, digits, underscore, start with letter/underscore.");
  if (PROTECTED.has(name)) throw new Error(`Cannot use reserved name: ${name}.`);
}

async function findConfigFiles(scriptDir) {
  try {
    const entries = await fs.readdir(scriptDir);
    return entries.filter(n => {
      const l = n.toLowerCase();
      return l.endsWith(".usr") || l === "default.usp";
    });
  } catch {
    return [];
  }
}

async function updateConfigFiles(scriptDir, transform) {
  const names = await findConfigFiles(scriptDir);
  for (const name of names) {
    const p = path.join(scriptDir, name);
    try {
      const text = (await fs.readFile(p)).toString("latin1");
      const updated = transform(text);
      if (updated !== text) await atomicWrite(p, Buffer.from(updated, "latin1"));
    } catch { /* skip unreadable */ }
  }
}

/** Update a key within a specific section only. */
function updateInSection(text, sectionName, transform) {
  const m = new RegExp(`^\\[${escapeRe(sectionName)}\\][^\\S\\r\\n]*$`, "im").exec(text);
  if (!m) return text;
  const eolIdx = text.indexOf("\n", m.index + m[0].length);
  const bodyStart = eolIdx === -1 ? text.length : eolIdx + 1;
  const nextSection = text.slice(bodyStart).search(/^\[/m);
  const bodyEnd = nextSection === -1 ? text.length : bodyStart + nextSection;
  return text.slice(0, bodyStart) + transform(text.slice(bodyStart, bodyEnd)) + text.slice(bodyEnd);
}

function replaceNameInConfig(text, oldName, newName) {
  const re = () => new RegExp(`\\b${escapeRe(oldName)}\\b`, "g");
  // RunLogicActionOrder: comma-separated list
  text = text.replace(
    /RunLogicActionOrder\s*=\s*([^\r\n]*)/g,
    (_, val) => `RunLogicActionOrder=${val.replace(re(), newName)}`,
  );
  // MercIniTreeSons: comma-separated list (quoted or unquoted, all sections)
  text = text.replace(
    /MercIniTreeSons\s*=\s*([^\r\n]*)/g,
    (_, val) => `MercIniTreeSons=${val.replace(re(), newName)}`,
  );
  // [RunLogicRunRoot:OldName] section header
  text = text.replace(
    new RegExp(`\\[RunLogicRunRoot:${escapeRe(oldName)}\\]`, "g"),
    `[RunLogicRunRoot:${newName}]`,
  );
  // MercIniTreeSectionName = "OldName" or OldName
  text = text.replace(
    new RegExp(`^(\\s*MercIniTreeSectionName\\s*=\\s*"?)${escapeRe(oldName)}("?\\r?)$`, "gm"),
    `$1${newName}$2`,
  );
  // Name = "OldName" or OldName (handle quoted values)
  text = text.replace(
    new RegExp(`^(\\s*Name\\s*=\\s*"?)${escapeRe(oldName)}("?\\r?)$`, "gm"),
    `$1${newName}$2`,
  );
  // Profile Actions name: comma-separated list of all actions
  text = text.replace(
    /^(Profile Actions name\s*=\s*)([^\r\n]*)(\r?)$/gim,
    (_, key, val, cr) => `${key}${val.replace(re(), newName)}${cr}`,
  );
  // LastActiveAction = OldName (exact match, unquoted)
  text = text.replace(
    new RegExp(`^(\\s*LastActiveAction\\s*=\\s*)${escapeRe(oldName)}(\\r?)$`, "gm"),
    `$1${newName}$2`,
  );
  return text;
}

function setRunLogicOrder(text, activeActions) {
  const orderStr = activeActions.join(",");
  if (/\[RunLogicRunRoot\]/i.test(text)) {
    // Update RunLogicActionOrder and MercIniTreeSons within [RunLogicRunRoot] only
    text = updateInSection(text, "RunLogicRunRoot", (body) => {
      if (/RunLogicActionOrder\s*=/i.test(body)) {
        body = body.replace(/RunLogicActionOrder\s*=\s*[^\r\n]*/i, `RunLogicActionOrder=${orderStr}`);
      } else {
        const eol = body.includes("\r\n") ? "\r\n" : "\n";
        body = `RunLogicActionOrder=${orderStr}${eol}` + body;
      }
      if (/MercIniTreeSons\s*=/i.test(body)) {
        body = body.replace(/MercIniTreeSons\s*=\s*[^\r\n]*/i, `MercIniTreeSons="${orderStr}"`);
      }
      return body;
    });
    return text;
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return text + `${eol}[RunLogicRunRoot]${eol}RunLogicActionOrder=${orderStr}${eol}`;
}

export async function addAction(scriptDir, name) {
  validateName(name);
  const filePath = path.join(scriptDir, `${name}.c`);
  try {
    await fs.access(filePath);
    throw new Error(`File ${name}.c already exists.`);
  } catch (e) {
    if (e.message.includes("already exists")) throw e;
  }
  const template = `${name}()\n{\n\treturn 0;\n}\n`;
  await atomicWrite(filePath, Buffer.from(template, "utf8"));
  return { file: `${name}.c` };
}

export async function renameAction(scriptDir, oldName, newName) {
  validateName(newName);
  if (PROTECTED.has(oldName)) throw new Error(`Cannot rename: ${oldName} is a reserved action.`);
  const oldPath = path.join(scriptDir, `${oldName}.c`);
  const newPath = path.join(scriptDir, `${newName}.c`);
  try {
    await fs.access(newPath);
    throw new Error(`File ${newName}.c already exists.`);
  } catch (e) {
    if (e.message.includes("already exists")) throw e;
  }

  let content = (await fs.readFile(oldPath)).toString("utf8");
  // Replace function name in file (definition and callers)
  content = content.replace(new RegExp(`\\b${escapeRe(oldName)}\\b`, "g"), newName);

  await atomicWrite(newPath, Buffer.from(content, "utf8"));
  await fs.unlink(oldPath);
  await updateConfigFiles(scriptDir, (text) => replaceNameInConfig(text, oldName, newName));

  return { oldFile: `${oldName}.c`, newFile: `${newName}.c` };
}

export async function setRunOrder(scriptDir, activeActions) {
  if (!Array.isArray(activeActions) || activeActions.some(n => typeof n !== "string")) {
    throw new Error("activeActions must be a string array.");
  }
  const names = await findConfigFiles(scriptDir);
  // Only write to .usp files — .usr files must not get [RunLogicRunRoot] sections
  const uspNames = names.filter(n => n.toLowerCase().endsWith(".usp"));
  if (uspNames.length === 0) {
    const p = path.join(scriptDir, "default.usp");
    await atomicWrite(p, Buffer.from(`[RunLogicRunRoot]\r\nRunLogicActionOrder=${activeActions.join(",")}\r\n`, "latin1"));
    return { actions: activeActions, noConfigFile: false };
  }
  for (const name of uspNames) {
    const p = path.join(scriptDir, name);
    try {
      const text = (await fs.readFile(p)).toString("latin1");
      const updated = setRunLogicOrder(text, activeActions);
      if (updated !== text) await atomicWrite(p, Buffer.from(updated, "latin1"));
    } catch { /* skip unreadable */ }
  }
  return { actions: activeActions, noConfigFile: false };
}
