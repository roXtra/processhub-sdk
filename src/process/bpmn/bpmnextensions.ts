import Joi from "joi";
import {
  TaskSettingsValueType,
  BpmnExtensionName,
  ITaskExtensions,
  ILinkedDocTypes,
  IMailStartEventContent,
  IScriptTaskCodeObject,
  IServiceTaskConfigObject,
  ISubProcessFieldMapping,
} from "../processinterfaces.js";
import { Bpmn } from "modeler/bpmn/bpmn";
import { replaceOldFieldSyntax } from "../../tools/stringtools.js";
import { ILegacySchema, updateLegacyFieldDefinitions } from "../../data/datatools.js";
import { Processhub } from "modeler/bpmn/processhub";
import { bpmnModdleInstance } from "./bpmnmoddlehelper.js";
import {
  convertFieldConfig,
  IFieldConfigSchema,
  IServiceActionConfigFieldSchema,
  ITaskIdRequiredFieldsNeeded,
  ITaskIdRequiredFieldsNeededSchema,
} from "../../data/datainterfaces.js";
import { IFieldDefinition } from "../../data/ifielddefinition.js";
import { FieldTypeOptions } from "../../data/ifieldvalue.js";

const storedText = Joi.string().allow("");
const storedFieldType = Joi.string().valid(...FieldTypeOptions);
const stringList = Joi.array<string[]>().items(storedText);
const fieldSelection = Joi.alternatives<string[] | Record<string, never> | null>([stringList, Joi.object<Record<string, never>>().length(0), Joi.valid(null)]);

const fieldReference = Joi.object({ name: storedText.required(), type: storedFieldType.required() });
const subProcessMappings = Joi.array().items(
  Joi.object<ISubProcessFieldMapping>({ id: storedText.required(), in: fieldReference, out: fieldReference, subProcessField: fieldReference }),
);
const scriptTaskCodeObjects = Joi.array().items(
  Joi.object<IScriptTaskCodeObject>({ field: storedText, operator: Joi.string().valid("clear", "set", "add"), value: storedText }),
);
const serviceTaskConfig = Joi.object<IServiceTaskConfigObject>({
  selectedServiceId: storedText.required(),
  selectedActionId: storedText.required(),
  // Older service forms can omit the value of an unselected control.
  fields: Joi.array()
    .items(IServiceActionConfigFieldSchema.fork("value", (field) => field.optional()))
    .required(),
});
const requiredFields = Joi.array().items<ITaskIdRequiredFieldsNeeded>(ITaskIdRequiredFieldsNeededSchema);
// Stored models can omit settings filled in by convertFieldConfig.
const fieldConfig = IFieldConfigSchema.fork(["conditionExpression", "conditionBuilderMode", "validationExpression", "validationBuilderMode"], (field) => field.optional());
const userForm = Joi.alternatives<IFieldDefinition[] | ILegacySchema>([
  Joi.array().items(
    Joi.object<IFieldDefinition>({
      name: storedText.required(),
      type: storedFieldType.required(),
      isRequired: Joi.boolean().required(),
      isRestricted: Joi.boolean(),
      inlineEditingActive: Joi.boolean(),
      auditQuestionsMode: Joi.string().valid("plan", "answer"),
      config: fieldConfig.required(),
    }),
  ),
  Joi.object<ILegacySchema>({
    properties: Joi.object()
      .pattern(
        storedText,
        Joi.object({
          title: storedText.required(),
          // ProcessHubCheckbox is still present in stored property-map user forms.
          customWidgetClass: storedFieldType.valid("ProcessHubCheckbox").required(),
          required: Joi.boolean().default(false),
        }),
      )
      .required(),
  }),
]);
const linkedDocTypes = Joi.alternatives<ILinkedDocTypes | []>([
  Joi.object<ILinkedDocTypes>({ allDocTypes: Joi.boolean().required(), docTypeIds: Joi.array().items(Joi.number().integer()) }),
  Joi.array<[]>().length(0),
]);
const mailStartEventContent = Joi.object<IMailStartEventContent>({
  senderMail: storedText,
  subject: storedText,
  body: storedText,
  replyTo: storedText,
});

function readJsonExtension<T>(name: BpmnExtensionName, body: string, schema: Joi.Schema<T>, syntaxFallback?: T): T {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch (error) {
    if (!(error instanceof SyntaxError) || syntaxFallback === undefined) {
      throw error;
    }
    console.log(error);
    return syntaxFallback;
  }

  // Keep the existing fallback for invalid JSON syntax. Reject a wrong data shape so a malformed
  // field or role selection cannot turn into a meaningful empty selection.
  const result = schema.validate(value, { allowUnknown: true, convert: false });
  if (result.error) {
    throw new TypeError(`Invalid data for BPMN extension "${name}": ${result.error.message}`);
  }
  return result.value;
}

