import assert from "node:assert/strict";
import test from "node:test";
import { draft, workflowApi } from "../src/dashboard/workflowApi.ts";

test("a draft uses the first available rule position", () => {
  assert.equal(draft([{order:1},{order:3}]).order,2);
  assert.equal(draft([]).trigger,"created");
});

test("workflow edits exclude database metadata and include revision checks", async () => {
  const api = workflowApi({ request: (...args) => args }, "team");
  const rule = { ...draft([]), name: "Route orders", keywords:["invoice"], setPriority:"high" };
  const saved = { ...rule, _id:"one", revision:3, createdAt:"yesterday" };
  const path = "/team/workflows";
  assert.deepEqual(await api.save(rule),[path,"POST",rule]);
  assert.deepEqual(await api.save({ ...saved, enabled:false },saved),
    [path + "/one","PUT",{ rule:{ ...rule, enabled:false }, revision:3 }]);
  assert.deepEqual(await api.remove(saved),[path + "/one","DELETE",{ revision:3 }]);
  assert.deepEqual(await api.history(2),[path + "/history?page=2"]);
});
