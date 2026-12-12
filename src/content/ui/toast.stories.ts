import type { Meta, StoryObj } from '@storybook/html-vite';
import { createToaster } from './toast.ts';

type Args = { hiddenCount: number };

const meta: Meta<Args> = {
  title: 'Content/Toast',
  tags: ['autodocs'],
  argTypes: { hiddenCount: { control: { type: 'number', min: 1, max: 99 } } },
  args: { hiddenCount: 1 },
  render: ({ hiddenCount }) => {
    const doc = document.implementation.createHTMLDocument('toast');
    const toaster = createToaster(doc, { windowMs: 1_000, visibleMs: 1_000, setTimer: () => 0, clearTimer: () => {} });
    for (let i = 0; i < hiddenCount; i++) {
      toaster.notifyHidden();
    }
    const viewport = document.createElement('div');
    viewport.style.cssText = 'position: relative; height: 120px; transform: translateZ(0)';
    const host = doc.querySelector('[data-purefeed-ui]');
    if (host) {
      viewport.append(host);
    }
    return viewport;
  },
};

export default meta;
type Story = StoryObj<Args>;

export const OneDuplicate: Story = {};

export const SeveralDuplicates: Story = { args: { hiddenCount: 7 } };
