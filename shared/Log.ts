// Log messages of the editor, with the same levels, topics and format as the toolkit and the simulation engine.
//
//     const log = getLogger('links');
//     log.debug(() => `Moving link ${id}`, link);
//
// The extension and each webview have their own copy of this module. The webviews can not write to the output channel, so
// they send their messages to the extension with sendLogsToExtension.

export const LOG_LEVELS = ['silent', 'error', 'warning', 'verbose', 'extra-verbose'] as const;
export type LogLevel = typeof LOG_LEVELS[number];

export const EDITOR_COMPONENT = 'editor';
export const EDITOR_TOPICS = ['document', 'links', 'selection', 'rendering', 'server'] as const;
export type EditorTopic = typeof EDITOR_TOPICS[number];

export interface LogSettings {
    level: LogLevel;
    // The ones with debug messages, only for the verbose level: "editor/links", "links", or "editor" for all of them
    topics: string[];
}

export type Severity = 'debug' | 'warning' | 'error';

export interface LogEntry {
    severity: Severity;
    topic: EditorTopic;
    text: string;
}

// With a function, the text is only created if the message is shown
type Message = string | (() => string);

export interface Logger {
    debug(message: Message, ...details: unknown[]): void;
    warn(message: Message, ...details: unknown[]): void;
    error(message: Message, ...details: unknown[]): void;
}

const MAX_DETAIL_LENGTH = 2000;

let settings: LogSettings = { level: 'warning', topics: [] };
let writeEntry: (entry: LogEntry) => void = () => {};

export function setLogSettings(newSettings: LogSettings): void {
    settings = newSettings;
}

export function setLogWriter(writer: (entry: LogEntry) => void): void {
    writeEntry = writer;
}

export function isLogEnabled(severity: Severity, topic: EditorTopic): boolean {
    switch (settings.level) {
        case 'silent':
            return false;
        case 'error':
            return severity === 'error';
        case 'warning':
            return severity !== 'debug';
        case 'verbose':
            return severity !== 'debug' ||
                settings.topics.some(name => name === topic || name === EDITOR_COMPONENT || name === `${EDITOR_COMPONENT}/${topic}`);
        default:
            return true;
    }
}

function detailToText(detail: unknown): string {
    if (detail instanceof Error) {
        return detail.stack ?? detail.message;
    }
    let text: string | undefined;
    try {
        text = typeof detail === 'string' ? detail : JSON.stringify(detail);
    } catch {
        // For example, with circular references
    }
    text = text ?? String(detail);
    return text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH)}... (${text.length} characters)` : text;
}

export function getLogger(topic: EditorTopic): Logger {
    const write = (severity: Severity) => (message: Message, ...details: unknown[]) => {
        if (isLogEnabled(severity, topic)) {
            const text = typeof message === 'string' ? message : message();
            writeEntry({ severity, topic, text: [text, ...details.map(detailToText)].join(' ') });
        }
    };
    return { debug: write('debug'), warn: write('warning'), error: write('error') };
}

export function formatLogEntry(entry: LogEntry, time: Date): string {
    const pad = (value: number, length: number) => String(value).padStart(length, '0');
    const clock = `${pad(time.getHours(), 2)}:${pad(time.getMinutes(), 2)}:${pad(time.getSeconds(), 2)}.${pad(time.getMilliseconds(), 3)}`;
    const level = { debug: 'DEBUG', warning: 'WARN ', error: 'ERROR' }[entry.severity];
    return `${clock} ${level} [${EDITOR_COMPONENT}/${entry.topic}] ${entry.text}`;
}

export const LOG_MESSAGE_TYPE = 'log';
export const LOG_SETTINGS_MESSAGE_TYPE = 'setLogSettings';

// To be called by each webview when it starts. The extension has to use connectWebviewLogs with it.
export function sendLogsToExtension(vscode: { postMessage(message: unknown): unknown }): void {
    setLogWriter(entry => vscode.postMessage({ type: LOG_MESSAGE_TYPE, entry }));
    // This module is also used by the extension, that does not have the types of the browser
    const page = globalThis as unknown as { addEventListener(type: 'message', listener: (event: { data?: any }) => void): void };
    page.addEventListener('message', event => {
        if (event.data?.type === LOG_SETTINGS_MESSAGE_TYPE) {
            setLogSettings(event.data.settings);
        }
    });
    // Without an entry, it asks for the settings, as the ones sent before this point are lost
    vscode.postMessage({ type: LOG_MESSAGE_TYPE });
}
