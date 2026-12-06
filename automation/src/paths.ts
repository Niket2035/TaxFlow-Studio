import os from 'node:os';
import path from 'node:path';

export const APP_DIR = path.join(os.homedir(), '.automation-suite');
export const OUTPUT_DIR = path.join(os.homedir(), 'Documents', 'AutomationSuite');