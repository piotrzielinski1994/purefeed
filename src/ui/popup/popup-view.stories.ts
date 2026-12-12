import type { Meta, StoryObj } from '@storybook/html-vite';
import { fn } from 'storybook/test';
import { DEFAULT_SETTINGS } from '../../shared/settings.ts';
import popupCss from './popup.css?inline';
import { type PopupActions, type PopupState, renderPopup } from './popup-view.ts';

type Args = PopupActions & { state: PopupState };

const meta: Meta<Args> = {
  title: 'Popup/PopupView',
  parameters: { layout: 'fullscreen', pageCss: popupCss },
  args: { setSettings: fn(), grantAccess: fn(), openOptions: fn() },
  render: ({ state, ...actions }) => {
    const root = document.createElement('main');
    root.id = 'popup';
    root.className = 'popup';
    renderPopup(root, state, actions);
    return root;
  },
};

export default meta;
type Story = StoryObj<Args>;

const COUNTERS = { duplicatesHidden: 1284, uniqueItems: 23517 };

export const Loading: Story = { args: { state: { kind: 'loading' } } };

export const PermissionNeeded: Story = { args: { state: { kind: 'permission' } } };

export const Ready: Story = {
  args: { state: { kind: 'ready', settings: DEFAULT_SETTINGS, counters: COUNTERS, historyPersisted: true } },
};

export const Disabled: Story = {
  args: { state: { kind: 'ready', settings: { ...DEFAULT_SETTINGS, enabled: false }, counters: COUNTERS, historyPersisted: true } },
};

export const HistoryNotSaved: Story = {
  args: {
    state: {
      kind: 'ready',
      settings: { ...DEFAULT_SETTINGS, mode: 'exact', retentionDays: null },
      counters: COUNTERS,
      historyPersisted: false,
    },
  },
};

export const EmptyCounters: Story = {
  args: {
    state: {
      kind: 'ready',
      settings: { ...DEFAULT_SETTINGS, platforms: { reddit: true, wykop: false, x: true } },
      counters: { duplicatesHidden: 0, uniqueItems: 0 },
      historyPersisted: true,
    },
  },
};
