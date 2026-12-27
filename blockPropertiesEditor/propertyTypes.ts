import { BlockProperty, BlockPropertyMetadata, PropertyEnumOption } from '../shared/JsonTypes';

export type EnumOption = PropertyEnumOption;
export type PropertyMetadata = BlockPropertyMetadata;
export type PropertyDefinition = BlockProperty;

export type PathKind = 'file' | 'directory';

export type PathPicker = (
    input: HTMLInputElement,
    kind: PathKind,
    filters?: Record<string, string[]>
) => void;

export function getPropertyMetadata(property: PropertyDefinition): PropertyMetadata {
    return {
        ...property.metadata,
        label: property.label ?? property.metadata?.label,
        description: property.description ?? property.metadata?.description,
        options: property.options ?? property.metadata?.options,
        min: property.min ?? property.metadata?.min,
        max: property.max ?? property.metadata?.max,
        step: property.step ?? property.metadata?.step,
        unit: property.unit ?? property.metadata?.unit,
        readonly: property.readonly ?? property.metadata?.readonly,
        language: property.language ?? property.metadata?.language,
        filters: property.filters ?? property.metadata?.filters,
        visibleWhen: property.visibleWhen ?? property.metadata?.visibleWhen,
    };
}

export function getEnumOptions(options: PropertyMetadata['options']): EnumOption[] {
    return (options ?? []).map(option => typeof option === 'string'
        ? { label: option, value: option }
        : option);
}
