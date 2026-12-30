// The system has to be the same after moving some of its elements to a subsystem
import { describe, expect, it } from 'vitest';
import { BlockData, IdType, JsonData, Rotation } from '../../shared/JsonTypes';
import { LinkJson } from '../../shared/Link';
import { getPortPosition } from '../../shared/JsonManager';
import { ElementFactory, createSubsystemFromElements, spread } from '../../shared/SubsystemCreation';
import { BlockOptions, at, block, diagram, from, h, link, note, subsystem, to, v } from '../support/diagram';
import { linkProblems } from '../support/geometry';

let count = 0;
function create(type: string, library: string, x: number, y: number, properties: Record<string, unknown>, options: BlockOptions = {}): BlockData {
    const ports = { inputs: ['output_port', 'goto'].includes(type) ? 1 : 0, outputs: ['input_port', 'from'].includes(type) ? 1 : 0 };
    const id = `${type}${count++}`;
    return {
        ...block(id, x, y, { ...ports, ...options }), blockLibrary: library, blockType: type,
        properties: Object.fromEntries(Object.entries(properties).map(([name, value]) => [name, { type: 'string', value }]))
    };
}
const port = (type: string, x = 0, y = 0, index = 0) => create(type, 'subsystems_library', x, y, { PortIndex: index }, { width: 140, height: 60 });
const tag = (type: string, x: number, y: number, value: string) => create(type, 'routing_library', x, y, { Tag: value }, { width: 100, height: 40 });
const factory: ElementFactory = {
    createSubsystem: () => {
        const result = subsystem(`new${count++}`, 0, 0, { inputs: 0, outputs: 0 });
        Object.assign(result.subsystemRenderInformation!, { default_width: 220, default_height: 120, max_height: 260, width: undefined, height: undefined });
        return result;
    },
    createBlock: type => type.endsWith('port') ? port(type) : tag(type, 0, 0, ''),
};

/** What the toolkit gives to the engine: the connections between the blocks, without subsystems, tags or ports */
function flatten(json: JsonData): string[] {
    const sources = new Map<string, string>(); // From an input to the output that it has
    const inputs: string[] = [];
    const visit = (system: JsonData, tagScope: string, parent?: string) => {
        for (const item of system.links ?? []) {
            Object.values(item.targetNodes).forEach(target => {
                const input = `${target.targetId}:in${target.port}`;
                expect(sources.has(input) && target.targetId !== 'undefined', 'an input has only one link').toBe(false);
                sources.set(input, `${item.sourceId}:out${item.sourcePort}`);
            });
        }
        for (const { id, blockType, blockLibrary, properties, inputPorts } of system.blocks ?? []) {
            const index = properties.PortIndex?.value;
            const wire = `tag ${tagScope} ${properties.Tag?.value}`;
            if (blockType === 'goto') {
                expect(sources.has(wire), 'a tag has only one goto').toBe(false);
                sources.set(wire, `${id}:in0`);
            } else if (blockType === 'from') {
                sources.set(`${id}:out0`, wire);
            } else if (blockType === 'input_port' && parent) {
                sources.set(`${id}:out0`, `${parent}:in${index}`);
            } else if (blockType === 'output_port' && parent) {
                sources.set(`${parent}:out${index}`, `${id}:in0`);
            } else if (blockLibrary === 'test' || !parent) {
                inputs.push(...Array.from({ length: inputPorts }, (_, i) => `${id}:in${i}`));
            }
        }
        system.subsystems?.forEach(child => visit(child.jsonData, child.id, child.id));
    };
    visit(json, 'root');
    return inputs.flatMap(input => {
        let source = sources.get(input);
        const visited = new Set<string>();
        // A from can be connected to its own goto, and then there is no source
        while (source && sources.has(source) && !visited.has(source)) {
            visited.add(source);
            source = sources.get(source);
        }
        return source && !visited.has(source) && !source.startsWith('undefined') ? [`${source} > ${input}`] : [];
    }).sort();
}