export function getExtensionValues(activityObject: Bpmn.IActivity | undefined): ITaskExtensions {
  const returnValue: ITaskExtensions = {
    description: undefined,
    fieldDefinitions: undefined,
    sendTaskReceiver: undefined,
    sendTaskInstanceLink: true,
    sendTaskSubject: undefined,
    sendTaskWithFieldContents: true,
    allFieldsEditable: false,
    roleOwnersEditable: false,
    viewAllFields: true,
    allowTaskClaim: true,
    dueAtDateCanBeEdit: false,
    dueAtDuration: undefined,
    sendMailNotification: true,
    requiredFieldsNeeded: undefined,
    saveDecisionInFieldContents: false,
    customFieldContentsValue: undefined,

    serviceTaskConfigObject: undefined,
    scriptTaskCode: undefined,
    scriptTaskCodeObjects: [],

    subProcessId: undefined,
    subProcessFieldMapping: [],

    sequenceFlowExpression: undefined,
    isBuilderExpression: false,

    fieldsWhichShouldSend: undefined,
    dateFieldTimer: undefined,
    dateRangeOptionForTimer: undefined,
    roXtraVersion: undefined,

    anonymousStart: undefined,
    anonymousStartUserId: undefined,

    signalCatchEventRoles: undefined,
  };

  if (activityObject == null || activityObject.extensionElements == null || (activityObject.extensionElements != null && activityObject.extensionElements.values == null)) {
    return returnValue;
  }

  for (const values of activityObject.extensionElements.values) {
    if (values != null && values.$children != null) {
      for (const child of values.$children) {
        const name = child.name as BpmnExtensionName;
        switch (name) {
          case "sequenceflow-expression":
            returnValue.sequenceFlowExpression = child.$body ? replaceOldFieldSyntax(child.$body) : child.$body;
            break;
          case "isBuilder-expression":
            returnValue.isBuilderExpression = child.$body === "true";
            break;
          case "subprocessid":
            returnValue.subProcessId = child.$body;
            break;
          case "subprocess-fieldmapping":
            returnValue.subProcessFieldMapping = child.$body ? readJsonExtension(name, child.$body, subProcessMappings) : [];
            break;
          case "subprocess-starteventid":
            returnValue.subProcessStartEventId = child.$body;
            break;
          case "description":
            returnValue.description = child.$body;
            break;
          case "roxtra-version":
            returnValue.roXtraVersion = child.$body;
            break;
          case "send-task-subject":
            returnValue.sendTaskSubject = child.$body;
            break;
          case "send-task-instance-link":
            returnValue.sendTaskInstanceLink = child.$body === "true";
            break;
          case "send-task-with-field-contents":
            returnValue.sendTaskWithFieldContents = child.$body !== "false";
            break;
          case "roleowners-editable":
            returnValue.roleOwnersEditable = child.$body !== "false";
            break;
          case "anonymous-start":
            returnValue.anonymousStart = child.$body === "true";
            break;
          case "anonymous-start-userid":
            returnValue.anonymousStartUserId = child.$body;
            break;
          case "all-fields-editable":
            returnValue.allFieldsEditable = child.$body !== "false";
            break;
          case "send-mail-notification":
            returnValue.sendMailNotification = child.$body !== "false";
            break;
          case "view-all-fields":
            returnValue.viewAllFields = child.$body !== "false";
            break;
          case "allow-task-claim":
            returnValue.allowTaskClaim = child.$body !== "false";
            break;
          case "due-at-can-be-edit":
            returnValue.dueAtDateCanBeEdit = child.$body !== "false";
            break;
          case "due-at-duration":
            returnValue.dueAtDuration = child.$body;
            break;
          case "datefield-for-timercatch":
            returnValue.dateFieldTimer = child.$body;
            break;
          case "daterangefield-for-timercatch":
            returnValue.dateRangeOptionForTimer = child.$body;
            break;
          case "script-task-code":
            returnValue.scriptTaskCode = child.$body;
            break;
          case "script-task-code-objects":
            returnValue.scriptTaskCodeObjects = child.$body ? readJsonExtension(name, child.$body, scriptTaskCodeObjects) : [];
            break;
          case "service-task-config-object":
            if (child.$body) {
              returnValue.serviceTaskConfigObject = readJsonExtension(name, child.$body, serviceTaskConfig);
            }
            break;
          case "fields-which-should-send": {
            // Legacy empty selections were also stored as null or an empty object.
            const selection = child.$body ? readJsonExtension(name, child.$body, fieldSelection, []) : [];
            returnValue.fieldsWhichShouldSend = Array.isArray(selection) ? selection : [];
            break;
          }
          case "attachmentfields-which-should-send":
            returnValue.sendTaskAttachmentFields = child.$body ? readJsonExtension(name, child.$body, stringList, []) : [];
            break;
          case "required-fields-needed":
            returnValue.requiredFieldsNeeded = child.$body ? readJsonExtension(name, child.$body, requiredFields, []) : [];
            break;
          case "save-decision-in-fields":
            returnValue.saveDecisionInFieldContents = child.$body !== "false";
            break;
          case "custom-field-contents-value":
            if (child.$body) {
              returnValue.customFieldContentsValue = child.$body;
            }
            break;
          case "send-task-receiver":
            returnValue.sendTaskReceiver = child.$body ? readJsonExtension(name, child.$body, stringList, []) : [];
            break;
          case "processhub-userform":
            if (child.$body) {
              const definitions = readJsonExtension(name, child.$body, userForm);
              returnValue.fieldDefinitions = Array.isArray(definitions) ? definitions : updateLegacyFieldDefinitions(definitions);
              returnValue.fieldDefinitions.forEach((d) => (d.config = convertFieldConfig(d.config)));
            }
            break;
          case "message-event-type":
            returnValue.messageEventType = child.$body;
            break;
          case "mail-body-parse-fields":
            returnValue.mailBodyParseFields = child.$body !== "false";
            break;
          case "webhook-body-to-field":
            returnValue.webhookBodyToField = child.$body !== "false";
            break;
          case "busevent-types":
            if (child.$body && child.$body.length > 0) {
              returnValue.busEventTypes = readJsonExtension(name, child.$body, stringList);
            }
            break;
          case "signalcatchevent-roles":
            returnValue.signalCatchEventRoles = child.$body ? readJsonExtension(name, child.$body, stringList, []) : [];
            break;
          case "copy-fields":
            returnValue.copyFields = child.$body === "true";
            break;
          case "linked-doc-types": {
            const selection = child.$body ? readJsonExtension(name, child.$body, linkedDocTypes) : [];
            returnValue.linkedDocTypes = Array.isArray(selection) ? { allDocTypes: false, docTypeIds: [] } : selection;
            break;
          }
          case "busmessage-type":
            returnValue.busMessageType = child.$body;
            break;
          case "mail-attachment-field":
            returnValue.mailAttachmentField = child.$body;
            break;
          case "mail-start-event-content":
            returnValue.mailStartEventContent = child.$body ? readJsonExtension(name, child.$body, mailStartEventContent) : undefined;
            break;
          case "todo-sign":
            returnValue.todoSign = child.$body === "true";
            break;
          case "enable-gxp":
            returnValue.enableGxp = child.$body === "true";
            break;
          default:
            break;
        }
      }
    }
  }
  return returnValue;
}

