/**
 * The long-list face of `Select` (more than `SEARCH_ABOVE` options): the same
 * trigger button, with a search box and a five-row list in a popover. Callers
 * never import this; `select.tsx` swaps it in.
 */
import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import * as React from 'react';

import { useTranslation } from '../i18n';
import { cn } from '../primitives/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '../primitives/popover';
import { selectTriggerClassName } from '../primitives/select';
import { toLatinDigits } from '../utils/digits';
import { scrollIntoList } from '../utils/scroll-into-list';

import { Input } from './input';
import type {
  SelectContentProps,
  SelectItemProps,
  SelectProps,
  SelectTriggerProps,
} from './select';

export const SEARCH_ABOVE = 5;

interface Item {
  value: string;
  text: string;
  label: React.ReactNode;
  disabled: boolean;
}

function textOf(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node))
    return textOf(node.props.children);
  return '';
}

interface Parts {
  item: React.ElementType;
  group: React.ElementType;
  other: React.ElementType[];
}

/** Every option inside `<SelectContent>`, or `null` when the content holds a
 * component this cannot see into (the caller then keeps the plain dropdown). */
export function collectItems(
  children: React.ReactNode,
  content: React.ElementType,
  parts: Parts,
): Item[] | null {
  const items: Item[] = [];
  let opaque = false;
  function walk(node: React.ReactNode, inContent: boolean): void {
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement<SelectItemProps>(child)) return;
      if (inContent && child.type === parts.item) {
        const { value, textValue, disabled, children: label } = child.props;
        items.push({ value, label, text: textValue ?? textOf(label), disabled: Boolean(disabled) });
        return;
      }
      if (inContent && parts.other.includes(child.type as React.ElementType)) return;
      if (inContent && typeof child.type === 'function' && child.type !== parts.group) {
        opaque = true;
        return;
      }
      walk(child.props.children, inContent || child.type === content);
    });
  }
  walk(children, false);
  return opaque ? null : items;
}

interface SearchableState {
  open: boolean;
  value: string | undefined;
  items: Item[];
  matches: Set<string>;
  query: string;
  active: string | undefined;
  disabled: boolean | undefined;
  listId: string;
  setOpen: (open: boolean) => void;
  setQuery: (query: string) => void;
  setActive: (value: string | undefined) => void;
  pick: (value: string) => void;
}

export const SearchableContext = React.createContext<SearchableState | null>(null);

const useSearchable = () => React.useContext(SearchableContext)!;

const fold = (text: string) => toLatinDigits(text.trim().toLowerCase());

export function SearchableRoot({
  items,
  children,
  value: controlled,
  defaultValue,
  onValueChange,
  open: controlledOpen,
  defaultOpen,
  onOpenChange,
  disabled,
}: SelectProps & { items: Item[] }) {
  const [ownValue, setOwnValue] = React.useState(defaultValue);
  const [ownOpen, setOwnOpen] = React.useState(defaultOpen ?? false);
  const [query, setQueryState] = React.useState('');
  const [active, setActive] = React.useState<string | undefined>(
    () => (controlled ?? defaultValue) || items.find((item) => !item.disabled)?.value,
  );
  const listId = React.useId();
  const value = controlled ?? ownValue;
  const open = controlledOpen ?? ownOpen;

  const matching = (next: string) => items.filter((item) => fold(item.text).includes(fold(next)));

  function setOpen(next: boolean): void {
    if (next) {
      setQueryState('');
      setActive(value || items.find((item) => !item.disabled)?.value);
    }
    setOwnOpen(next);
    onOpenChange?.(next);
  }

  const state: SearchableState = {
    open,
    value,
    items,
    matches: new Set(matching(query).map((item) => item.value)),
    query,
    active,
    disabled,
    listId,
    setOpen,
    setActive,
    setQuery(next) {
      setQueryState(next);
      setActive(matching(next).find((item) => !item.disabled)?.value);
    },
    pick(next) {
      // Radix reports only real changes; so does this.
      if (next !== value) {
        if (controlled === undefined) setOwnValue(next);
        onValueChange?.(next);
      }
      setOpen(false);
    },
  };

  return (
    <SearchableContext.Provider value={state}>
      <Popover modal open={open} onOpenChange={setOpen}>
        {children}
      </Popover>
    </SearchableContext.Provider>
  );
}

