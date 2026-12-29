/**
 * CH-63 回归：antd Spin fullscreen 不渲染 children。
 * 若把页面内容包进 <Spin fullscreen>，页面会整块空白（仅顶栏可见）。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Spin } from 'antd';
import { describe, expect, it } from 'vitest';

describe('CH-63 导入遮罩不得吞掉页面内容', () => {
  it('fullscreen 模式忽略 children，必须作为兄弟节点渲染', () => {
    const wrapped = renderToStaticMarkup(
      createElement(Spin, { fullscreen: true, spinning: false }, createElement('div', null, 'PAGE_CONTENT')),
    );
    expect(wrapped).not.toContain('PAGE_CONTENT');

    const sibling = renderToStaticMarkup(
      createElement(
        'div',
        null,
        createElement(Spin, { fullscreen: true, spinning: false }),
        createElement('div', null, 'PAGE_CONTENT'),
      ),
    );
    expect(sibling).toContain('PAGE_CONTENT');
  });
});
