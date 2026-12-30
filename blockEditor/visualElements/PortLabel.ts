import { BlockRenderInformation, PortCategory, SubsystemRenderInformation } from "../../shared/JsonTypes";

/** The diameter of the circle of a port, that is also in the CSS */
export const PORT_SIZE = 10;

/** Writes the label of a port, if its block defines one. The number and the type are shown when the mouse is over the port. */
export function updatePortLabel(
    port: HTMLElement, portType: "input" | "output", index: number, information?: BlockRenderInformation | SubsystemRenderInformation | null
): void {
    const text = information?.[`${portType}_port_labels`]?.[index] ?? "";
    let label = port.querySelector<HTMLElement>(".port-label");
    if (!label) {
        label = document.createElement("span");
        label.classList.add("port-label");
        port.appendChild(label);
    }
    label.textContent = text;

    const type = information?.[`${portType}_port_types`]?.[index];
    const typeName = type?.port_category === PortCategory.inherited ? "inherited type" : type?.signal_value_type;
    port.title = `${portType === "input" ? "Input" : "Output"} ${index + 1}${text ? `: ${text}` : ""}${typeName ? ` (${typeName})` : ""}`;
}
