import renderMathInElement from 'katex/contrib/auto-render';

const BLOCK_TEXT_MACROS = {
    '\\sat': [
        String.raw`\mathrel{\mathchoice`,
        String.raw`{\rule[-0.25em]{0.25em}{0.09ex}\kern-0.065em/\kern-0.075em\rule[0.711em]{0.25em}{0.09ex}}`,
        String.raw`{\rule[-0.25em]{0.25em}{0.09ex}\kern-0.065em/\kern-0.075em\rule[0.711em]{0.25em}{0.09ex}}`,
        String.raw`{\rule[-0.25em]{0.2em}{0.08ex}\kern-0.085em/\kern-0.085em\rule[0.716em]{0.2em}{0.08ex}}`,
        String.raw`{\rule[-0.25em]{0.15em}{0.07ex}\kern-0.095em/\kern-0.095em\rule[0.72em]{0.15em}{0.07ex}}}`,
    ].join(''),
};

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
    renderMathText(element, text);
}

/** The equations of the text are LaTeX, inside of $ or $$ */
export function renderMathText(element: HTMLElement, text: string): void {
    element.textContent = text;
    renderMathInElement(element, {
        delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\[', right: '\\]', display: true },
            { left: '\\(', right: '\\)', display: false },
        ],
        macros: { ...BLOCK_TEXT_MACROS },
        throwOnError: false,
    });
}
