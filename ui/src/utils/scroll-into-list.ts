/** Callback ref: keeps the highlighted option visible inside a scrolling list. */
export function scrollIntoList(element: HTMLElement | null): void {
  element?.scrollIntoView?.({ block: 'nearest' });
}
