import type { BlockData, SubsystemData } from "./JsonTypes";

/** How the messages name a block: the label and the type are for the user, and the id is the only unique one. */
export function describeBlock(block: BlockData | SubsystemData): string {
	return `'${block.label}' (${"blockType" in block ? block.blockType : "subsystem"}, id ${block.id})`;
}

export function getNonce() {
	let text = '';
	const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	for (let i = 0; i < 32; i++) {
		text += possible.charAt(Math.floor(Math.random() * possible.length));
	}

	return text;
}

export function getCanvasOrigin(
	canvas: {
		style: { getPropertyValue(property: string): string };
		clientWidth: number;
		clientHeight: number;
	},
	axis: "x" | "y"
): number {
	const origin = Number.parseFloat(
		canvas.style.getPropertyValue(`--canvas-origin-${axis}`)
	);
	return Number.isFinite(origin)
		? origin
		: (axis === "x" ? canvas.clientWidth : canvas.clientHeight) / 2;
}

