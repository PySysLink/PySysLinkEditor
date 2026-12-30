import { BlockConfigurationValue } from "./BlockPalette";
import { LinkJson } from "./Link";

export type IdType = string;

export type Rotation = 0 | 90 | 180 | 270;
export type Orientation = "Horizontal" | "Vertical";

export enum FullySupportedSignalValueType {
    Int = "int",
    Double = "double",
    Bool = "bool",
    ComplexDouble = "complex_double",
    String = "string",
    IntMatrix = "matrix<int>",
    DoubleMatrix = "matrix<double>",
    BoolMatrix = "matrix<bool>",
    ComplexMatrix = "matrix<complex_double>",
}

export enum PortCategory {
    fully_supported_signal_value = "FullySupportedSignalValue",
    enumeration = "Enumeration",
    structure = "Structure",
    pointer_to_object = "PointerToObject",
    other_type = "OtherType",
    inherited = "Inherited",
    unknown = "Unknown"
}

export type InheritanceOptions = "FullySupportedSignalValueType.Any" | PortType; 

export interface PortType {
    port_category: PortCategory;
    signal_value_type?: FullySupportedSignalValueType;
    enumeration_name?: string;
    structure_name?: string;
    pointing_object_class_name?: string;
    other_type_name?: string;
    supported_port_types_for_inheritance?: InheritanceOptions[];
    inheritance_group: number;
}

export interface PropertyEnumOption {
    label: string;
    value: string;
}

export interface BlockPropertyMetadata {
    label?: string;
    description?: string;
    options?: Array<string | PropertyEnumOption>;
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    readonly?: boolean;
    language?: string;
    filters?: Record<string, string[]>;
    /** Values that other properties must have for this one to be shown. An array accepts any of its values. */
    visibleWhen?: Record<string, unknown>;
}

export interface BlockProperty extends BlockPropertyMetadata {
    type: string;
    value: any;
    metadata?: BlockPropertyMetadata;
    itemType?: string;
}

export interface BlockData {
    id: IdType;
    blockLibrary: string;
    blockType: string;
    label: string;
    x: number; y: number;
    rotation: Rotation;
    inputPorts: number; outputPorts: number;
    inputPortTypes: PortType[]; outputPortTypes: PortType[];
    properties: Record<string, BlockProperty>;
    blockRenderInformation?: BlockRenderInformation;
}

export interface SubsystemData {
    id: IdType;
    label: string;
    x: number; y: number;
    rotation: Rotation;
    inputPorts: number; outputPorts: number;
    inputPortTypes: PortType[]; outputPortTypes: PortType[];   
    jsonData: JsonData;
    subsystemRenderInformation?: SubsystemRenderInformation;
}

export interface JsonData {
    version: number;
    simulation_configuration: string;
    initialization_python_script_path: string;
    toolkit_configuration_path: string;
    /** Only in the submodels. It is YAML, as the definition of a block of a plugin. */
    mask?: string;
    /** Only in the submodels. Python code that has the parameters of the mask. */
    initialization_script?: string;
    blocks: BlockData[] | undefined;
    links: LinkJson[] | undefined;
    subsystems: SubsystemData[] | undefined;
}

/** A tag is a square whose right side is a point, where the output port is. The note is for the texts of the diagram. */
export const BLOCK_SHAPES = ["square", "triangle", "circle", "tag", "note"] as const;
export type BlockShape = typeof BLOCK_SHAPES[number];

export interface FigurePath {
    x_values: number[];
    y_values: number[];
    color?: string; // default: '#000000'
}

export interface BlockRenderFigure {
    paths: FigurePath[];
    show_grid?: boolean; // default: false
    show_axes?: boolean; // default: true
}

export interface BlockRenderInformation {
    shape: BlockShape;
    icon: string;
    figure?: BlockRenderFigure | null;
    text: string;
    show_image_and_text: boolean;

    default_width: number;
    default_height: number;
    width: number | undefined;
    height: number | undefined;
    min_width: number;
    min_height: number;
    max_width: number;
    max_height: number;

    input_ports: number;
    output_ports: number;

    input_port_types: PortType[];
    output_port_types: PortType[];

    input_port_labels: (string | undefined)[];
    output_port_labels: (string | undefined)[];

    additional_properties: Record<string, BlockConfigurationValue>;
}

export interface SubsystemRenderInformation {
    text: string;

    default_width: number;
    default_height: number;
    width: number | undefined;
    height: number | undefined;
    min_width: number;
    min_height: number;
    max_width: number;
    max_height: number;

    input_ports: number;
    output_ports: number;

    input_port_types: PortType[];
    output_port_types: PortType[];

    input_port_labels: (string | undefined)[];
    output_port_labels: (string | undefined)[];
}