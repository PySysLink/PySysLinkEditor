// Enough of the module "vscode" to get the real page of the editor from HtmlBuilder
export const Uri = {
    joinPath: (base: string, ...parts: string[]) => [base, ...parts].join('/'),
};
