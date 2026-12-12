import type { Preview } from '@storybook/html-vite';

const PAGE_CSS_ID = 'story-page-css';

const preview: Preview = {
  decorators: [
    (story, { parameters }) => {
      const style =
        document.getElementById(PAGE_CSS_ID) ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: PAGE_CSS_ID }));
      style.textContent = typeof parameters.pageCss === 'string' ? parameters.pageCss : '';
      return story();
    },
  ],
};

export default preview;
