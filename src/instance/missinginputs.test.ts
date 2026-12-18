import { assert } from "chai";
import { filterUserInstances, filterInstancesForWorkspace, filterInstancesForProcess } from "./instancefilters.js";
import { filterTodosForInstance, filterTodosForProcess, filterUnassignedTodos, filterUserTodos } from "../todo/todofilters.js";
import { isId } from "../tools/guid.js";
import { isRoleOwner } from "./instancetools.js";
import { createEmptyTestServiceEnvironment } from "../test/testtools.js";
import { isValidCoreEnvironment, isValidInstanceEnvironment, isValidProcessEnvironment, isValidTodoEnvironment } from "../environment.js";
import { getUserWorkspace } from "../user/userinterfaces.js";
import { isWorkspaceAdmin, isWorkspaceMember, isWorkspaceProcessManager } from "../workspace/workspacerights.js";

describe("missing inputs", () => {
  it("only recognises assigned role owners and handles missing role IDs", () => {
    const { instanceDetails } = createEmptyTestServiceEnvironment("");
    instanceDetails.extras.roleOwners = { team: [{ memberId: "user" }] };
    assert.isTrue(isRoleOwner("user", "team", instanceDetails, undefined));
    assert.isFalse(isRoleOwner("user", "missing", instanceDetails, undefined));
    assert.isFalse(isRoleOwner("user", "toString", instanceDetails, undefined));
  });

  it("checks each environment before accepting incomplete data", () => {
    const workspace = { user: {}, workspace: {} };
    const process = { ...workspace, process: {} };
    assert.isFalse(isValidCoreEnvironment({}));
    assert.isTrue(isValidCoreEnvironment({}, false));
    assert.isFalse(isValidProcessEnvironment(workspace));
    assert.isFalse(isValidInstanceEnvironment(process));
    assert.isFalse(isValidTodoEnvironment(process));
    assert.isTrue(isValidInstanceEnvironment({ ...process, instance: {} }));
    assert.isTrue(isValidTodoEnvironment({ ...process, instance: {}, todo: {} }));
  });

  it("does not grant access when workspace data is unavailable", () => {
    for (const missing of [undefined, null]) {
      assert.isUndefined(getUserWorkspace(missing, "w"));
      assert.isFalse(isWorkspaceMember(missing));
      assert.isFalse(isWorkspaceAdmin(missing));
      assert.isFalse(isWorkspaceProcessManager(missing));
    }
  });

  it("returns empty results when instance and todo lists are unavailable", () => {
    for (const missing of [null, undefined]) {
      assert.deepEqual(filterUserInstances(missing), []);
      assert.deepEqual(filterInstancesForWorkspace(missing, "w"), []);
      assert.deepEqual(filterInstancesForProcess(missing, "p"), []);
      assert.deepEqual(filterTodosForProcess(missing, "p"), []);
      assert.deepEqual(filterTodosForInstance(missing, "i"), []);
      assert.deepEqual(filterUnassignedTodos(missing), []);
      assert.deepEqual(filterUserTodos([], missing), []);
      assert.isFalse(isId(missing));
    }
  });
});
