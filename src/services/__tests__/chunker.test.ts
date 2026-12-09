import { describe, expect, it } from 'vitest';
import { chunkPlainTextSection, composeSectionCfi, estimateTokenCount, findBreakPoint, type ChunkingParams } from '@/services/chunker';

const base: ChunkingParams = { chunkSize: 24, chunkOverlap: 4, parentChunkSize: 54, parentMode: 'paragraph' };
const run = (parentMode: ChunkingParams['parentMode']) => chunkPlainTextSection({ text: '第一段包含中文句子。\n\nSecond paragraph has English words. Another sentence!\n\n第三段继续补充内容，便于测试。', sectionIndex: 2, chapterTitle: '章节', bookHash: 'book', startPositionIndex: 7, options: { ...base, parentMode } });

describe('chunker helpers', () => {
  it('estimates mixed-language token counts and composes Readest section CFIs', () => {
    expect(estimateTokenCount('')).toBe(0);
    expect(estimateTokenCount('中文阅读')).toBe(4);
    expect(estimateTokenCount('hello world')).toBeGreaterThan(1);
    expect(composeSectionCfi('epubcfi(/4/2,/1:0,/1:4)', 2)).toBe('epubcfi(/6/6!/4/2,/1:0,/1:4)');
  });

  it('chooses paragraph, newline, sentence, clause, then whitespace boundaries', () => {
    expect(findBreakPoint('a'.repeat(8) + '\n\n' + 'b'.repeat(30), 20, 20)).toBe(10);
    expect(findBreakPoint('前文。 后续内容'.padEnd(40, 'x'), 14, 20)).toBe(4);
    expect(findBreakPoint('甲，乙'.padEnd(40, 'x'), 10, 20)).toBe(2);
  });

  it('builds parent-child mappings for all supported modes with ordered positions', () => {
    for (const mode of ['paragraph', 'full_doc', 'none'] as const) {
      const result = run(mode);
      expect(result.chunks.length).toBeGreaterThan(0);
      expect(result.segments.length).toBeGreaterThan(0);
      expect(result.chunks.every((chunk) => result.segments.some((segment) => segment.id === chunk.segmentId))).toBe(true);
      expect(result.chunks.map((chunk) => chunk.positionIndex)).toEqual([...result.chunks.map((chunk) => chunk.positionIndex)].sort((a, b) => a - b));
      expect(result.chunks[0]?.positionIndex).toBe(7);
      expect(result.nextPositionIndex).toBeGreaterThan(result.chunks.at(-1)!.positionIndex);
      expect(result.chunks.every((chunk) => chunk.startCfi === 'epubcfi(/6/6!)')).toBe(true);
    }
    expect(run('none').segments).toHaveLength(run('none').chunks.length);
    expect(run('full_doc').segments).toHaveLength(1);
  });
});
