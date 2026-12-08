// Exercise the renderer used by the route plan for demo and regular accounts.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const names = ["userIsAuthenticated", "restrictedEditing", "canEditCard", "renderPlan"];
const functions = names.map(name => {
  const match = source.match(new RegExp("  function " + name + "\\([^]*?\\n  }"));
  assert.ok(match, name);
  return match[0];
}).join("\n");
const points = [{ id: "station" }, { id: "assumption-cathedral" }];
const els = { planGrid: {}, routePlanTitle: {}, routePlanRouteName: {}, readyCount: {},
  readyLabel: {}, readinessBar: { style: {} } };
const state = { planFilter: "all", community: { authenticated: true, profile: {} } };
const context = vm.createContext({ state, els, selectedRoutePoints: () => points,
  selectedRoute: () => ({ title: "Кемь" }), pointLabel: point => point.id,
  pointDisplayNumber: () => 1, russianPlural: () => "", researchById: new Map(),
  allPhotos: () => [], pointVisualEvidence: () => ({}), escapeHtml: String });
vm.runInContext(functions, context);
for (const [scope, editors, uploads] of [
  [undefined, [], 0],
  [["assumption-cathedral"], ["assumption-cathedral"], 0],
  [null, ["station", "assumption-cathedral"], 2]
]) {
  state.community.profile.kem_editable_point_ids = scope;
  vm.runInContext("renderPlan()", context);
  const html = els.planGrid.innerHTML;
  assert.deepEqual(Array.from(html.matchAll(/data-edit-point="([^"]+)"/g), m => m[1]), editors);
  assert.equal((html.match(/data-open-plan=/g) || []).length, points.length);
  assert.equal((html.match(/data-add-photo-point=/g) || []).length, uploads);
}
