import * as vscode from 'vscode';
import type { ResolvedEnvironment } from '@vscode/python-extension';

/**
 * The command that simulates a model with a Python environment, and not with the `pysyslink` that the terminal finds.
 * The shell is the program of the terminal.
 */
export function getSimulationCommand(
    environment: Pick<ResolvedEnvironment, 'path' | 'version'>, pslkPath: string, logArguments: string[], shell: string
): string {
    const { path, version } = environment;
    const isPowerShell = /(powershell|pwsh)(\.exe)?$/i.test(shell);
    // Between double quotes, PowerShell replaces the variables. It takes all these characters as a single quote
    const quote = (text: string) => isPowerShell ? `'${text.replace(/['‘’‚‛]/g, '$&$&')}'` : `"${text}"`;
    // PowerShell takes a quoted path as a text if it does not have & before. Bash removes the \ if it is not quoted
    const needsQuotes = isPowerShell ? /[^\w\\/:.-]/.test(path) : /[ \\]/.test(path);
    const python = needsQuotes ? (isPowerShell ? '& ' : '') + quote(path) : path;
    // With -m, a file of the user like `signal.py` would replace the module of Python. -P avoids it, since Python 3.11
    const hasSafePath = version !== undefined && (version.major > 3 || (version.major === 3 && version.minor >= 11));

    return [python, ...(hasSafePath ? ['-P'] : []), '-m', 'pysyslink_toolkit.cli', 'run', ...logArguments, quote(pslkPath)].join(' ');
}

export class SimulationTerminalManager {
    private terminal?: vscode.Terminal;

    public getTerminal(): vscode.Terminal {
        if (!this.terminal) {
            this.terminal = vscode.window.createTerminal(
                "PySysLink Simulation"
            );

            vscode.window.onDidCloseTerminal(closed => {
                if (closed === this.terminal) {
                    this.terminal = undefined;
                }
            });
        }

        return this.terminal;
    }

    public runCommand(command: string): void {
        const terminal = this.getTerminal();
        terminal.show(true);
        terminal.sendText(command);
    }
}