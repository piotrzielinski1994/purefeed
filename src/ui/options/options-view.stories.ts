import type { Meta, StoryObj } from '@storybook/html-vite';
import { fn } from 'storybook/test';
import { DEFAULT_SETTINGS, validateSettingsPatch } from '../../shared/settings.ts';
import type { Settings } from '../../shared/types.ts';
import { parseSourceInput } from '../../shared/whitelist.ts';
import optionsCss from './options.css?inline';
import { type OptionsActions, type OptionsState, renderOptions } from './options-view.ts';

type Args = OptionsActions & OptionsState;

const WHITELIST: OptionsState['whitelist'] = [
  { type: 'post', key: 'reddit:t3_1pfgate' },
  { type: 'source', key: 'reddit:r/aww' },
  { type: 'source', key: 'wykop:@mirko' },
  { type: 'source', key: 'x:@nasa' },
];

function rejectedPatch(patch: Partial<Settings>): OptionsState['rejected'] {
  const result = validateSettingsPatch(DEFAULT_SETTINGS, patch);
  return result.ok ? null : { field: result.field, message: result.message, patch };
}

function rejectedSource(): string | null {
  const result = parseSourceInput('reddit', 'aww');
  return result.ok ? null : result.message;
}

const meta: Meta<Args> = {
  title: 'Options/OptionsView',
  parameters: { layout: 'fullscreen', pageCss: optionsCss },
  args: {
    settings: DEFAULT_SETTINGS,
    whitelist: WHITELIST,
    rejected: null,
    whitelistError: null,
    notice: null,
    setSettings: fn(),
    addSource: fn((platform, text) => parseSourceInput(platform, text).ok),
    removeEntry: fn(),
    clearHistory: fn(),
    resetCounters: fn(),
  },
  render: ({ settings, whitelist, rejected, whitelistError, notice, ...actions }) => {
    const root = document.createElement('main');
    root.id = 'options';
    root.className = 'options';
    renderOptions(root, { settings, whitelist, rejected, whitelistError, notice }, actions);
    return root;
  },
};

export default meta;
type Story = StoryObj<Args>;

export const Defaults: Story = {};

export const ExactOnlyEmptyWhitelist: Story = {
  args: {
    settings: {
      ...DEFAULT_SETTINGS,
      mode: 'exact',
      exactThreshold: 98,
      retentionDays: null,
      contentTypes: { image: true, gif: true, video: false },
      platforms: { reddit: true, wykop: false, x: true },
      toast: false,
    },
    whitelist: [],
  },
};

export const ThresholdRejected: Story = { args: { rejected: rejectedPatch({ nearThreshold: 97 }) } };

export const WhitelistInputError: Story = { args: { whitelistError: rejectedSource() } };

export const ActionNotice: Story = { args: { notice: 'History cleared.' } };
