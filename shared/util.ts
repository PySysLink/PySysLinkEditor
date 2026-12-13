export function getNonce() {
	let text = '';
	const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	for (let i = 0; i < 32; i++) {
		text += possible.charAt(Math.floor(Math.random() * possible.length));
	}

	console.log(`Generated nonce: ${text}`);
	console.trace();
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

