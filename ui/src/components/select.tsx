/**
 * The one wrapper around `primitives/select`. Composable, matching Radix's
 * own `Select`/`SelectTrigger`/`SelectContent`/`SelectItem` shape — the
 * accessible name comes from an associated `<label>` (or `aria-label` on
 * `SelectTrigger`), which `FormField` ([8.6.3]) supplies when it composes
 * this into a real form field.
 *
 * App-wide rule: more than `SEARCH_ABOVE` options turns the dropdown into a
 * searchable one (`searchable-select.tsx`) with the same JSX; callers do
 * nothing. `Combobox` ([8.6.3]) is the sibling for server-side search.
 */
import * as React from 'react';

import { useTranslation } from '../i18n';
import {
  Select as SelectPrimitive,
  SelectContent as SelectContentPrimitive,
  SelectGroup as SelectGroupPrimitive,
  SelectItem as SelectItemPrimitive,
  SelectLabel as SelectLabelPrimitive,
  SelectSeparator as SelectSeparatorPrimitive,
  SelectTrigger as SelectTriggerPrimitive,
  SelectValue as SelectValuePrimitive,
} from '../primitives/select';

import {
  collectItems,
  SEARCH_ABOVE,
  SearchableContent,
  SearchableContext,
  SearchableItem,
  SearchableRoot,
  SearchableTrigger,
  SearchableValue,
} from './searchable-select';

export type SelectProps = React.ComponentProps<typeof SelectPrimitive>;
export type SelectTriggerProps = React.ComponentProps<typeof SelectTriggerPrimitive>;
export type SelectContentProps = React.ComponentProps<typeof SelectContentPrimitive>;
export type SelectItemProps = React.ComponentProps<typeof SelectItemPrimitive>;
export type SelectValueProps = React.ComponentProps<typeof SelectValuePrimitive>;
export type SelectGroupProps = React.ComponentProps<typeof SelectGroupPrimitive>;
export type SelectLabelProps = React.ComponentProps<typeof SelectLabelPrimitive>;
export type SelectSeparatorProps = React.ComponentProps<typeof SelectSeparatorPrimitive>;

export function Select(props: SelectProps) {
  const items = collectItems(props.children, SelectContent, {
    item: SelectItem,
    group: SelectGroup,
    other: [SelectLabel, SelectSeparator],
  });
  // Options that load after mount can swap one root for the other, which remounts
  // the trigger. This carries keyboard focus across that swap.
  const refocus = React.useRef(false);
  // Held here so a list opened before its options arrived stays open after the swap.
  const [ownOpen, setOwnOpen] = React.useState(props.defaultOpen ?? false);
  const shared = {
    ...props,
    open: props.open ?? ownOpen,
    onOpenChange(next: boolean) {
      setOwnOpen(next);
      props.onOpenChange?.(next);
    },
  };
  return (
    <RefocusContext.Provider value={refocus}>
      {items && items.length > SEARCH_ABOVE ? (
        <SearchableRoot {...shared} items={items} />
      ) : (
        <SelectPrimitive {...shared} />
      )}
    </RefocusContext.Provider>
  );
}

const RefocusContext = React.createContext<React.RefObject<boolean> | null>(null);

export function SelectTrigger({ ref, ...props }: SelectTriggerProps) {
  const searchable = React.useContext(SearchableContext);
  const refocus = React.useContext(RefocusContext);
  const node = React.useRef<HTMLButtonElement>(null);
  React.useImperativeHandle(ref, () => node.current!, []);
  React.useLayoutEffect(() => {
    const trigger = node.current;
    if (refocus?.current) trigger?.focus();
    if (refocus) refocus.current = false;
    return () => {
      // Runs before React removes the node, so it can still hold focus.
      if (refocus && trigger && document.activeElement === trigger) refocus.current = true;
    };
  }, [refocus]);
  if (searchable) return <SearchableTrigger {...props} ref={node} />;
  return <SelectTriggerPrimitive {...props} ref={node} />;
}

export function SelectContent(props: SelectContentProps) {
  if (React.useContext(SearchableContext)) return <SearchableContent {...props} />;
  return <SelectContentPrimitive {...props} />;
}

export function SelectItem(props: SelectItemProps) {
  if (React.useContext(SearchableContext)) return <SearchableItem {...props} />;
  return <SelectItemPrimitive {...props} />;
}

export function SelectValue({ placeholder, ...props }: SelectValueProps) {
  const { t } = useTranslation();
  const text = placeholder ?? t('form.selectPlaceholder');
  if (React.useContext(SearchableContext)) {
    return <SearchableValue placeholder={text}>{props.children}</SearchableValue>;
  }
  return <SelectValuePrimitive placeholder={text} {...props} />;
}

export function SelectGroup(props: SelectGroupProps) {
  if (React.useContext(SearchableContext)) {
    return (
      <div role="group" className="p-1">
        {props.children}
      </div>
    );
  }
  return <SelectGroupPrimitive {...props} />;
}

export function SelectLabel(props: SelectLabelProps) {
  if (React.useContext(SearchableContext)) {
    return <div className="px-1.5 py-1 text-xs text-muted-foreground">{props.children}</div>;
  }
  return <SelectLabelPrimitive {...props} />;
}

export function SelectSeparator(props: SelectSeparatorProps) {
  if (React.useContext(SearchableContext)) {
    return <div aria-hidden="true" className="-mx-1 my-1 h-px bg-border" />;
  }
  return <SelectSeparatorPrimitive {...props} />;
}
