import * as vscode from 'vscode';
import {
    EDITOR_COMPONENT, EDITOR_TOPICS, LOG_LEVELS, LOG_MESSAGE_TYPE, LOG_SETTINGS_MESSAGE_TYPE, LogEntry, LogSettings,
    formatLogEntry, isLogEnabled, setLogSettings, setLogWriter
} from '../shared/Log';

const SECTION = 'pysyslink.log';

let channel: vscode.OutputChannel | undefined;
const settingsChanged = new vscode.EventEmitter<LogSettings>();
export const onDidChangeLogSettings = settingsChanged.event;

export function getLogSettings(): LogSettings {
    const configuration = vscode.workspace.getConfiguration(SECTION);
    const level = configuration.get<string>('level');
    const topics = configuration.get<unknown>('topics');
    return {
        level: LOG_LEVELS.find(name => name === level) ?? 'warning',
        // They are used in a command of the terminal, and the settings can come from the workspace
        topics: Array.isArray(topics) ? topics.filter(topic => typeof topic === 'string' && /^\w[\w/-]*$/.test(topic)) : [],
    };
}

// Shows the messages of the extension, the webviews and the Python server in the output channel "PySysLink"
export function startLogging(context: vscode.ExtensionContext): void {
    channel = vscode.window.createOutputChannel('PySysLink', 'log');
    setLogWriter(entry => channel?.appendLine(formatLogEntry(entry, new Date())));
    setLogSettings(getLogSettings());
    context.subscriptions.push(
        channel,
        settingsChanged,
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration(SECTION)) {
                const settings = getLogSettings();
                setLogSettings(settings);
                settingsChanged.fire(settings);
            }
        })
    );
}

// Adds a line that already has its format, or that was printed by the scripts of the user
export function appendProgramOutput(line: string): void {
    if (getLogSettings().level !== 'silent') {
        channel?.appendLine(line);
    }
}

// Shows the messages of a webview that uses sendLogsToExtension
export function connectWebviewLogs(webview: vscode.Webview): vscode.Disposable {
    const sendSettings = (settings: LogSettings) => {
        void webview.postMessage({ type: LOG_SETTINGS_MESSAGE_TYPE, settings });
    };
    return vscode.Disposable.from(
        onDidChangeLogSettings(sendSettings),
        webview.onDidReceiveMessage(message => {
            if (message?.type === LOG_MESSAGE_TYPE) {
                const entry: LogEntry | undefined = message.entry;
                if (!entry) {
                    sendSettings(getLogSettings());
                } else if (isLogEnabled(entry.severity, entry.topic)) {
                    channel?.appendLine(formatLogEntry(entry, new Date()));
                }
            }
        })
    );
}

// The options for "pysyslink run". Without them, it uses the same default level as the editor.
export function getToolkitLogArguments(settings: LogSettings): string[] {
    switch (settings.level) {
        case 'silent':
        case 'error':
            return ['--log-level', settings.level];
        case 'verbose': {
            const ownTopics = new Set<string>([EDITOR_COMPONENT, ...EDITOR_TOPICS, ...EDITOR_TOPICS.map(topic => `${EDITOR_COMPONENT}/${topic}`)]);
            const topics = settings.topics.filter(topic => !ownTopics.has(topic));
            return topics.length > 0 ? ['--verbose', topics.join(',')] : [];
        }
        case 'extra-verbose':
            return ['--extra-verbose'];
        default:
            return [];
    }
}
