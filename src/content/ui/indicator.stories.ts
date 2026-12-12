import type { Meta, StoryObj } from '@storybook/html-vite';
import { fn } from 'storybook/test';
import '../content.css';
import { hidePost } from '../hider.ts';
import { createIndicator, type IndicatorActions, type IndicatorData } from './indicator.ts';

type Args = IndicatorData & IndicatorActions & { width: number };

const NOW = Date.UTC(2026, 10, 17, 12);
const HOUR_MS = 3_600_000;

const meta: Meta<Args> = {
  title: 'Content/Indicator',
  tags: ['autodocs'],
  argTypes: {
    matchClass: { control: 'inline-radio', options: ['exact', 'near'] },
    platform: { control: 'inline-radio', options: ['reddit', 'wykop', 'x'] },
    width: { control: { type: 'range', min: 280, max: 720, step: 10 } },
  },
  args: {
    matchClass: 'exact',
    platform: 'reddit',
    firstSeenAt: NOW - 3 * HOUR_MS,
    permalink: 'https://www.reddit.com/r/aww/comments/1pfgate/',
    authorLabel: 'u/catlover',
    nowMs: NOW,
    width: 600,
    onShow: fn(),
    onAlwaysShowPost: fn(),
    onAlwaysShowAuthor: fn(),
  },
  render: ({ width, onShow, onAlwaysShowPost, onAlwaysShowAuthor, ...data }) => {
    const column = document.createElement('div');
    column.style.width = `${width}px`;
    column.append(createIndicator(document, data, { onShow, onAlwaysShowPost, onAlwaysShowAuthor }));
    return column;
  },
};

export default meta;
type Story = StoryObj<Args>;

export const ExactWithAuthor: Story = {};

export const SimilarWithoutAuthor: Story = {
  args: {
    matchClass: 'near',
    platform: 'wykop',
    permalink: 'https://wykop.pl/wpis/12345678',
    authorLabel: null,
    firstSeenAt: NOW - 2 * 24 * HOUR_MS,
  },
};

export const NarrowColumnLongAuthor: Story = {
  args: {
    platform: 'x',
    permalink: 'https://x.com/nasa/status/123',
    authorLabel: '@averyveryverylonghandle',
    width: 340,
    firstSeenAt: NOW - 20_000,
  },
};

export const InFeed: Story = {
  render: ({ width, onShow, onAlwaysShowPost, onAlwaysShowAuthor, ...data }) => {
    const feed = document.createElement('div');
    feed.style.width = `${width}px`;
    const posts = ['First post', 'Repost of a seen meme', 'Third post'].map((title) => {
      const post = document.createElement('article');
      post.style.cssText = 'margin: 4px 0; padding: 12px; border: 1px solid #d0d4d9; border-radius: 6px';
      post.textContent = title;
      return post;
    });
    feed.append(...posts);
    hidePost(posts[1], createIndicator(document, data, { onShow, onAlwaysShowPost, onAlwaysShowAuthor }));
    return feed;
  },
};
