import escapeRegExp from "lodash/escapeRegExp.js";

export function createLiteralTypeRegExp(literalTypeOptions: string[]): RegExp {
  const options = literalTypeOptions.map((option) => {
    if (typeof option !== "string") throw new Error("Error: Type option is not a string!");
    return escapeRegExp(option);
  });

  if (options.length === 0) return /(?:)/;
  // eslint-disable-next-line security/detect-non-literal-regexp -- Each option is escaped as a literal before joining the alternatives.
  return new RegExp(`^(?:${options.join("|")})$`);
}