export function SearchableTrigger({
  className,
  children,
  size = 'default',
  disabled,
  onKeyDown,
  ...props
}: SelectTriggerProps) {
  const select = useSearchable();
  return (
    <PopoverTrigger asChild>
      <button
        {...props}
        type="button"
        role="combobox"
        aria-expanded={select.open}
        aria-controls={select.listId}
        aria-haspopup="listbox"
        disabled={disabled || select.disabled}
        data-slot="select-trigger"
        data-size={size}
        data-state={select.open ? 'open' : 'closed'}
        data-placeholder={select.value ? undefined : ''}
        className={cn(selectTriggerClassName, className)}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            select.setOpen(true);
          }
        }}
      >
        {children}
        <ChevronDownIcon
          aria-hidden="true"
          className="pointer-events-none size-4 text-text-secondary"
        />
      </button>
    </PopoverTrigger>
  );
}

export function SearchableValue({
  placeholder,
  children,
}: {
  placeholder: React.ReactNode;
  children?: React.ReactNode;
}) {
  const { value, items } = useSearchable();
  const label = value ? (children ?? items.find((item) => item.value === value)?.label) : null;
  return <span data-slot="select-value">{value ? label : placeholder}</span>;
}

export function SearchableContent({
  className,
  children,
  onCloseAutoFocus,
  'aria-label': ariaLabel,
}: SelectContentProps) {
  const { t } = useTranslation();
  const select = useSearchable();
  const enabled = select.items.filter((item) => !item.disabled && select.matches.has(item.value));
  const index = enabled.findIndex((item) => item.value === select.active);
  const activeIndex = select.items.findIndex((item) => item.value === select.active);

  function move(to: number): void {
    select.setActive(enabled[Math.max(0, Math.min(to, enabled.length - 1))]?.value);
  }

  return (
    <PopoverContent
      align="start"
      aria-label={t('form.selectPlaceholder')}
      className={cn('w-(--radix-popover-trigger-width) min-w-48 gap-1 p-1', className)}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <Input
        type="search"
        aria-label={t('actions.search')}
        placeholder={t('actions.search')}
        autoComplete="off"
        aria-controls={select.listId}
        aria-activedescendant={index >= 0 ? `${select.listId}-${activeIndex}` : undefined}
        value={select.query}
        onChange={(event) => select.setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown') move(index + 1);
          else if (event.key === 'ArrowUp') move(index - 1);
          else if (event.key === 'Home') move(0);
          else if (event.key === 'End') move(enabled.length - 1);
          else if (event.key === 'Enter') {
            if (index >= 0) select.pick(select.active!);
          } else return;
          event.preventDefault();
        }}
      />
      <div aria-live="polite" className="sr-only">
        {t('combobox.results', { count: select.matches.size })}
      </div>
      {select.matches.size === 0 && (
        <div className="px-2 py-1.5 text-sm text-muted-foreground">{t('table.empty')}</div>
      )}
      <div
        role="listbox"
        id={select.listId}
        aria-label={ariaLabel ?? t('form.selectPlaceholder')}
        className="max-h-40 overflow-y-auto overscroll-contain"
        // A surrounding dialog's scroll lock would otherwise swallow these.
        onWheel={(event) => event.stopPropagation()}
        onTouchMove={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </PopoverContent>
  );
}

export function SearchableItem({ value, children, disabled, className }: SelectItemProps) {
  const select = useSearchable();
  if (!select.matches.has(value)) return null;
  const index = select.items.findIndex((item) => item.value === value);
  const selected = value === select.value;
  const active = value === select.active;
  return (
    // Focus stays on the search box, which handles the keyboard.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
    <div
      ref={active ? scrollIntoList : undefined}
      id={`${select.listId}-${index}`}
      role="option"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      data-slot="select-item"
      data-active={active}
      className={cn(
        'relative flex min-h-8 w-full cursor-default items-center gap-1.5 rounded-md py-1.5 ps-1.5 pe-8 text-sm select-none aria-disabled:opacity-50 data-[active=true]:bg-accent',
        className,
      )}
      onMouseMove={() => !disabled && select.setActive(value)}
      onClick={() => !disabled && select.pick(value)}
    >
      {children}
      {selected && <CheckIcon aria-hidden="true" className="absolute end-2 size-4" />}
    </div>
  );
}
