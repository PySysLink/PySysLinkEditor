// The windows over the diagram, that take the mouse and the keyboard while they are open
export const POPUP_CLASS = "popup";

const MARGIN = 8;

/** Next to this point of the screen, but completely inside of the page, also when it has its maximum height */
export function placePopup(popup: HTMLElement, clientX: number, clientY: number): void {
    const { width, height: currentHeight } = popup.getBoundingClientRect();
    const height = Number.parseFloat(getComputedStyle(popup).maxHeight) || currentHeight;
    popup.style.left = `${Math.max(MARGIN, Math.min(clientX, window.innerWidth - width - MARGIN))}px`;
    popup.style.top = `${Math.max(MARGIN, Math.min(clientY, window.innerHeight - height - MARGIN))}px`;
}

/** If a key was pressed inside of one of them, so it is not for the diagram */
export function isFromPopup(e: Event): boolean {
    return e.target instanceof Element && e.target.closest(`.${POPUP_CLASS}`) !== null;
}
