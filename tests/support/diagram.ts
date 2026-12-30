// Builds diagrams for the tests in a short way:
//
//     diagram([block('A', 0, 0), block('B', 200, 100)], [
//         link('L', from('A'), h(30, v(130, h(130, to('B'))))),
//     ])
//
// h(y, ...) and v(x, ...) are the horizontal and vertical segments, with their children. The ones without children end
// in a target: a port of a block, or a free point.
import { BlockData, JsonData, PortType, Rotation, SubsystemData } from '../../shared/JsonTypes';
import { LinkJson, SegmentNode, TargetNodeInfo } from '../../shared/Link';
import { getPortPosition } from '../../shared/JsonManager';

export interface BlockOptions {
    rotation?: Rotation;
    inputs?: number;
    outputs?: number;
    width?: number;
    height?: number;
}

const portTypes = (count: number) => Array.from({ length: count }, () => ({}) as PortType);

function renderInformation(id: string, inputs: number, outputs: number, width: number, height: number) {
    return {
        shape: 'square' as const, icon: '', text: id, show_image_and_text: false, figure: null,
        default_width: 60, default_height: 60, width, height, min_width: 20, min_height: 20, max_width: 400, max_height: 400,
        input_ports: inputs, output_ports: outputs, input_port_types: portTypes(inputs), output_port_types: portTypes(outputs),
        input_port_labels: Array(inputs).fill(undefined), output_port_labels: Array(outputs).fill(undefined),
        additional_properties: {},
    };
}

/** The default block is 60x60 with one input and one output, in the middle of its sides. */
export function block(id: string, x: number, y: number, options: BlockOptions = {}): BlockData {
    const { rotation = 0, inputs = 1, outputs = 1, width = 60, height = 60 } = options;
    return {
        id, x, y, rotation, label: id, blockLibrary: 'test', blockType: 'Test', properties: {},
        inputPorts: inputs, outputPorts: outputs, inputPortTypes: portTypes(inputs), outputPortTypes: portTypes(outputs),
        blockRenderInformation: renderInformation(id, inputs, outputs, width, height),
    };
}

/** A note, that is as the ones of the toolkit */
export function note(id: string, x: number, y: number, text: string, options: BlockOptions = {}): BlockData {
    const result = block(id, x, y, { inputs: 0, outputs: 0, width: 200, height: 80, ...options });
    Object.assign(result.blockRenderInformation!, { shape: 'note', text, default_width: 200, default_height: 80, max_width: 1200, max_height: 1200 });
    return { ...result, blockLibrary: 'annotations_library', blockType: 'note', properties: { Text: { type: 'multiline', value: text } } };
}

export function subsystem(id: string, x: number, y: number, options: BlockOptions = {}): SubsystemData {
    const { rotation = 0, inputs = 1, outputs = 1, width = 60, height = 60 } = options;
    const { shape, icon, show_image_and_text, figure, additional_properties, ...information } = renderInformation(id, inputs, outputs, width, height);
    return {
        id, x, y, rotation, label: id, inputPorts: inputs, outputPorts: outputs,
        inputPortTypes: portTypes(inputs), outputPortTypes: portTypes(outputs), jsonData: diagram([], []),
        subsystemRenderInformation: information,
    };
}

type End = { block: string, port: number } | { x: number, y: number };
interface SegmentSpec { orientation: 'Horizontal' | 'Vertical', xOrY: number, children: SegmentSpec[], end?: End }

export const from = (blockId: string, port = 0): End => ({ block: blockId, port });
export const to = from;
export const at = (x: number, y: number): End => ({ x, y });

function segment(orientation: SegmentSpec['orientation'], xOrY: number, next: (SegmentSpec | End)[]): SegmentSpec {
    const isSegment = (item: SegmentSpec | End): item is SegmentSpec => 'orientation' in item;
    return { orientation, xOrY, children: next.filter(isSegment), end: next.find((item): item is End => !isSegment(item)) };
}
export const h = (y: number, ...next: (SegmentSpec | End)[]) => segment('Horizontal', y, next);
export const v = (x: number, ...next: (SegmentSpec | End)[]) => segment('Vertical', x, next);

type LinkSpec = (json: JsonData) => LinkJson;

/** The ids of the segments are `${id}_00`, `${id}_01`... in depth-first order. */
export function link(id: string, source: End, root: SegmentSpec): LinkSpec {
    return json => {
        const targetNodes: Record<string, TargetNodeInfo> = {};
        let count = 0;
        const position = (end: End, type: 'input' | 'output') => {
            const point = 'block' in end ? getPortPosition(json, end.block, type, end.port) : end;
            if (!point) {
                throw new Error(`There is no port for ${JSON.stringify(end)}`);
            }
            return { x: point.x, y: point.y };
        };
        const build = (spec: SegmentSpec): SegmentNode => {
            const segmentId = `${id}_${String(count++).padStart(2, '0')}`;
            if (spec.end) {
                const attached = 'block' in spec.end ? { targetId: spec.end.block, port: spec.end.port } : { targetId: 'undefined', port: -1 };
                targetNodes[segmentId] = { ...attached, ...position(spec.end, 'input') };
            }
            return { id: segmentId, orientation: spec.orientation, xOrY: spec.xOrY, children: spec.children.map(build) };
        };
        const segmentNode = build(root);
        const start = position(source, 'output');
        return {
            id, segmentNode, targetNodes, sourceX: start.x, sourceY: start.y,
            sourceId: 'block' in source ? source.block : 'undefined', sourcePort: 'block' in source ? source.port : -1,
        };
    };
}

export function diagram(blocks: BlockData[], links: LinkSpec[], subsystems: SubsystemData[] = []): JsonData {
    const json: JsonData = {
        version: 1, simulation_configuration: '', initialization_python_script_path: '', toolkit_configuration_path: '',
        blocks, links: [], subsystems,
    };
    json.links = links.map(create => create(json));
    return json;
}
