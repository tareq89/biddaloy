import { render as rtlRender, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider, i18n, whenReady } from '../i18n';

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from './select';

function ClassPicker() {
  return (
    <Select defaultValue="six">
      <SelectTrigger aria-label="Class">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="six">Six</SelectItem>
        <SelectItem value="seven">Seven</SelectItem>
        <SelectItem value="eight">Eight</SelectItem>
      </SelectContent>
    </Select>
  );
}

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: I18nProvider });

beforeEach(async () => {
  await whenReady(i18n);
  await i18n.changeLanguage('en');
});

describe('Select', () => {
  it('renders the default value on the trigger and is axe clean closed', async () => {
    const { container } = render(<ClassPicker />);
    expect(screen.getByRole('combobox', { name: 'Class' }).textContent).toBe('Six');
    await expect(container).toHaveNoViolations();
  });

  it('opens on click and selecting an option updates the trigger', async () => {
    const user = userEvent.setup();
    render(<ClassPicker />);
    await user.click(screen.getByRole('combobox', { name: 'Class' }));
    await user.click(await screen.findByRole('option', { name: 'Seven' }));
    expect(screen.getByRole('combobox', { name: 'Class' }).textContent).toBe('Seven');
  });

  it('opens with the keyboard (Enter) and is navigable with arrow keys', async () => {
    const user = userEvent.setup();
    render(<ClassPicker />);
    const trigger = screen.getByRole('combobox', { name: 'Class' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toBeTruthy();

    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('combobox', { name: 'Class' }).textContent).toBe('Seven');
  });

  it('shows a placeholder when nothing is selected, and supports grouped/labelled/separated options', async () => {
    const user = userEvent.setup();
    render(
      <Select>
        <SelectTrigger aria-label="Class">
          <SelectValue placeholder="Select a class" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Lower</SelectLabel>
            <SelectItem value="six">Six</SelectItem>
          </SelectGroup>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>Upper</SelectLabel>
            <SelectItem value="seven">Seven</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>,
    );
    expect(screen.getByRole('combobox', { name: 'Class' }).textContent).toBe('Select a class');

    await user.click(screen.getByRole('combobox', { name: 'Class' }));
    expect(await screen.findByText('Upper')).toBeTruthy();
    await user.click(screen.getByRole('option', { name: 'Seven' }));
    expect(screen.getByRole('combobox', { name: 'Class' }).textContent).toBe('Seven');
  });

  describe('empty trigger', () => {
    afterEach(async () => {
      await i18n.changeLanguage('en');
    });

    function Empty({ placeholder, className }: { placeholder?: string; className?: string }) {
      return (
        <Select>
          <SelectTrigger aria-label="Class" className={className}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="six">Six</SelectItem>
          </SelectContent>
        </Select>
      );
    }

    it('shows the translated default placeholder and is full width', async () => {
      render(<Empty />);
      const trigger = await screen.findByRole('combobox', { name: 'Class' });
      expect(await within(trigger).findByText('Select')).toBeTruthy();
      expect(trigger.className).toMatch(/(^| )w-full( |$)/);
      expect(trigger.hasAttribute('data-placeholder')).toBe(true);
      await i18n.changeLanguage('bn');
      expect(await screen.findByText('বাছুন')).toBeTruthy();
    });

    it('lets a caller placeholder and width win', () => {
      render(<Empty placeholder="Pick one" className="w-48" />);
      const trigger = screen.getByRole('combobox', { name: 'Class' });
      expect(trigger.textContent).toBe('Pick one');
      expect(trigger.hasAttribute('data-placeholder')).toBe(true);
      expect(trigger.className).toContain('w-48');
      expect(trigger.className).not.toMatch(/(^| )w-full( |$)/);
    });
  });
});

describe('Select with more than five options', () => {
  const NAMES = ['One', 'Two', 'Three', 'Four', 'Five', 'Six ৬'];

  function Long({
    count = 6,
    onValueChange = () => {},
  }: {
    count?: number;
    onValueChange?: (value: string) => void;
  }) {
    return (
      <Select defaultValue="Two" onValueChange={onValueChange}>
        <SelectTrigger aria-label="Class">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {NAMES.slice(0, count).map((name) => (
            <SelectItem key={name} value={name} disabled={name === 'Three'}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  const open = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole('combobox', { name: 'Class' }));

  it('has no search box at five options', async () => {
    const user = userEvent.setup();
    render(<Long count={5} />);
    await open(user);
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('filters by typing, matching Latin digits against Bangla ones', async () => {
    const user = userEvent.setup();
    render(<Long />);
    await open(user);
    await user.type(screen.getByRole('searchbox'), '6');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Six ৬']);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('combobox', { name: 'Class' }).textContent).toBe('Six ৬');
  });

  it('skips disabled options with the keyboard and reports only real changes', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Long onValueChange={onValueChange} />);
    screen.getByRole('combobox', { name: 'Class' }).focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');
    expect(onValueChange).not.toHaveBeenCalled();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('Four');
  });

  it('starts on the default value when rendered already open', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Select defaultOpen defaultValue="v3" onValueChange={onValueChange}>
        <SelectTrigger aria-label="Class">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: 8 }, (_, i) => (
            <SelectItem key={i} value={`v${i}`}>{`Item ${i}`}</SelectItem>
          ))}
        </SelectContent>
      </Select>,
    );
    screen.getByRole('searchbox').focus();
    await user.keyboard('{Enter}');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Class' }).textContent).toBe('Item 3');
  });

  it('is axe clean open', async () => {
    const user = userEvent.setup();
    render(<Long />);
    await open(user);
    await expect(document.body).toHaveNoViolations();
  });

  it('keeps keyboard focus when options arrive and make it searchable', () => {
    const list = (count: number) => (
      <Select>
        <SelectTrigger aria-label="Late">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: count }, (_, i) => (
            <SelectItem key={i} value={`v${i}`}>
              {`Item ${i}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
    const view = rtlRender(<I18nProvider i18n={i18n}>{list(0)}</I18nProvider>);
    screen.getByRole('combobox', { name: 'Late' }).focus();
    view.rerender(<I18nProvider i18n={i18n}>{list(8)}</I18nProvider>);
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Late' }));
  });

  it('stays open when options arrive after it was opened', async () => {
    const user = userEvent.setup();
    const list = (count: number) => (
      <Select>
        <SelectTrigger aria-label="Late">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: count }, (_, i) => (
            <SelectItem key={i} value={`v${i}`}>
              {`Item ${i}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
    const view = rtlRender(<I18nProvider i18n={i18n}>{list(1)}</I18nProvider>);
    screen.getByRole('combobox', { name: 'Late' }).focus();
    await user.keyboard('{Enter}');
    view.rerender(<I18nProvider i18n={i18n}>{list(8)}</I18nProvider>);
    expect(await screen.findByRole('searchbox')).toBeTruthy();
    expect(screen.getAllByRole('option')).toHaveLength(8);
  });
});
