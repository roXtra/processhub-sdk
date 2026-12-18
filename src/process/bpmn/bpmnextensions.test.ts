import { expect } from "chai";
import { BpmnExtensionName } from "../processinterfaces.js";
import { bpmnModdleInstance } from "./bpmnmoddlehelper.js";
import { addOrUpdateExtension, getExtensionValues } from "./bpmnextensions.js";

describe("BPMN JSON extensions", () => {
  function readExtensions(entries: [BpmnExtensionName, string][]) {
    const task = bpmnModdleInstance.create("bpmn:Task", { id: "Task_1" });
    for (const [name, body] of entries) {
      addOrUpdateExtension(task, name, body, "Text");
    }
    return getExtensionValues(task);
  }

  it("reads absent extensions and clears an existing text value without duplicating it", () => {
    const task = bpmnModdleInstance.create("bpmn:Task", { id: "Task_1" });
    expect(getExtensionValues(task).description).to.equal(undefined);
    addOrUpdateExtension(task, "description", "Before", "Text");
    expect(getExtensionValues(task).description).to.equal("Before");
    addOrUpdateExtension(task, "description", undefined, "Text");
    expect(getExtensionValues(task).description).to.equal("");
    expect(task.extensionElements?.values).to.have.length(1);
  });

  it("keeps typed values and extra fields in stored extensions", () => {
    const field = { name: "Title", type: "ProcessHubTextInput" };
    const mapping = { id: "mapping-1", in: field, subProcessField: field };
    const script = { field: "Title", operator: "set", value: "" };
    const service = { selectedServiceId: "service", selectedActionId: "action", fields: [{ key: "choice", type: "select" }] };
    const fieldDefinition = { ...field, isRequired: false, config: { defaultValue: "example" } };
    const required = { taskId: "Task_1", requiredFieldsNeeded: true };
    const docTypes = { allDocTypes: false, docTypeIds: [17] };
    const mail = { senderMail: "From", subject: "Subject", body: "Body", replyTo: "ReplyTo" };
    const extensions = readExtensions([
      ["subprocess-fieldmapping", JSON.stringify([mapping])],
      ["script-task-code-objects", JSON.stringify([script])],
      ["service-task-config-object", JSON.stringify(service)],
      ["fields-which-should-send", '["Title"]'],
      ["attachmentfields-which-should-send", '["Attachment"]'],
      ["required-fields-needed", JSON.stringify([required])],
      ["send-task-receiver", '["Role_1"]'],
      ["processhub-userform", JSON.stringify([fieldDefinition])],
      ["busevent-types", '["InstanceCreated"]'],
      ["signalcatchevent-roles", '["Role_1"]'],
      ["linked-doc-types", JSON.stringify(docTypes)],
      ["mail-start-event-content", JSON.stringify(mail)],
    ]);

    expect(extensions).to.deep.include({
      subProcessFieldMapping: [mapping],
      scriptTaskCodeObjects: [script],
      serviceTaskConfigObject: service,
      fieldsWhichShouldSend: ["Title"],
      sendTaskAttachmentFields: ["Attachment"],
      requiredFieldsNeeded: [required],
      sendTaskReceiver: ["Role_1"],
      fieldDefinitions: [
        {
          ...fieldDefinition,
          config: { ...fieldDefinition.config, conditionExpression: "", conditionBuilderMode: true, validationExpression: "", validationBuilderMode: true },
        },
      ],
      busEventTypes: ["InstanceCreated"],
      signalCatchEventRoles: ["Role_1"],
      linkedDocTypes: docTypes,
      mailStartEventContent: mail,
    });
  });

  it("converts a legacy user-form property map", () => {
    const legacy = {
      properties: {
        title: { title: "Title", customWidgetClass: "ProcessHubTextInput", required: true },
        confirmed: { title: "Confirmed", customWidgetClass: "ProcessHubCheckbox", required: false },
      },
    };
    const extensions = readExtensions([["processhub-userform", JSON.stringify(legacy)]]);
    expect(extensions.fieldDefinitions).to.have.length(2);
    expect(extensions.fieldDefinitions?.[0]).to.include({ name: "Title", type: "ProcessHubTextInput", isRequired: true, inlineEditingActive: false });
    expect(extensions.fieldDefinitions?.[1]).to.include({ name: "Confirmed", type: "ProcessHubCheckbox", isRequired: false });
  });

  it("loads legacy user-form fields without a required flag", () => {
    const legacy = { properties: { title: { title: "Title", customWidgetClass: "ProcessHubTextInput" } } };
    const extensions = readExtensions([["processhub-userform", JSON.stringify(legacy)]]);
    expect(extensions.fieldDefinitions).to.have.length(1);
    expect(extensions.fieldDefinitions?.[0]).to.include({ name: "Title", type: "ProcessHubTextInput", isRequired: false });
  });

  it("preserves the meaning of older empty selections", () => {
    for (const value of ["", "[]", "null", "{}"]) {
      expect(readExtensions([["fields-which-should-send", value]]).fieldsWhichShouldSend).to.deep.equal([]);
    }
    for (const value of ["", "[]"]) {
      expect(readExtensions([["linked-doc-types", value]]).linkedDocTypes).to.deep.equal({ allDocTypes: false, docTypeIds: [] });
    }
  });

  it("keeps the existing empty-list fallback for invalid JSON syntax", () => {
    expect(readExtensions([["send-task-receiver", "["]]).sendTaskReceiver).to.deep.equal([]);
    expect(() => readExtensions([["busevent-types", "["]])).to.throw(SyntaxError);
  });

  const invalidExtensions: [BpmnExtensionName, string][] = [
    ["subprocess-fieldmapping", '[{"id":1}]'],
    ["script-task-code-objects", '[{"operator":"unknown"}]'],
    ["service-task-config-object", '{"selectedServiceId":"service","selectedActionId":"action","fields":[{"key":1,"type":"select"}]}'],
    ["fields-which-should-send", "[1]"],
    ["attachmentfields-which-should-send", "{}"],
    ["required-fields-needed", '[{"taskId":"Task_1","requiredFieldsNeeded":"true"}]'],
    ["send-task-receiver", "[1]"],
    ["processhub-userform", '[{"name":"Field","type":"ProcessHubTextInput","isRequired":false,"config":[]}]'],
    ["busevent-types", "[false]"],
    ["signalcatchevent-roles", "[1]"],
    ["linked-doc-types", '{"allDocTypes":false,"docTypeIds":["17"]}'],
    ["mail-start-event-content", '{"subject":1}'],
  ];

  for (const [name, body] of invalidExtensions) {
    it(`rejects incorrectly typed ${name} data`, () => {
      expect(() => readExtensions([[name, body]])).to.throw(TypeError, `Invalid data for BPMN extension "${name}"`);
    });
  }
});
