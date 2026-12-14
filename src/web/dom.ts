/** Find an element that must exist. */
export function $<T extends Element = HTMLElement>(selector: string, parent: ParentNode = document): T {
  const element = parent.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

/**
 * Leaving a number box refreshes the buttons in the middle of the click that
 * caused it. Safari drops the click if the text is replaced, even by the same.
 */
export function setText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
