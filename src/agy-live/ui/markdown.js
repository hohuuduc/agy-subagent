(function initMarkdown(globalScope) {
  'use strict';

  /**
   * Splits a single line of text into inline formatting tokens (code, bold, italic, link, text).
   */
  function parseInlineTokens(text) {
    const tokens = [];
    const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[([^\]]+)\]\(([^)\s]+)\))/g;
    let cursor = 0;
    let match;

    while ((match = pattern.exec(text)) !== null) {
      if (match.index > cursor) {
        tokens.push({ type: 'text', value: text.slice(cursor, match.index) });
      }

      const full = match[0];
      if (full.startsWith('`')) {
        tokens.push({ type: 'code', value: full.slice(1, -1) });
      } else if (full.startsWith('**')) {
        tokens.push({ type: 'strong', value: full.slice(2, -2) });
      } else if (full.startsWith('*')) {
        tokens.push({ type: 'em', value: full.slice(1, -1) });
      } else {
        tokens.push({ type: 'link', label: match[2], href: match[3] });
      }

      cursor = match.index + full.length;
    }

    if (cursor < text.length) {
      tokens.push({ type: 'text', value: text.slice(cursor) });
    }

    return tokens;
  }

  function isTableSeparator(line) {
    return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith('|')) {
      trimmed = trimmed.slice(1);
    }
    if (trimmed.endsWith('|')) {
      trimmed = trimmed.slice(0, -1);
    }
    return trimmed.split('|').map((cell) => cell.trim());
  }

  /**
   * Parses Markdown text (including partial mid-stream blocks) into structured block AST nodes.
   */
  function parseMarkdownBlocks(input) {
    const normalized = String(input || '').replace(/\r\n?/g, '\n');
    const lines = normalized.split('\n');
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Fenced code block (gracefully handles unclosed fences while streaming).
      const fenceMatch = line.match(/^\s*```([a-zA-Z0-9_+#.-]*)\s*$/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || '';
        const codeLines = [];
        let closed = false;
        i += 1;
        while (i < lines.length) {
          if (/^\s*```\s*$/.test(lines[i])) {
            closed = true;
            i += 1;
            break;
          }
          codeLines.push(lines[i]);
          i += 1;
        }
        blocks.push({ type: 'code', lang, content: codeLines.join('\n'), closed });
        continue;
      }

      // ATX heading (# to ####).
      const headingMatch = line.match(/^\s*(#{1,4})\s+(.+?)\s*#*\s*$/);
      if (headingMatch) {
        blocks.push({
          type: 'heading',
          level: headingMatch[1].length,
          text: headingMatch[2],
        });
        i += 1;
        continue;
      }

      // Horizontal rule.
      if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
        blocks.push({ type: 'hr' });
        i += 1;
        continue;
      }

      // Pipe table (header row + separator row + body rows).
      if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headers = splitTableRow(line);
        const rows = [];
        i += 2;
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        blocks.push({ type: 'table', headers, rows });
        continue;
      }

      // Blockquote.
      if (/^\s*>\s?/.test(line)) {
        const quoteLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i += 1;
        }
        blocks.push({ type: 'blockquote', text: quoteLines.join('\n') });
        continue;
      }

      // Unordered list.
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i += 1;
        }
        blocks.push({ type: 'list', ordered: false, items });
        continue;
      }

      // Ordered list.
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i += 1;
        }
        blocks.push({ type: 'list', ordered: true, items });
        continue;
      }

      // Paragraph until next blank line or block boundary.
      const paraLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        if (
          !cur.trim() ||
          /^\s*```/.test(cur) ||
          /^\s*#{1,4}\s+/.test(cur) ||
          /^\s*[-*+]\s+/.test(cur) ||
          /^\s*\d+[.)]\s+/.test(cur) ||
          /^\s*>\s?/.test(cur) ||
          /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(cur) ||
          (cur.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(cur);
        i += 1;
      }

      if (paraLines.length > 0) {
        blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
      } else {
        i += 1;
      }
    }

    return blocks;
  }

  /**
   * Appends inline formatted nodes into a target DOM element without using innerHTML.
   */
  function appendInlineNodes(doc, parent, text) {
    const lines = String(text || '').split('\n');
    lines.forEach((line, lineIndex) => {
      if (lineIndex > 0) {
        parent.append(doc.createElement('br'));
      }
      const tokens = parseInlineTokens(line);
      for (const token of tokens) {
        if (token.type === 'text') {
          parent.append(doc.createTextNode(token.value));
        } else if (token.type === 'code') {
          const code = doc.createElement('code');
          code.className = 'md-inline-code';
          code.textContent = token.value;
          parent.append(code);
        } else if (token.type === 'strong') {
          const strong = doc.createElement('strong');
          strong.textContent = token.value;
          parent.append(strong);
        } else if (token.type === 'em') {
          const em = doc.createElement('em');
          em.textContent = token.value;
          parent.append(em);
        } else if (token.type === 'link') {
          const span = doc.createElement('span');
          span.className = 'md-link';
          span.textContent = token.label;
          span.title = token.href;
          parent.append(span);
        }
      }
    });
  }

  /**
   * Renders Markdown text safely into a container element, with optional streaming caret.
   */
  function renderMarkdown(container, text, options = {}) {
    const doc = container.ownerDocument;
    const blocks = parseMarkdownBlocks(text);
    const fragment = doc.createDocumentFragment();
    let lastTextTarget = null;

    for (const block of blocks) {
      if (block.type === 'heading') {
        const tag = `h${Math.min(Math.max(block.level + 1, 2), 5)}`;
        const heading = doc.createElement(tag);
        heading.className = `md-h md-h${block.level}`;
        appendInlineNodes(doc, heading, block.text);
        fragment.append(heading);
        lastTextTarget = heading;
      } else if (block.type === 'paragraph') {
        const p = doc.createElement('p');
        p.className = 'md-p';
        appendInlineNodes(doc, p, block.text);
        fragment.append(p);
        lastTextTarget = p;
      } else if (block.type === 'code') {
        const wrapper = doc.createElement('div');
        wrapper.className = 'md-code-block';
        if (block.lang) {
          const head = doc.createElement('div');
          head.className = 'md-code-lang';
          head.textContent = block.lang;
          wrapper.append(head);
        }
        const pre = doc.createElement('pre');
        const code = doc.createElement('code');
        code.textContent = block.content;
        pre.append(code);
        wrapper.append(pre);
        fragment.append(wrapper);
        lastTextTarget = code;
      } else if (block.type === 'list') {
        const list = doc.createElement(block.ordered ? 'ol' : 'ul');
        list.className = 'md-list';
        for (const itemText of block.items) {
          const li = doc.createElement('li');
          appendInlineNodes(doc, li, itemText);
          list.append(li);
          lastTextTarget = li;
        }
        fragment.append(list);
      } else if (block.type === 'blockquote') {
        const quote = doc.createElement('blockquote');
        quote.className = 'md-quote';
        appendInlineNodes(doc, quote, block.text);
        fragment.append(quote);
        lastTextTarget = quote;
      } else if (block.type === 'hr') {
        const hr = doc.createElement('hr');
        hr.className = 'md-hr';
        fragment.append(hr);
        lastTextTarget = null;
      } else if (block.type === 'table') {
        const wrap = doc.createElement('div');
        wrap.className = 'md-table-wrap';
        const table = doc.createElement('table');
        table.className = 'md-table';

        const thead = doc.createElement('thead');
        const headRow = doc.createElement('tr');
        for (const cell of block.headers) {
          const th = doc.createElement('th');
          appendInlineNodes(doc, th, cell);
          headRow.append(th);
        }
        thead.append(headRow);
        table.append(thead);

        if (block.rows.length > 0) {
          const tbody = doc.createElement('tbody');
          for (const row of block.rows) {
            const tr = doc.createElement('tr');
            for (let c = 0; c < block.headers.length; c += 1) {
              const td = doc.createElement('td');
              appendInlineNodes(doc, td, row[c] || '');
              tr.append(td);
            }
            tbody.append(tr);
          }
          table.append(tbody);
        }

        wrap.append(table);
        fragment.append(wrap);
        lastTextTarget = null;
      }
    }

    if (options.streaming) {
      const caret = doc.createElement('span');
      caret.className = 'stream-caret';
      caret.setAttribute('aria-hidden', 'true');
      if (lastTextTarget) {
        lastTextTarget.append(caret);
      } else {
        fragment.append(caret);
      }
    }

    container.replaceChildren(fragment);
  }

  const api = {
    parseInlineTokens,
    parseMarkdownBlocks,
    renderMarkdown,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    globalScope.AgyMarkdown = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