function move(json: JsonData, ids: IdType[], linkIds: IdType[] = []) {
    const original = structuredClone(json);
    const result = createSubsystemFromElements(json, ids, linkIds, factory)!;
    expect(json, 'the original does not change').toEqual(original);
    const created = result.json.subsystems!.find(({ id }) => id === result.subsystemId)!;
    expect(linkProblems(result.json)).toEqual([]);
    expect(linkProblems(created.jsonData)).toEqual([]);
    expect(flatten(result.json)).toEqual(flatten(json));
    return { json: result.json, created, inner: created.jsonData };
}

const chain = () => diagram(['A', 'B', 'C', 'D'].map((id, i) => block(id, i * 150, 100)), [
    link('L', from('A'), h(130, to('B'))), link('M', from('B'), h(130, to('C'))), link('N', from('C'), h(130, to('D'))),
]);
const portsOf = (json: JsonData) => json.blocks!.filter(({ blockType }) => blockType.endsWith('port'))
    .map(({ blockType, label, properties }) => [blockType, properties.PortIndex.value, label]);

describe('a subsystem from some blocks', () => {
    it('has the blocks and the links between them, and a port for each link that crosses its border', () => {
        const { json, created, inner } = move(chain(), ['B', 'C']);
        expect(json.blocks!.map(({ id }) => id)).toEqual(['A', 'D']);
        expect([created.inputPorts, created.outputPorts]).toEqual([1, 1]);
        expect(created.subsystemRenderInformation).toMatchObject({ input_port_labels: ['A'], output_port_labels: ['C'] });
        expect(portsOf(inner)).toEqual([['input_port', 0, 'A'], ['output_port', 0, 'C']]);
        // The link between them does not change, and the others keep their id
        expect(inner.links!.find(({ id }) => id === 'M')).toEqual(chain().links![1]);
        expect(json.links!.map(({ id }) => id).sort()).toEqual(['L', 'N']);
        // Everything was in a line, and it still is
        for (const item of [...json.links!, ...inner.links!]) {
            expect(item.segmentNode).toMatchObject({ orientation: 'Horizontal', xOrY: 130, children: [] });
        }
        expect(inner.blocks!.slice(0, 2)).toEqual(chain().blocks!.slice(1, 3));
    });

    it('needs only one port for a link with several targets on the other side', () => {
        const json = diagram([block('S', 0, 200), ...[0, 1, 2, 3].map(i => block(`T${i}`, 300, i * 120))], [
            link('L', from('S'), h(230, v(200, v(200, h(30, to('T0'))), h(150, to('T1'))), h(230, v(230, h(270, to('T2')), v(230, h(390, to('T3'))))))),
        ]);
        for (const [ids, ports] of [
            [['S'], [0, 1]], [['T0', 'T1'], [1, 0]], [['S', 'T1'], [0, 1]], [['T3'], [1, 0]], [['S', 'T0', 'T1', 'T2', 'T3'], [0, 0]], [['T0', 'T3'], [1, 0]],
        ] as const) {
            const { created } = move(json, [...ids]);
            expect([created.inputPorts, created.outputPorts]).toEqual(ports);
        }
    });

    it('has its ports in the order of the links', () => {
        const names = ['low', 'high', 'middle'];
        const json = diagram([...names.map((id, i) => block(id, 0, [300, 0, 150][i])), block('B', 300, 140, { inputs: 3 })], names.map((id, i) =>
            link(id, from(id), h([330, 30, 180][i], v(200, h([190, 150, 170][i], from('B', [2, 0, 1][i])))))
        ));
        const { created } = move(json, ['B']);
        expect(created.subsystemRenderInformation!.input_port_labels).toEqual(['high', 'middle', 'low']);
    });

    it('goes backwards if all its blocks do it', () => {
        const json = diagram([
            block('A', 400, 0), block('B', 400, 100), block('F', 200, 40, { rotation: 180, inputs: 2, outputs: 2 }), block('C', 0, 0), block('D', 0, 100),
        ], [
            link('L', from('A'), h(30, v(500, h(60, to('F', 1))))), link('M', from('B'), h(130, v(480, h(80, to('F', 0))))),
            link('N', from('F', 1), h(60, v(-50, h(30, to('C'))))), link('O', from('F', 0), h(80, v(-40, h(130, to('D'))))),
        ]);
        const { created, inner } = move(json, ['F']);
        expect(created.rotation).toBe(180);
        expect(created.subsystemRenderInformation).toMatchObject({ input_port_labels: ['B', 'A'], output_port_labels: ['F 1', 'F 2'] });
        const positions = Object.fromEntries(inner.blocks!.map(({ label, x, y, rotation }) => [label, { x, y, rotation }]));
        expect(Object.values(positions).every(({ rotation }) => rotation === 180)).toBe(true);
        expect(positions.A.x).toBeGreaterThan(positions.F.x);
        expect(positions['F 1'].x).toBeLessThan(positions.F.x);
        expect(positions.A.y).toBeLessThan(positions.B.y);
        expect(move(json, ['F', 'A']).created.rotation).toBe(0);
    });

    it('leaves the ports of the system where they are', () => {
        const json = diagram([port('input_port', 0, 100), block('A', 300, 100), port('output_port', 500, 100)], []);
        const { json: outer, inner } = move(json, json.blocks!.map(({ id }) => id));
        expect(outer.blocks!.map(({ blockType }) => blockType)).toEqual(['input_port', 'output_port']);
        expect(inner.blocks!.map(({ id }) => id)).toEqual(['A']);
        expect(createSubsystemFromElements(json, [json.blocks![0].id], [], factory)).toBeUndefined();
    });

    it('can have notes, that do not change the links', () => {
        const withNotes = (...notes: BlockData[]) => { const json = chain(); return { ...json, blocks: [...json.blocks!, ...notes] }; };
        const [around, below] = [note('around', -100, 0, 'All', { width: 800, height: 300 }), note('below', 160, 180, 'Below')];
        const getLinks = (json: JsonData) => json.links!.map(({ segmentNode, sourceX }) => [sourceX, segmentNode.orientation, segmentNode.xOrY, segmentNode.children.length]);
        const plain = move(chain(), ['B', 'C']);
        const outside = move(withNotes(around), ['B', 'C']);
        expect([outside.json, outside.inner].map(getLinks)).toEqual([plain.json, plain.inner].map(getLinks));
        expect(move(withNotes(below), ['B', 'C', 'below']).inner.blocks!.map(({ id }) => id)).toContain('below');
        // They do not have a direction
        expect(move(withNotes(below), ['below']).created.rotation).toBe(0);
        const backwards = diagram([block('F', 0, 0, { rotation: 180 }), below], []);
        expect(move(backwards, ['F', 'below']).created.rotation).toBe(180);
    });

    it('takes the loose ends of its links, and the loose links that are selected', () => {
        const json = diagram([block('A', 0, 0), block('B', 300, 0)], [
            link('fromA', from('A'), h(30, at(200, 30))), link('toB', at(220, 30), h(30, to('B'))),
            link('loose', at(0, 200), h(200, at(100, 200))), link('other', at(0, 300), h(300, at(100, 300))),
        ]);
        const { json: outer, inner } = move(json, ['A'], ['loose']);
        expect([outer, inner].map(system => system.links!.map(({ id }) => id))).toEqual([['toB', 'other'], ['fromA', 'loose']]);
    });
});

