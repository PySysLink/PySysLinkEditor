import { expect, test } from 'vitest';
import { getNewTag } from '../../shared/GotoFrom';
import { block, diagram } from '../support/diagram';

const routing = (blockType: string, tag: string) => ({
    ...block(`${blockType}-${tag}`, 0, 0), blockLibrary: 'routing_library', blockType, properties: { Tag: { type: 'string', value: tag } },
});
const newTag = (type: string, ...blocks: ReturnType<typeof routing>[]) => getNewTag(diagram(blocks, []), type);

test('a new goto has a tag that is not used', () => {
    expect([newTag('goto'), newTag('goto', routing('goto', 'S1'), routing('goto', 'S3')), getNewTag(undefined, 'goto')]).toEqual(['S1', 'S2', 'S1']);
});

test('a new from has the tag of the last goto without one', () => {
    const [a, b, c] = ['a', 'b', 'c'].map(tag => routing('goto', tag));
    expect(newTag('from', a, b, c, routing('from', 'c'))).toBe('b');
    expect(newTag('from', a, b, routing('from', 'a'), routing('from', 'b'))).toBe('b');
    expect(newTag('from')).toBeUndefined();
});
