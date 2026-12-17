import { createId } from "./guid.js";
import utf8 from "utf8";
import base64 from "base-64";

/**
 * Serializes an error object to a JSON string, including non enumerable properties.
 */
export function stringifyError(error: unknown): string {
  return JSON.stringify(error, Object.getOwnPropertyNames(error));
}

// Mailadresse auf Gültigkeit prüfen
export function isValidMailAddress(mail: string | null): boolean {
  if (mail === null) return false;

  // Match a substring as before. A single local-part character before @ is enough.
  // The domain needs two characters before the dot and two after it.
  return /[-+\w]@\w[-\w]+\.[-\w]-*\w/.test(mail);
}

// Konvertiert einen String in ein Url-taugliches Format
// Bsp.: Mein schöner Titel -> Mein-schoner-Titel
export function toCleanUrl(text: string): string {
  return text
    .toLowerCase()
    .replace("ä", "ae")
    .replace("ö", "oe")
    .replace("ü", "ue")
    .replace("ß", "ss")
    .replace(/[/\\<>:+.?=&%_#$'| -]+/g, "-")
    .replace(/[()]+/g, "")
    .trim();
}

export function removeHtmlTags(html: string): string {
  if (!html) {
    return html;
  }
  let text = "";
  let start = 0;
  // Only paired quotes protect a ">" inside an attribute. An unclosed quote must not hide the rest of the text.
  const lastSingleQuote = html.lastIndexOf("'");
  const lastDoubleQuote = html.lastIndexOf('"');
  let quote = "";
  for (let i = 0; i < html.length; i++) {
    const char = html.charAt(i);
    if (start >= 0) {
      if (char === "<") {
        text += html.slice(start, i);
        start = -1;
      }
    } else if (quote) {
      if (char === quote) quote = "";
    } else if ((char === '"' && i < lastDoubleQuote) || (char === "'" && i < lastSingleQuote)) {
      quote = char;
    } else if (char === ">") {
      start = i + 1;
    }
  }
  return start < 0 ? text : text + html.slice(start);
}

export function replaceOldFieldSyntax(oldValue: string | undefined): string | undefined {
  if (oldValue) {
    return oldValue.replace(/([{]{2}[\s]?(field|role)\.(.+?)(\s)*[}]{2})/g, (match, p1: string, p2: string, p3: string, p4: string, offset, value): string => {
      return p2 + "['" + p3 + "']";
    }); // Fallback: rewrite old syntax {{ field.abc }} -> field['abc'];
  }
  return oldValue;
}

export function getGroupFromQuery(query: string): Group {
  return parseNestedElementsToGroupConstruct(getNestedElements(query), true);
}

export function getQueryFromGroup(group: Group, isChild?: boolean): string | undefined {
  if (group.rules.length === 0) {
    return isChild ? "()" : undefined;
  }

  return "(" + group.rules.map((r) => ((r as Rule).field ? getQueryFromRule(r as Rule) : getQueryFromGroup(r as Group, true))).join(" " + group.combinator + " ") + ")";
}

export function getQueryFromRule(rule: Rule): string {
  let value: string | number | { [index: string]: boolean } | undefined;

  switch (typeof rule.value) {
    case "undefined":
      value = undefined;
      break;
    case "number":
      value = rule.value;
      break;
    case "string":
      // Keep ordinary values in the existing format. JSON quoting also works in gateway expressions.
      value = rule.value.includes("'") ? JSON.stringify(rule.value) : `'${rule.value}'`;
      break;
    case "object":
      value = JSON.stringify(rule.value);
      break;
  }

  if (rule.field === undefined) throw new Error("Field in rule is undefined!");

  if (rule.operator === undefined) throw new Error(`Operator for rule with field ${rule.field} is undefined!`);

  return `${rule.field} ${rule.operator} ${String(value)}`;
}

interface INestedElement {
  query: string;
  type: string;
  top?: boolean;
}
export class NestedElements {
  [key: string]: INestedElement;
}

// Legacy queries can contain unescaped apostrophes. A closing parenthesis inside
// the value is only a boundary if the expression ends or a new operand follows.
function endsTextValue(query: string, index: number, entries?: NestedElements): boolean {
  let next = index + 1;
  while (next < query.length && (query[next] === ")" || /\s/.test(query[next]))) next++;
  if (next === query.length) return true;
  if (!query.startsWith("&&", next) && !query.startsWith("||", next)) return false;

  next += 2;
  let inGroup = false;
  while (next < query.length && (query[next] === "(" || /\s/.test(query[next]))) {
    if (query[next] === "(") inGroup = true;
    next++;
  }
  if (inGroup && query[next] === ")") return true; // Empty group.

  let end = next;
  while (end < query.length && /\w/.test(query[end])) end++;
  const operand = query.slice(next, end);
  if (operand === "field" || operand === "role" || operand === "riskMetric") return query.startsWith("['", end);
  if (operand === "auditMetric") return /\s/.test(query[end]);
  // readGroup sees an already parsed child as its ID instead of a parenthesized expression.
  return entries !== undefined && Object.hasOwn(entries, operand);
}

// Delimiters in quoted field names, text or JSON checklist keys are data.
function* queryDelimiters(query: string, entries?: NestedElements) {
  let quote: string | undefined;
  for (let i = 0; i < query.length; i++) {
    const char = query[i];
    if (quote) {
      if (quote === '"' && char === "\\") i++;
      else if (char === quote && (quote === '"' || endsTextValue(query, i, entries))) quote = undefined;
    } else if (query.startsWith("['", i)) {
      const end = query.indexOf("']", i + 2);
      if (end === -1) return;
      i = end + 1;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === "(" || char === ")") {
      yield { index: i, delimiter: char };
    } else if ((char === "&" || char === "|") && query[i + 1] === char) {
      yield { index: i, delimiter: char + char };
      i++;
    }
  }
}

export function getNestedElements(query: string): NestedElements {
  // Replace each finished child by its ID in its parent, without rescanning the entire expression.
  const entries: NestedElements = {};
  const stack: { parts: string[]; hasCombinator: boolean }[] = [];
  let start = 0;
  let root: INestedElement | undefined;
  for (const { index, delimiter } of queryDelimiters(query)) {
    const current = stack.at(-1);
    if (delimiter === "(") {
      if (current) current.parts.push(query.slice(start, index));
      else if (root || query.slice(start, index).trim()) return {};
      stack.push({ parts: [], hasCombinator: false });
      start = index + 1;
    } else if (!current) {
      return {};
    } else if (delimiter === ")") {
      current.parts.push(query.slice(start, index));
      const content = current.parts.join("").trim();
      const type = current.hasCombinator ? "group" : !content || Object.hasOwn(entries, content) ? "nested" : "rule";
      const entry = { query: content, type };
      const id = createId();
      entries[id] = entry;
      stack.pop();
      const parent = stack.at(-1);
      if (parent) parent.parts.push(id);
      else root = entry;
      start = index + 1;
    } else {
      current.hasCombinator = true;
    }
  }
  if (!root || stack.length || query.slice(start).trim()) return {};
  root.top = true;
  return entries;
}

export class BaseElement {
  id: string = createId();
}

export class Group extends BaseElement {
  rules: BaseElement[] = new Array<BaseElement>();
  combinator = "&&";
  isTopGroup?: boolean = false;
}

export class Rule extends BaseElement {
  field?: string;
  operator?: string;
  value?: string | number | { [key: string]: boolean };

  constructor(field?: string, operator?: string, value?: string | number | { [key: string]: boolean }) {
    super();
    this.field = field;
    this.operator = operator;
    this.value = value;
  }
}

function readGroup(entries: NestedElements, rootId: string): Group {
  const root = new Group();
  const remaining = new Map(Object.entries(entries));
  const pending = [{ id: rootId, group: root }];
  for (const { id, group } of pending) {
    const entry = remaining.get(id);
    if (!entry) throw new SyntaxError("Missing or circular query group.");
    remaining.delete(id);

    const addPart = (part: string) => {
      if (!part) return;
      if (Object.hasOwn(entries, part)) {
        const child = new Group();
        group.rules.push(child);
        pending.push({ id: part, group: child });
      } else {
        const rule = parseRule(part);
        if (rule.field) group.rules.push(rule);
      }
    };

    let start = 0;
    for (const { index, delimiter } of queryDelimiters(entry.query, entries)) {
      if (delimiter === "&&" || delimiter === "||") {
        group.combinator = delimiter;
        addPart(entry.query.slice(start, index).trim());
        start = index + delimiter.length;
      }
    }
    addPart(entry.query.slice(start).trim());
  }
  return root;
}

export function parseNestedElementsToGroupConstruct(nestedElement: NestedElements, isTopGroup = false): Group {
  const keys = Object.keys(nestedElement);
  const top = keys.find((key) => nestedElement[key].top);
  if (!top && keys.length) throw new Error("Could not find index for top element in parseNestedElementsToGroupConstruct");
  const group = top ? readGroup(nestedElement, top) : new Group();
  group.isTopGroup = isTopGroup;
  return group;
}

export function parseNestedElement(query: string, nestedElements: NestedElements, group: Group): void {
  group.rules.push(readGroup(nestedElements, query));
}

function isBooleanMap(value: unknown): value is Record<string, boolean> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((entry: unknown) => typeof entry === "boolean");
}

/**
 * Returns a Rule object parsed from a string expression like "(field['Title'] == 'Process')"
 * @param rule
 * @return {Rule} the Rule object representing a string expression containing a field, an operator and a value
 */
export function parseRule(rule: string): Rule {
  const source = rule.trim();
  const text = source.startsWith("(") && source.endsWith(")") ? source.slice(1, -1).trim() : source;
  let prefix = "auditMetric";
  if (!text.startsWith(prefix)) {
    if (!/^(?:field|role|riskMetric)\['/.test(text)) return new Rule();
    const end = text.indexOf("']");
    if (end === -1) return new Rule();
    prefix = text.slice(0, end + 2);
  }
  const comparison = /^(\S*)\s+(==|!=|<=|>=|<>|><|<|>)\s+/.exec(text.slice(prefix.length));
  if (!comparison) return new Rule();
  const [separator, property, operator] = comparison;
  if (property && (!property.startsWith(".") || prefix === "auditMetric")) return new Rule();

  const result = new Rule(prefix + property, operator);
  const value = text.slice(prefix.length + separator.length);
  if (value.startsWith("'") && value.endsWith("'")) {
    result.value = value.slice(1, -1);
  } else if (value.startsWith('"') && value.endsWith('"')) {
    const decoded: unknown = JSON.parse(value);
    if (typeof decoded === "string") result.value = decoded;
  } else if (value.startsWith("{")) {
    const checklist: unknown = JSON.parse(value);
    if (!isBooleanMap(checklist)) {
      throw new SyntaxError("Expected a checklist object with boolean values.");
    }
    result.value = checklist;
  } else if (value !== "undefined" && !Number.isNaN(Number(value))) {
    result.value = Number(value);
  }
  return result;
}

/**
 * Encode a UTF-8 encoded string to a base64 encoded url safe string.
 * It replaces "+" with "-", "/" with "_" and removes the "=" padding.
 *
 * @param string UTF-8 encoded string
 */
export function encodeURLSafeBase64(string: string): string {
  const utf8String = utf8.encode(string);
  let base64String = base64.encode(utf8String);
  // Replace "+"
  base64String = base64String.replace(/\+/g, "-");
  // Replace "/"
  base64String = base64String.replace(/\//g, "_");
  // Remove padding
  return base64String.replace(/=/g, "");
}

/**
 * Decode a string that was encoded with "encodeURLSafeBase64" to the inital UTF-8 encoded string.
 *
 * @param string string that was encoded with "encodeURLSafeBase64"
 */
export function decodeURLSafeBase64(string: string): string {
  let decoded = string;
  // Add padding
  while (decoded.length % 4) {
    decoded += "=";
  }
  // Replace "_"
  decoded = decoded.replaceAll("_", "/");
  // Replace "-"
  decoded = decoded.replaceAll("-", "+");

  // Decode base64
  decoded = base64.decode(decoded);
  return utf8.decode(decoded);
}