describe('the goto and from blocks', () => {
    const scene = () => {
        const [goto, from1, from2] = [tag('goto', 200, 110, 'speed'), tag('from', 0, 300, 'speed'), tag('from', 0, 400, 'speed')];
        const json = diagram([block('A', 0, 100), goto, from1, from2, block('B', 200, 290), block('C', 200, 390)], [
            link('L', from('A'), h(130, to(goto.id))), link('M', from(from1.id), h(320, to('B'))), link('N', from(from2.id), h(420, to('C'))),
        ]);
        return { json, goto: goto.id, from1: from1.id, from2: from2.id };
    };
    const tagsOf = (json: JsonData) => json.blocks!.filter(item => item.properties.Tag).map(item => `${item.blockType} ${item.properties.Tag.value}`).sort();

    it('go through a port if they are separated', () => {
        const { json, goto, from1, from2 } = scene();
        expect(flatten(json)).toEqual(['A:out0 > B:in0', 'A:out0 > C:in0']);
        for (const ids of [['A', goto], [goto], [from1], [from1, 'B'], [goto, from1, 'B'], [from1, from2, 'C'], ['A', goto, from1, from2]]) {
            const { json: outer, inner } = move(json, ids);
            const isSeparated = !(ids.includes(from1) && ids.includes(from2) && ids.includes(goto));
            const gotos = [outer, inner].flatMap(tagsOf).filter(name => name === 'goto speed');
            expect(gotos, ids.join()).toHaveLength(isSeparated ? 2 : 1);
            expect(portsOf(inner).some(([, , label]) => label === 'speed'), ids.join()).toBe(true);
        }
        const { json: outer, inner } = move(json, ['A', goto, from1, 'B']);
        expect([tagsOf(outer), tagsOf(inner)]).toEqual([['from speed', 'goto speed'], ['from speed', 'from speed', 'goto speed']]);
    });

    it('do not change if they are together', () => {
        const { json, goto, from1, from2 } = scene();
        const { created } = move(json, ['A', goto, from1, from2, 'B', 'C']);
        expect([created.inputPorts, created.outputPorts, created.jsonData.links!.length]).toEqual([0, 0, 3]);
    });
});

