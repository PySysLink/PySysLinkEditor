import renderMathInElement from 'katex/contrib/auto-render';

export function renderBlockText(element: HTMLElement, text: string): void {
    element.textContent = text;
    renderMathInElement(element, {
        delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\[', right: '\\]', display: true },
            { left: '\\(', right: '\\)', display: false },
        ],
        throwOnError: false,
    });
}
