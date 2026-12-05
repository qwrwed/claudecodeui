import { render as renderWithoutRouter } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Used by the sidebar tests: session rows build their links with useHref,
 * which only works inside a router. The wrapper also applies to rerender().
 * `basename` mounts the app under a path prefix, as a reverse proxy does.
 */
export function render(ui: ReactElement, { basename = '' }: { basename?: string } = {}) {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(MemoryRouter, { basename, initialEntries: [basename || '/'] }, children);
  return renderWithoutRouter(ui, { wrapper });
}
