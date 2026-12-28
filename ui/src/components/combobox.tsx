/**
 * The WAI-ARIA combobox pattern: focus stays on the `<input role="combobox">`
 * the entire time — the listbox popup is never itself focused, the current
 * option is "virtually focused" via `aria-activedescendant`, and result
 * counts announce through a polite live region. Built on `primitives/
 * popover` rather than a listbox/command-palette library (`cmdk` and
 * similar implement a different interaction model, where focus moves into
 * the list) — `onOpenAutoFocus`/`onCloseAutoFocus` are both suppressed on
 * `PopoverContent` for exactly this reason, so Radix's own default focus
 * management doesn't fight the pattern.
 */
import * as React from 'react';

import { useTranslation } from '../i18n';
import { Popover, PopoverAnchor, PopoverContent } from '../primitives/popover';
import { toLatinDigits } from '../utils/digits';
import { scrollIntoList } from '../utils/scroll-into-list';

import { Input } from './input';

export interface ComboboxOption {
  value: string;
  label: string;
}

export interface ComboboxProps extends Omit<
  React.ComponentProps<typeof Input>,
  | 'onChange'
  | 'value'
  | 'role'
  | 'aria-expanded'
  | 'aria-controls'
  | 'aria-autocomplete'
  | 'aria-activedescendant'
> {
  options: ComboboxOption[];
  value: string | null;
  onValueChange: (value: string | null) => void;
  'aria-label': string;
  emptyText?: string;
  /** Template for the polite live-region announcement on every filter
   * change — defaults to the translated `combobox.results` key. */
  announceResults?: (count: number) => string;
  /** Called with the input text whenever it changes (typing, seeding on focus,
   * clearing after a pick). Passing it means the caller searches on the
   * server, so the combobox shows `options` as given and skips its own
   * label filter. Omit it for the default client-side filter. */
  onQueryChange?: (query: string) => void;
}

export function Combobox({
  options,
  value,
  onValueChange,
  placeholder,
  emptyText,
  announceResults,
  onQueryChange,
  onFocus,
  ...props
}: ComboboxProps) {
  const { t } = useTranslation();
  placeholder ??= t('form.selectPlaceholder');
  emptyText ??= t('table.empty');
  announceResults ??= (count) => t('combobox.results', { count });
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [activeIndex, setActiveIndex] = React.useState(-1);
  // Until the user types, a filled field lists everything, not just its own label.
  const [typed, setTyped] = React.useState(false);
  const listboxId = React.useId();

  // A server-searching caller may drop the picked option from `options` once the
  // query clears, so remember the last pick to keep its label in the closed input.
  const lastPicked = React.useRef<ComboboxOption | null>(null);
  const selectedOption =
    options.find((option) => option.value === value) ??
    (lastPicked.current?.value === value ? lastPicked.current : null);
  // Latin digits on both sides: `৮` typed on a Latin keyboard is `8`.
  const trimmed = toLatinDigits(query.trim().toLowerCase());
  const filtered =
    // A caller that searches on the server has already filtered `options`.
    !typed || trimmed === '' || onQueryChange
      ? options
      : options.filter((option) => toLatinDigits(option.label.toLowerCase()).includes(trimmed));

  const selectedIndex = filtered.findIndex((option) => option.value === value);

  function optionId(index: number): string {
    return `${listboxId}-option-${index}`;
  }

  function selectOption(option: ComboboxOption) {
    lastPicked.current = option;
    onValueChange(option.value);
    setQuery('');
    onQueryChange?.('');
    setOpen(false);
    setActiveIndex(-1);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <Input
          {...props}
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
          placeholder={placeholder}
          value={open ? query : (selectedOption?.label ?? '')}
          onFocus={(event) => {
            // Seed `query` from the current selection rather than leaving
            // it at its last value (often '' right after a prior
            // selection) — otherwise the input goes blank the instant it
            // regains focus despite a real selection existing, and
            // Escape-without-selecting leaves stale leftover text ready to
            // reappear on the next focus.
            setQuery(selectedOption?.label ?? '');
            setTyped(false);
            event.target.select();
            onQueryChange?.(selectedOption?.label ?? '');
            setOpen(true);
            onFocus?.(event);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setTyped(true);
            onQueryChange?.(event.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((index) =>
                index < 0 && selectedIndex >= 0
                  ? selectedIndex
                  : Math.min(index + 1, filtered.length - 1),
              );
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((index) => Math.max(index - 1, 0));
            } else if (event.key === 'Enter') {
              if (open && activeIndex >= 0) {
                event.preventDefault();
                const option = filtered[activeIndex];
                if (option) selectOption(option);
              }
            } else if (event.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
      </PopoverAnchor>
      {/* Always mounted (unlike `PopoverContent`, which Radix mounts only
       * while open) — a live region's *first* content is typically not
       * announced by a screen reader, since there's no prior state for the
       * mutation observer to diff against. Living outside the popup means
       * it already exists in the DOM before the first result count is
       * ever set, so that first announcement isn't lost. */}
      <div aria-live="polite" className="sr-only">
        {open ? announceResults(filtered.length) : ''}
      </div>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) p-1"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        // Clicking the already-focused input is not "outside": keep the list open.
        onInteractOutside={(event) => {
          const target = event.target as Element;
          if (target.getAttribute('aria-controls') === listboxId) event.preventDefault();
        }}
      >
        <div
          role="listbox"
          id={listboxId}
          aria-label={props['aria-label']}
          className="max-h-40 overflow-y-auto overscroll-contain"
          // A surrounding dialog's scroll lock would otherwise swallow these.
          onWheel={(event) => event.stopPropagation()}
          onTouchMove={(event) => event.stopPropagation()}
        >
          {filtered.length === 0 && (
            <div className="px-2 py-1.5 text-sm text-muted-foreground">{emptyText}</div>
          )}
          {filtered.map((option, index) => (
            // Per the WAI-ARIA combobox pattern, an `option` is never itself
            // focused or a real keyboard target — focus stays on the input
            // the whole time, and every keyboard interaction (Arrow*, Enter,
            // Escape) is handled by that input's own onKeyDown above. A real
            // tabIndex/keydown here would let Tab stop on each option, which
            // the pattern explicitly does not want.
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
            <div
              key={option.value}
              id={optionId(index)}
              ref={
                index === (activeIndex >= 0 ? activeIndex : selectedIndex)
                  ? scrollIntoList
                  : undefined
              }
              role="option"
              aria-selected={option.value === value}
              data-active={index === activeIndex}
              className="cursor-default rounded-md px-2 py-1.5 text-sm data-[active=true]:bg-accent"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => selectOption(option)}
            >
              {option.label}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
