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

function isPureNumericText(text: string): boolean {
    const numericText = text.trim()
        .replace(/^\$\$?([\s\S]*)\$\$?$/, '$1')
        .replace(/^\\\(([\s\S]*)\\\)$/, '$1')
        .replace(/^\\\[([\s\S]*)\\\]$/, '$1')
        .trim()
        .replace(/\u2212/g, '-');

    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(numericText);
}

export function renderBlockText(element: HTMLElement, text: string): void {
    const shouldEnlarge = !isPureNumericText(text) && getVisibleCharacterCount(text) <= 4;
    element.classList.toggle('block-text--short', shouldEnlarge);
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
