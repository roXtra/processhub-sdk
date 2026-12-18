import { assert, expect } from "chai";
import { createServiceTaskEnvironment } from "../servicetask/servicetaskenvironment.js";
import { createEmptyTestServiceEnvironment } from "./testtools.js";

describe("createServiceTaskEnvironment", () => {
  it("uses an empty legacy map without changing unloaded instance fields", () => {
    const data = createEmptyTestServiceEnvironment("");
    const fields = data.instanceDetails.extras.fieldContents;
    assert.isDefined(fields);
    fields.Title = { type: "ProcessHubTextInput", value: "Stale" };
    delete data.instanceDetails.extras.fieldContents;

    const environment = createServiceTaskEnvironment(data);
    expect(environment).to.have.deep.property("fieldContents", {});
    expect(data.instanceDetails.extras).not.to.have.property("fieldContents");
    assert.equal(environment.getVM, data.getVM);
  });
});

describe("createEmptyTestServiceEnvironment", () => {
  it("shares the instance fields with legacy services within one environment only", () => {
    const environment = createEmptyTestServiceEnvironment("");
    const fields = environment.instanceDetails.extras.fieldContents;
    assert.isDefined(fields);
    expect(environment).to.have.property("fieldContents", fields);

    fields.Title = { type: "ProcessHubTextInput", value: "Report" };
    expect(environment).to.have.nested.property("fieldContents.Title.value", "Report");
    const other = createEmptyTestServiceEnvironment("");
    expect(other.instanceDetails.extras.fieldContents).to.deep.equal({});
  });
});
