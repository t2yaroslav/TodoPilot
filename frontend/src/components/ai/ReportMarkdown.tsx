import { Fragment, type ReactNode } from 'react';
import { Box, Table, Text, Title } from '@mantine/core';

// Render report Markdown as React nodes; model-provided HTML stays escaped.
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={i}>{part.slice(1, -1)}</em>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function cells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

export function ReportMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = i;
    if (!line.trim()) { i++; continue; }
    if (line.trim().startsWith('```')) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
      i++;
      blocks.push(<pre key={key} style={{ overflowX: 'auto' }}>{code.join('\n')}</pre>);
      continue;
    }
    const separator = i + 1 < lines.length ? cells(lines[i + 1]) : [];
    if (line.includes('|') && separator.length > 1 && separator.every((cell) => /^:?-{3,}:?$/.test(cell))) {
      const headers = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]));
      const align = (index: number): 'left' | 'center' | 'right' =>
        separator[index]?.endsWith(':') ? (separator[index].startsWith(':') ? 'center' : 'right') : 'left';
      // Preserve extra cells instead of dropping model output in imperfect tables.
      const width = Math.max(headers.length, ...rows.map((row) => row.length));
      blocks.push(
        <Box key={key} style={{ overflowX: 'auto', maxWidth: '100%' }} tabIndex={0} role="region" aria-label="Таблица отчёта">
          <Table withTableBorder withColumnBorders striped style={{ minWidth: '100%', width: 'max-content', maxWidth: 'none' }}>
            <Table.Thead><Table.Tr>{Array.from({ length: width }, (_, index) => <Table.Th key={index} style={{ textAlign: align(index), maxWidth: 320, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{inline(headers[index] || '')}</Table.Th>)}</Table.Tr></Table.Thead>
            <Table.Tbody>{rows.map((row, r) => <Table.Tr key={r}>{Array.from({ length: width }, (_, c) => <Table.Td key={c} style={{ textAlign: align(c), maxWidth: 320, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{inline(row[c] || '')}</Table.Td>)}</Table.Tr>)}</Table.Tbody>
          </Table>
        </Box>,
      );
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push(<Title key={key} order={Math.min(heading[1].length + 1, 6) as 2 | 3 | 4 | 5 | 6} mt="sm">{inline(heading[2])}</Title>);
      i++;
      continue;
    }
    const list = /^\s*(?:([-+*])|\d+[.)])\s+/.exec(line);
    if (list) {
      const ordered = !list[1];
      const items: ReactNode[] = [];
      const pattern = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-+*]\s+/;
      const start = ordered ? parseInt(line.trim(), 10) : undefined;
      while (i < lines.length && pattern.test(lines[i])) items.push(<li key={i}>{inline(lines[i++].replace(pattern, ''))}</li>);
      blocks.push(ordered ? <ol key={key} start={start}>{items}</ol> : <ul key={key}>{items}</ul>);
      continue;
    }
    blocks.push(<Text key={key} size="sm" style={{ whiteSpace: 'pre-wrap' }}>{inline(line)}</Text>);
    i++;
  }
  return <Box style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{blocks}</Box>;
}
