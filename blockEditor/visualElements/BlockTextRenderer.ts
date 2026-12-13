import renderMathInElement from 'katex/contrib/auto-render';

function getVisibleCharacterCount(text: string): number {
    const visibleText = text
        .replace(/\$\$?|\\(?:\(|\)|\[|\])/g, '')
        .replace(/\\(?:mathrm|mathit|mathbf|mathsf|text|textrm|textbf|textit)\b/g, '')
        .replace(/\\[a-zA-Z]+/g, 'x')
        .replace(/[{}_^]/g, '')
        .replace(/\s/g, '');

    return Array.from(visibleText).length;
}

export function renderBlockText(element: HTMLElement, text: string): void {
    element.classList.toggle('block-text--short', getVisibleCharacterCount(text) <= 4);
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
