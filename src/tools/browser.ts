export function isMicrosoftEdge(): boolean {
  return typeof navigator !== "undefined" && /Edge\/1./i.test(navigator.userAgent);
}
