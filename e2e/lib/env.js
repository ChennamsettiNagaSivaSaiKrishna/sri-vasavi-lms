// Shared settings for the browser suite. The suite never touches your dev data: it expects a QA stack
// (own database + API + Vite), see e2e/README.md. Defaults match `npm run qa:up` from the repository root.
const { chromium } = require('playwright-core');
const fs = require('fs');

const WEB = process.env.E2E_WEB || 'http://localhost:5174';
const API = process.env.E2E_API || 'http://localhost:4100/api';
const ADMIN = { id: process.env.E2E_ADMIN_ID || 'T-CSE-248', pw: process.env.E2E_ADMIN_PW || 'Srivasavi@123' };

const BROWSERS = [process.env.E2E_BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
const executablePath = BROWSERS.find((p) => fs.existsSync(p));

const launch = () => chromium.launch({ executablePath, headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
module.exports = { WEB, API, ADMIN, launch };
