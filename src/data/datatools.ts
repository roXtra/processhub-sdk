import { getFormattedDate, getFormattedDateTime, getFormattedTimeZoneOffset } from "../tools/timing.js";
import SqlString from "sqlstring";
import Joi from "joi";
import murmurhash from "murmurhash";
import { FieldType, IFieldValue } from "./ifieldvalue.js";
import { IFieldContentMap } from "./ifieldcontentmap.js";
import { IFieldDefinition } from "./ifielddefinition.js";
import { IProcessRoles, IRoleOwnerMap } from "../process/processrights.js";
import { BpmnProcess } from "../process/bpmn/bpmnprocess.js";
import { replaceOldFieldSyntax } from "../tools/stringtools.js";
import { IInstanceDetails } from "../instance/instanceinterfaces.js";
import { Language } from "../tl.js";
import { IUserFieldsConfig } from "../config.js";

export const fieldNameRegExp = /field\['([^'\]]*)'\]/;
export const riskmetricRegExp = /riskMetric\['([^'\]]*)'\]/;
export const roleNameRegExp = /role\['([^'\]]*)'\](\.(firstName|lastName|displayName|mail))?/;
const roleUserFieldRegExp = /role\['([^'\]]*)'\]\.fields\.([a-zA-Z0-9]*)/;

export function replaceAll(target: string, search: string, replacement?: string, isQuery?: boolean): string {
  if (!replacement) {
    replacement = "";
  }
  while (target.includes(search)) {
    if (isQuery) {
      // Is any type in the official @types/sqlstring package
      let queryReplacement = SqlString.escape(replacement);
      queryReplacement = queryReplacement.slice(1, -1);
      target = target.replace(search, queryReplacement);
    } else {
      target = target.replace(search, replacement);
    }
  }
  return target;
}

function fieldValueToString(valueObject: IFieldValue, defaultValue: string, locale: Language): string {
  if (valueObject.value == null) {
    return defaultValue;
  }
  let res: string;
  if (valueObject.type === "ProcessHubDate") {
    res = getFormattedDate(new Date(valueObject.value as string), locale);
  } else if (valueObject.type === "ProcessHubDateTime") {
    const date: Date = new Date(valueObject.value as string);
    res = getFormattedDateTime(date, locale) + " " + getFormattedTimeZoneOffset(date.getTimezoneOffset());
  } else {
    const strValue: string | number | boolean = valueObject.value as string | number | boolean;
    res = String(strValue);
  }
  return res;
}

/**
 * Replaces references in a string with values from a map
 * @param input input string. Values to be replaced can be referenced with "objectName['key']"
 * @param objectName name of the map that is used in the input string
 * @param values map with values to replace
 * @returns the string with replaced values
 */
export function replaceObjectReferences(input: string, objectName: string, values: { [key: string]: string }): string {
  const prefix = objectName + "['";
  let result = "";
  let start = 0;
  let index = input.indexOf(prefix);
  while (index !== -1) {
    const keyStart = index + prefix.length;
    const match = /^([^'\]]+)'\]/.exec(input.slice(keyStart));
    if (match) {
      const key = match[1];
      result += input.slice(start, index);
      if (Object.hasOwn(values, key)) result += values[key];
      start = keyStart + match[0].length;
      index = input.indexOf(prefix, start);
    } else {
      index = input.indexOf(prefix, keyStart);
    }
  }
  return result + input.slice(start);
}

function instanceValueToString(instance: IInstanceDetails, key: string, fallback: string): string {
  if (key === "instanceId") return instance.instanceId.toLowerCase();
  if (!Object.hasOwn(instance, key)) return fallback;

  const value: unknown = Reflect.get(instance, key);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value instanceof Date) return String(value);
  // Instance ID lists used to be rendered by String(array), including "" for an empty list.
  if (Array.isArray(value) && value.every((item: unknown) => typeof item === "string")) return value.join(",");
  return fallback;
}

function findRoleOwners(processOrRoles: BpmnProcess | IProcessRoles, roleOwners: IRoleOwnerMap, roleName: string) {
  const laneId =
    processOrRoles instanceof BpmnProcess
      ? processOrRoles.getLanes(false).find((lane) => lane.name === roleName)?.id
      : Object.keys(processOrRoles).find((key) => processOrRoles[key].roleName == roleName);
  return laneId && Object.hasOwn(roleOwners, laneId) ? roleOwners[laneId] : undefined;
}

