const fs = require('fs');
const path = require('path');

// The bundled practice set (tasks + schema reference), read once from practiceTasks.json.
let cached;

function load() {
  if (!cached) cached = JSON.parse(fs.readFileSync(path.join(__dirname, 'practiceTasks.json'), 'utf8'));
  return cached;
}

/** Schema reference for a set: { name, tables: [{ table, note, columns: [{ name, type, note }] }] } or null. */
function schemaFor(setCode) {
  const data = load();
  if (data.set.code !== setCode || !data.set.schema) return null;
  return { name: data.set.schema_name, tables: data.set.schema };
}

module.exports = { load, schemaFor };
