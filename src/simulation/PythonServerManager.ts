import * as vscode from 'vscode';
import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';
import * as readline from 'readline';
import { PythonExtension, ResolvedEnvironment } from '@vscode/python-extension';
import { LogSettings, getLogger } from '../../shared/Log';
import { appendProgramOutput, getLogSettings, onDidChangeLogSettings } from '../logging';

const log = getLogger('server');

type PythonMessage = any;
type PythonMessageListener = (msg: PythonMessage) => void;

export class PythonServerManager {
  private pythonApi?: PythonExtension;
  private pythonProc?: ChildProcess;
  private listeners: PythonMessageListener[] = [];
  private serverStartedListeners = new Set<() => void>();

  private requestIdCounter = 1; 
  private pendingRequests = new Map<number, { resolve: (r: any) => void, reject: (e: any) => void }>(); 

  constructor(private readonly context: vscode.ExtensionContext) {}

  public addMessageListener(listener: PythonMessageListener) {
    this.listeners.push(listener);
  }

  public removeMessageListener(listener: PythonMessageListener) {
    this.listeners = this.listeners.filter(l => l !== listener);
  }

  public onDidStartServer(listener: () => void): vscode.Disposable {
    this.serverStartedListeners.add(listener);
    return new vscode.Disposable(() => this.serverStartedListeners.delete(listener));
  }

  private notifyListeners(msg: PythonMessage) {
    if (msg.type === 'response' && typeof msg.id === 'number') {
      const pending = this.pendingRequests.get(msg.id);
      if (pending) {
        pending.resolve(msg.result);
        this.pendingRequests.delete(msg.id);
        return;
      }
    } else if (msg.type === 'error' && typeof msg.id === 'number') {
      const pending = this.pendingRequests.get(msg.id);
      if (pending) {
        pending.reject(new Error(msg.error ?? 'Unknown error'));
        this.pendingRequests.delete(msg.id);
        return;
      }
    }

    for (const listener of this.listeners) {
      try {
        listener(msg);
      } catch (e) {
        log.error('Error in a listener of the messages of the server:', e);
      }
    }
  }

  public async init() {
    this.pythonApi = await PythonExtension.api();

    // Subscribe to environment changes
    const environments = this.pythonApi.environments;
    this.context.subscriptions.push(
      onDidChangeLogSettings(settings => this.sendLogSettings(settings)),
      environments.onDidChangeActiveEnvironmentPath(() => {
        vscode.window.showInformationMessage('Python environment variables changed. Restarting simulation server...');
        this.restartServer();
      })
    );
  }

  private sendLogSettings(settings: LogSettings) {
    if (this.isRunning()) {
      this.sendRequestAsync({ method: 'setLogSettings', params: settings }).catch(error => {
        log.debug('The server could not change its log settings:', error);
      });
    }
  }

  /** The Python environment selected in VS Code. Without one, the user is told to select it. */
  public async getSelectedEnvironment(): Promise<ResolvedEnvironment | undefined> {
    const { environments } = this.pythonApi ?? await PythonExtension.api();
    const environment = await environments.resolveEnvironment(environments.getActiveEnvironmentPath());
    if (environment) {
      log.debug(() => `Path to env: ${environment.path}`);
    } else {
      vscode.window.showErrorMessage(
          'No environment selected, please run [Python: select interpreter] first.'
      );
    }
    return environment;
  }

  public async startServer() {
    const scriptPath = this.context.asAbsolutePath(
      path.join('out', 'pysyslink_server', 'pysyslink_server.py')
    );

    if (this.pythonApi) {
      const environment = await this.getSelectedEnvironment();
      if (!environment) {
        return;
      }

        const proc = spawn(environment.path, [scriptPath], {
        cwd: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
        stdio: ['pipe', 'pipe', 'pipe']
        });

        this.pythonProc = proc;
        // Before any other request, that can be sent from now on
        this.sendLogSettings(getLogSettings());

        this.pythonProc.once('spawn', () => {
          this.serverStartedListeners.forEach(listener => listener());
        });

        this.pythonProc.on('error', (err) => {
        vscode.window.showErrorMessage(`Failed to start Python process: ${err.message}`);
        });

        this.pythonProc.on('exit', (code, signal) => {
        const text = `The server ended with ${signal ?? `exit code ${code}`}`;
        // stopServer clears pythonProc, so here nobody asked for it
        if (this.pythonProc === proc) {
            log.warn(text);
        } else {
            log.debug(text);
        }
        });

        // The messages of the toolkit, that are already filtered, and what the scripts of the user print
        if (this.pythonProc.stderr) {
        readline.createInterface({ input: this.pythonProc.stderr, terminal: false }).on('line', appendProgramOutput);
        }

        if (this.pythonProc.stdout) {
        const rl = readline.createInterface({
            input: this.pythonProc.stdout,
            terminal: false
        });

        rl.on('line', (line: string) => {
            if (!line.trim()) {
                return;
            }
            try {
            const msg = JSON.parse(line);
            if (msg.type === 'log') {
                log.warn(msg.message);
                return;
            }
            if (msg.type !== 'heartbeat') {
                log.debug('Message from the server:', msg);
            }
            this.notifyListeners(msg);
            } catch (e) {
            log.warn('Invalid message from the server:', line);
            }
        });
        }

        vscode.window.showInformationMessage('Simulation server started.');
    }
  }

  public async restartServer() {
    await this.stopServer();
    await this.startServer();
  }

  public async stopServer() {
    if (this.pythonProc) {
      this.pythonProc.kill();
      this.pythonProc = undefined;
      vscode.window.showInformationMessage('Simulation server stopped.');
    }
  }

  public sendRequest(request: any) {
    if (this.pythonProc?.stdin) {
      log.debug('Message to the server:', request);
      this.pythonProc.stdin.write(JSON.stringify(request) + '\n');
    }
  }

  public async sendRequestAsync(request: Omit<any, 'id' | 'type'>, timeoutMs: number = 5000): Promise<any> {
    const id = this.requestIdCounter++;
    const fullRequest = { type: 'request', id, ...request };

    return new Promise((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject });

      // Send the request
      this.sendRequest(fullRequest);

      // Set up timeout
      setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          reject(new Error('Request timed out'));
        }
      }, timeoutMs);
    });
  }

  public isRunning() {
    return !!this.pythonProc;
  }

  public async waitForServer(timeoutMs: number = 20000): Promise<void> {
    const interval = 200;
    const start = Date.now();
    while (!this.isRunning()) {
      if (Date.now() - start > timeoutMs) {
        throw new Error('Python server did not start in time');
      }
      await new Promise(res => setTimeout(res, interval));
    }
  }
}