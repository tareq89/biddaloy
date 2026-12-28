/**
 * The one click-to-select list of the period picker: fixed height, scrolls,
 * optional filter box. A row is a toggle button; a disabled row says why.
 */
import { Input, Label } from '@biddaloy/ui/components';
import { CheckIcon } from 'lucide-react';
import * as React from 'react';

export interface Option {
  id: string;
  label: string;
  /** Tinted background, for this subject's teachers. */
  highlighted?: boolean;
  disabled?: boolean;
  /** Why it is disabled, or a warning on a row that can still be picked. */
  note?: string | undefined;
  noteLink?: { href: string; label: string } | undefined;
}

export interface OptionListProps {
  id: string;
  label: string;
  help?: React.ReactNode;
  options: Option[];
  selected: string[];
  onToggle: (id: string) => void;
  empty: string;
  /** Present = a filter box above a fixed-height scrolling list. */
  filter?: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    inputRef?: React.Ref<HTMLInputElement>;
  };
}

export function OptionList({
  id,
  label,
  help,
  options,
  selected,
  onToggle,
  empty,
  filter,
}: OptionListProps) {
  return (
    <div className="flex flex-col gap-1">
      <span className="inline-flex items-center gap-1">
        <Label id={`${id}-label`} htmlFor={filter ? `${id}-filter` : undefined}>
          {label}
        </Label>
        {help}
      </span>
      {filter && (
        <Input
          id={`${id}-filter`}
          ref={filter.inputRef}
          value={filter.value}
          onChange={(event) => filter.onChange(event.target.value)}
          placeholder={filter.placeholder}
        />
      )}
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        className={`rounded-md border border-border-functional p-1 ${filter ? 'h-48 overflow-y-auto' : ''}`}
      >
        <ul>
          {options.map((option) => {
            const pressed = selected.includes(option.id);
            const noteId = option.note ? `${id}-${option.id}-note` : undefined;
            return (
              <li key={option.id}>
                <button
                  type="button"
                  disabled={option.disabled}
                  aria-pressed={pressed}
                  aria-describedby={noteId}
                  onClick={() => onToggle(option.id)}
                  className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-3 text-start disabled:text-text-secondary disabled:opacity-60 md:min-h-8 ${
                    pressed
                      ? 'bg-secondary font-semibold text-secondary-foreground'
                      : option.highlighted
                        ? 'bg-muted'
                        : ''
                  }`}
                >
                  {option.label}
                  {pressed && <CheckIcon className="size-4 shrink-0" aria-hidden="true" />}
                </button>
                {option.note && (
                  <p id={noteId} className="px-3 pb-1 text-caption text-text-secondary">
                    {option.note}
                    {option.noteLink && (
                      <>
                        {' '}
                        <a
                          href={option.noteLink.href}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary underline"
                        >
                          {option.noteLink.label}
                        </a>
                      </>
                    )}
                  </p>
                )}
              </li>
            );
          })}
          {options.length === 0 && <li className="px-3 py-2 text-text-secondary">{empty}</li>}
        </ul>
      </div>
    </div>
  );
}
