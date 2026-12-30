// The real Python server of the extension, that needs an environment with the toolkit
import { ChildProcess, spawn } from 'child_process';
import * as path from 'path';
import * as readline from 'readline';
import { ROOT } from '../support/buildPage';

export const PYTHON = process.env.PYSYSLINK_PYTHON ?? 'python3';

export class PythonServer {
    private readonly process: ChildProcess;
    private readonly pending = new Map<number, { resolve: (value: any) => void, reject: (error: Error) => void }>();
    private lastId = 0;

    constructor(directory: string) {
        this.process = spawn(PYTHON, [path.join(ROOT, 'src', 'pysyslink_server', 'pysyslink_server.py')], {
            cwd: directory, stdio: ['pipe', 'pipe', 'inherit'],
        });
        this.process.on('exit', code => this.pending.forEach(({ reject }) => reject(new Error(`The server ended with the code ${code}`))));
        readline.createInterface({ input: this.process.stdout! }).on('line', line => {
            const message = JSON.parse(line);
            const request = this.pending.get(message.id);
            if (!request) { return; }
            this.pending.delete(message.id);
            if (message.type === 'error') { request.reject(new Error(message.error)); } else { request.resolve(message.result); }
        });
    }

    get isIdle(): boolean { return this.pending.size === 0; }
    isRunning = () => true;
    onDidStartServer = () => ({ dispose: () => {} });
    sendRequestAsync = (request: { method: string, params: unknown }) => new Promise<any>((resolve, reject) => {
        const id = ++this.lastId;
        this.pending.set(id, { resolve, reject });
        this.process.stdin!.write(JSON.stringify({ type: 'request', id, ...request }) + '\n');
    });
    stop = () => { this.process.kill(); };
}