// Different types of parameter procesOrRoles to support old services (customer)
export function parseAndInsertStringWithFieldContent(
  inputString: string | null | undefined,
  fieldContentMap: IFieldContentMap | undefined,
  processOrRoles: IProcessRoles,
  roleOwners: IRoleOwnerMap,
  locale: Language,
  userFieldsConfig: IUserFieldsConfig,
  isQuery?: boolean,
  defaultValue?: string,
  fieldValueToStringFn?: (fieldName: string, valueObject: IFieldValue) => string,
  instance?: IInstanceDetails,
  riskMetrics?: { [riskName: string]: number },
): string | undefined;
export function parseAndInsertStringWithFieldContent(
  inputString: string | null | undefined,
  fieldContentMap: IFieldContentMap | undefined,
  processOrRoles: BpmnProcess,
  roleOwners: IRoleOwnerMap,
  locale: Language,
  userFieldsConfig: IUserFieldsConfig,
  isQuery?: boolean,
  defaultValue?: string,
  fieldValueToStringFn?: (fieldName: string, valueObject: IFieldValue) => string,
  instance?: IInstanceDetails,
  riskMetrics?: { [riskName: string]: number },
): string | undefined;
export function parseAndInsertStringWithFieldContent(
  inputString: string | null | undefined,
  fieldContentMap: IFieldContentMap | undefined,
  processOrRoles: BpmnProcess | IProcessRoles,
  roleOwners: IRoleOwnerMap,
  locale: Language,
  userFieldsConfig: IUserFieldsConfig,
  isQuery?: boolean,
  defaultValue?: string,
  fieldValueToStringFn?: (fieldName: string, valueObject: IFieldValue) => string,
  instance?: IInstanceDetails,
  riskMetrics?: { [riskName: string]: number },
): string | undefined {
  if (inputString == null) return undefined;
  if (fieldContentMap == null) return inputString;
  defaultValue = defaultValue || "";

  if (fieldValueToStringFn == null) {
    fieldValueToStringFn = (fieldName, valueObject) => fieldValueToString(valueObject, defaultValue || "", locale);
  }

  const groupIndexForFieldPlaceholder = 0;
  const groupIndexForFieldIdentifier = 1;

  let result = replaceOldFieldSyntax(inputString);
  if (result == null) return undefined;

  let match: RegExpExecArray | null;

  if (instance) {
    const instanceRegex = /instance\['([^'\]]*)'\]/;
    match = instanceRegex.exec(result);
    while (match) {
      const [placeholder, key] = match;
      result = replaceAll(result, placeholder, instanceValueToString(instance, key, defaultValue), isQuery);
      match = instanceRegex.exec(result);
    }
  }

  match = fieldNameRegExp.exec(result);

  while (match) {
    const fieldPlaceholder = match[groupIndexForFieldPlaceholder];
    const fieldName = match[groupIndexForFieldIdentifier];

    const valueObject = Object.hasOwn(fieldContentMap, fieldName) ? fieldContentMap[fieldName] : undefined;
    result = replaceAll(result, fieldPlaceholder, valueObject ? fieldValueToStringFn(fieldName, valueObject) : defaultValue, isQuery);
    match = fieldNameRegExp.exec(result);
  }

  result = replaceRoleUserFields(result, processOrRoles, roleOwners, defaultValue, userFieldsConfig, isQuery);

  const groupIndexForRolePlaceholder = 0;
  const groupIndexForRoleIdentifier = 1;
  const groupIndexForRoleProperty = 3;

  match = roleNameRegExp.exec(result);

  while (match) {
    const placeHolder: string = match[groupIndexForRolePlaceholder];
    const roleName: string = match[groupIndexForRoleIdentifier];
    const roleProperty = match[groupIndexForRoleProperty];
    const owners = findRoleOwners(processOrRoles, roleOwners, roleName);
    if (owners?.length) {
      const owner = owners[0];
      const value = roleProperty && owner.user ? (owner.user as unknown as { [key: string]: string })[roleProperty] : owner.displayName;
      result = replaceAll(result, placeHolder, value, isQuery);
    }

    result = replaceAll(result, placeHolder, defaultValue, isQuery);
    match = roleNameRegExp.exec(result);
  }

  const newFieldRegex = /[{]{1}[\s]?field\[['"]?(.+?)['"]?\][\s]?[}]{1}/g;
  while ((match = newFieldRegex.exec(result)) != null) {
    const placeHolder: string = match[0];
    const fieldName: string = match[1];

    if (fieldName && fieldName.length) {
      const valueObject = fieldContentMap[fieldName];
      if (valueObject) {
        const val: string = fieldValueToStringFn(fieldName, valueObject);
        result = replaceAll(result, placeHolder, val, isQuery);
      } else {
        result = replaceAll(result, placeHolder, defaultValue, isQuery);
      }
    }
    result = replaceAll(result, placeHolder, defaultValue, isQuery);
  }

  const newRoleRegex = /[{]{1}[\s]?role\[['"]?(.+?)['"]?\][\s]?[}]{1}/g;
  while ((match = newRoleRegex.exec(result)) != null) {
    const placeHolder: string = match[0];
    const roleName: string = match[1];

    const owners = roleName ? findRoleOwners(processOrRoles, roleOwners, roleName) : undefined;
    if (owners?.length) {
      result = replaceAll(result, placeHolder, owners[0].displayName, isQuery);
    }
    result = replaceAll(result, placeHolder, defaultValue, isQuery);
  }

  if (riskMetrics) {
    // RiskMetrics
    while ((match = riskmetricRegExp.exec(result)) != null) {
      const placeHolder: string = match[0];
      const fieldName: string = match[1];

      const val = Object.hasOwn(riskMetrics, fieldName) ? riskMetrics[fieldName] : undefined;
      result = replaceAll(result, placeHolder, val?.toString() ?? defaultValue, isQuery);
    }
  }

  return result;
}

// Convert legacy FieldDefinitions in older processes to new array-based format
interface ILegacyProperty {
  customWidgetClass: string;
  required: boolean;
  title: string;
}
export interface ILegacySchema {
  properties: { [id: string]: ILegacyProperty };
}

export function replaceRoleUserFields(
  result: string,
  processOrRoles: IProcessRoles | BpmnProcess,
  roleOwners: IRoleOwnerMap,
  defaultValue: string,
  userFieldsConfig: IUserFieldsConfig,
  isQuery: boolean | undefined,
): string {
  let match = roleUserFieldRegExp.exec(result);

  while (match) {
    const placeHolder = match[0];
    const roleName = match[1];
    const fieldId = match[2];
    const owners = roleName && fieldId ? findRoleOwners(processOrRoles, roleOwners, roleName) : undefined;
    if (owners?.length) {
      let replaceWith = owners[0].user?.fields[fieldId]?.toString();
      const userField = userFieldsConfig.fields.find((field) => field.id === fieldId);
      if (userField?.type === "select") {
        const selectVal = userField.fieldvalueswithcaption?.find((value) => value.value === replaceWith);
        replaceWith = selectVal?.caption ?? replaceWith;
      }
      result = replaceAll(result, placeHolder, replaceWith ?? defaultValue, isQuery);
    }

    result = replaceAll(result, placeHolder, defaultValue, isQuery);
    match = roleUserFieldRegExp.exec(result);
  }
  return result;
}

export function updateLegacyFieldDefinitions(definitions: ILegacySchema): IFieldDefinition[] {
  if (!(definitions instanceof Array)) {
    const properties: { [id: string]: ILegacyProperty } = definitions.properties;
    const updatedDefinitions: IFieldDefinition[] = [];
    for (const id in properties) {
      if (typeof id === "string") {
        const property: ILegacyProperty = properties[id];
        updatedDefinitions.push({
          config: { conditionExpression: "", conditionBuilderMode: true, validationExpression: "", validationBuilderMode: true },
          isRequired: property.required,
          inlineEditingActive: false,
          name: property.title,
          type: property.customWidgetClass as FieldType,
        });
      }
    }
    return updatedDefinitions;
  } else return definitions as IFieldDefinition[];
}

/**
 * @member allowUndefined If true, undefined will be a valid value
 * @default allowUndefined false
 * @member convert If true, the validation will try to cast a value to the correct type, if not possible an error will be thrown
 * @default convert false
 * @member  allowUnknown when true, allows object to contain unknown keys which are ignored.
 * @default  allowUnknown false
 */
type ValidateTypeOptions = {
  allowUndefined?: boolean;
  convert?: boolean;
  allowUnknown?: boolean;
};

/**
 * The method validateType will validate any element with a specific Joi schema.
 * If the value is valid validateType returns the element asserted to the specified type.
 * If the validation fails, a error will be thrown.
 *
 * @param schema The Joi schema which validate the value
 * @param element The element that should be validated
 * @param options Options for the validation
 */
export function validateType<T>(schema: Joi.Schema<T>, element: unknown, options?: ValidateTypeOptions): T {
  const res = options?.allowUndefined
    ? schema.validate(element, { allowUnknown: options.allowUnknown })
    : schema.required().validate(element, { allowUnknown: options?.allowUnknown });
  if (res.error) {
    throw new Error(res.error.message);
  }

  return (options?.convert ? res.value : element) as T;
}

function intToRGB(number: number): string {
  const c = (number & 0x00ffffff).toString(16).toUpperCase();

  return "#" + "00000".substring(0, 6 - c.length) + c;
}

/**
 * The method objectToColor returns a hex color code for a given string.
 *
 * @param object any string
 * @returns a hex color code in the format #000000
 */
export function objectToColor(object: string | undefined): string {
  if (object === undefined) {
    return "#000000";
  }

  return intToRGB(murmurhash.v3(object));
}