it('keeps the connections of any diagram, also moving blocks of a subsystem again', () => {
    let seed = 1;
    const random = (limit: number) => { seed = (seed * 48271) % 2147483647; return seed % limit; };
    for (let i = 0; i < 60; i++) {
        const allBackwards = random(6) === 0;
        const blocks: BlockData[] = Array.from({ length: 3 + random(6) }, (_, j) => block(`B${j}`, random(40) * 20, random(30) * 20, {
            rotation: allBackwards ? 180 : (random(3) === 0 ? 90 * random(4) : 0) as Rotation, inputs: 1 + random(3), outputs: 1 + random(2)
        }));
        const inner = subsystem('inner', random(40) * 20, random(30) * 20, { inputs: 2, outputs: 1 });
        blocks.push(tag('goto', random(40) * 20, random(30) * 20, 'x'), tag('from', random(40) * 20, random(30) * 20, 'x'), tag('from', random(40) * 20, random(30) * 20, 'x'));
        const elements = [...blocks, inner];
        const json = diagram(blocks, [], [inner]);
        // Each output has a tree with some free inputs, as the ones that a user would draw
        const free = elements.flatMap(({ id, inputPorts }) => Array.from({ length: inputPorts }, (_, index) => ({ id, index })));
        for (const { id, outputPorts } of elements) {
            for (let output = 0; output < outputPorts; output++) {
                const targets = Array.from({ length: random(4) }, () => free.splice(random(Math.max(1, free.length)), 1)).flat();
                if (targets.length === 0) { continue; }
                const start = getPortPosition(json, id, 'output', output)!;
                const build = (index: number): any => {
                    const end = getPortPosition(json, targets[index].id, 'input', targets[index].index)!;
                    const branch = h(end.y, to(targets[index].id, targets[index].index));
                    return index === targets.length - 1 ? [branch] : [branch, v(trunk, ...build(index + 1))];
                };
                const trunk = start.x + 20 + random(10) * 10;
                targets.sort((a, b) => getPortPosition(json, a.id, 'input', a.index)!.y - getPortPosition(json, b.id, 'input', b.index)!.y);
                json.links!.push((link(`${id}-${output}`, from(id, output), h(start.y, v(trunk, ...build(0)))))(json) as LinkJson);
            }
        }
        if (linkProblems(json).length > 0) { continue; }
        const ids = elements.map(({ id }) => id).filter(() => random(2) === 0);
        if (ids.length === 0) { continue; }
        const { inner: content } = move(json, ids);
        const again = content.blocks!.map(({ id }) => id).filter(() => random(2) === 0);
        const result = createSubsystemFromElements(content, again, [], factory);
        if (result) {
            expect(linkProblems(result.json)).toEqual([]);
            expect(linkProblems(result.json.subsystems!.find(({ id }) => id === result.subsystemId)!.jsonData)).toEqual([]);
        }
    }
}, 30000); // It takes some seconds, and more if the computer is busy

it('the ports are close to their links without touching each other', () => {
    expect(spread([], 50)).toEqual([]);
    expect(spread([0, 100, 200], 50)).toEqual([0, 100, 200]);
    expect(spread([100, 100, 100], 50)).toEqual([50, 100, 150]);
    expect(spread([0, 20, 40, 300, 310], 50)).toEqual([-30, 20, 70, 280, 330]);
});