// oxlint-disable-next-line typescript/no-empty-object-type
export function addOrUpdateExtension(baseElement: Bpmn.IBaseElement, key: BpmnExtensionName, value: string | boolean | {}[], extensionValueType: TaskSettingsValueType): void {
  if (extensionValueType === "List") {
    value = JSON.stringify(value);
  }

  if (extensionValueType === "Boolean") {
    value = Boolean(value).toString();
  }

  if (value == null) value = "";

  if (!baseElement.extensionElements) {
    baseElement.extensionElements = bpmnModdleInstance.create("bpmn:ExtensionElements", { values: [] });
  }
  let phInOut = baseElement.extensionElements.values.find((e) => e.$type === "processhub:inputOutput") as Processhub.IInputOutput;
  if (!phInOut || phInOut.$children == null) {
    phInOut = bpmnModdleInstance.createAny("processhub:inputOutput", "http://processhub.com/schema/1.0/bpmn", {}) as Processhub.IInputOutput;
    phInOut.$children = [];
    baseElement.extensionElements.values.push(phInOut);
  }
  let settingsElement = phInOut.$children.find((c) => (c as Processhub.IInputParameter).name === key);
  if (!settingsElement) {
    settingsElement = bpmnModdleInstance.createAny("processhub:inputParameter", "http://processhub.com/schema/1.0/bpmn", { name: key });
    phInOut.$children.push(settingsElement);
  }

  settingsElement.$body = value as string;
}

export function getExtensionBody(flowNode: Bpmn.IFlowNode, settingsName: BpmnExtensionName): string | undefined {
  if (flowNode.extensionElements && flowNode.extensionElements.values) {
    const phInOut = flowNode.extensionElements.values.find((e) => e.$type === "processhub:inputOutput") as Processhub.IInputOutput;
    if (phInOut && phInOut.$children) {
      const descriptionElement = phInOut.$children.find((c) => (c as Processhub.IInputParameter).name === settingsName);
      if (descriptionElement && descriptionElement.$body) {
        return descriptionElement.$body;
      }
    }
  }
  return undefined;
}
