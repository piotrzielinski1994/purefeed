import { describe, expect, it } from 'vitest';
import { findPosts, siteFor } from './sites.ts';

const dom = (html: string): HTMLElement => {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};
const ids = (site: Parameters<typeof findPosts>[0], html: string) => findPosts(site, dom(html)).map((p) => [p.id, p.el.tagName]);

describe('siteFor', () => {
  it('maps supported hosts and ignores others', () => {
    expect([siteFor('www.reddit.com'), siteFor('wykop.pl'), siteFor('x.com'), siteFor('old.reddit.com')]).toEqual([
      'reddit',
      'wykop',
      'x',
      null,
    ]);
  });
});

describe('findPosts', () => {
  it('reddit: post id from shreddit-post, outline on wrapping article', () => {
    const html =
      '<article data-post-id="t3_a"><shreddit-post id="t3_a"></shreddit-post></article><shreddit-post id="t3_b"></shreddit-post><article slot="content"></article>';
    expect(ids('reddit', html)).toEqual([
      ['t3_a', 'ARTICLE'],
      ['t3_b', 'SHREDDIT-POST'],
    ]);
  });

  it('wykop: links, home entries and top-level microblog threads, not comment threads', () => {
    const html = `
      <section id="link-8067415" class="link-block"><a href="/link/8067415/x">t</a></section>
      <section id="comment-88589481" class="entry"><a href="/wpis/88589481/x">t</a></section>
      <section id="thread-88592887" class="thread"><a href="/wpis/88592887/wpis">t</a>
        <section class="comments"><section id="thread-302061287" class="thread"><a href="/wpis/88592887/komentarz/302061287">c</a></section></section>
      </section>`;
    expect(ids('wykop', html).map(([id]) => id)).toEqual(['link-8067415', 'entry-88589481', 'entry-88592887']);
  });

  it('x: status id from the time link, else first status link; skips photo-only and id-less articles', () => {
    const html = `
      <article><a href="/someone">u</a><a href="/NASA/status/111/photo/1">p</a><a href="/NASA/status/111"><time></time></a></article>
      <article><a href="/NASA/status/222">t</a></article>
      <article><a href="/NASA">no status</a></article>`;
    expect(ids('x', html).map(([id]) => id)).toEqual(['111', '222']);
  });

  it('x logged-in home: status id from the -time link, quoted tweet and ads are not posts', () => {
    const html = `
      <article role="none"><a href="/other/status/999">context</a><a id="_r_8_-time" href="/me/status/111">1h</a>
        <div data-slot="embedded-tweet-frame"><a href="/quoted/status/222"></a><article>quoted</article></div></article>
      <article role="none"><a href="/alibaba_cloud">Ad</a></article>`;
    expect(ids('x', html).map(([id]) => id)).toEqual(['111']);
  });
});
