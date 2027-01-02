// Serves the plugin web page with sample data and reloads the browser on save. Matterbridge is not needed.

import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 8300);
const ROOT = new URL('../apps/frontend/build/', import.meta.url);

const FILES = new Map([
	['/', ['index.html', 'text/html']],
	['/index.html', ['index.html', 'text/html']],
	['/page.js', ['page.js', 'text/javascript']],
	['/style.css', ['style.css', 'text/css']],
	['/logo.png', ['logo.png', 'image/png']],
]);

// An own file, not inline: the page's Content-Security-Policy allows only scripts from its own address
const RELOAD_SCRIPT = "new EventSource('/__reload').addEventListener('message', () => location.reload());\n";

const rooms = ['Kitchen', 'Living room', 'Bedroom', 'Hallway'].map((name, index) => ({ name, number: 16 + index }));
const vacuum = (name, extra) => ({
	name,
	productName: 'Sample vacuum',
	model: 'sample',
	stateTone: 'normal',
	lastHeard: '5 seconds ago',
	firmware: '1.0.0',
	...extra,
});
const status = {
	state: 'running',
	summary: '2 vacuums, 1 needs attention (sample data)',
	version: 'preview',
	vacuums: [
		vacuum('Downstairs (sample)', {
			state: 'Cleaning',
			detail: 'In the Kitchen, 1 of 3 rooms done',
			battery: 74,
			connection: { label: 'Local network', tone: 'ok' },
			cleaningMode: 'Vacuum and mop',
		}),
		vacuum('Upstairs (sample)', {
			state: 'Error',
			stateTone: 'bad',
			battery: 12,
			error: 'Sample error: main brush stuck',
			connection: { label: 'Roborock cloud', tone: 'normal' },
			dock: 'No problems',
		}),
	],
	missing: [{ name: 'Garage (sample)', model: 'sample', reason: 'Sample reason: not selected in the settings' }],
	rooms: [
		{ vacuum: 'Downstairs (sample)', floors: [{ name: 'Ground floor', current: true, rooms }] },
		{ vacuum: 'Upstairs (sample)', floors: [] },
	],
	report: 'Sample report\nThis is preview data, not from a real vacuum.',
};

const browsers = new Set();

function send(response, type, body) {
	const contentType = type === 'image/png' ? type : `${type}; charset=utf-8`;
	response.writeHead(200, { 'content-type': contentType, 'cache-control': 'no-store' }).end(body);
}

async function handle(request, response) {
	const [path] = request.url.split('?');
	if (path === '/api/status') return send(response, 'application/json', JSON.stringify(status));
	if (path === '/api/command' && request.method === 'POST') {
		request.resume();
		const output = 'Preview server: no plugin is running, so no command was run.';
		return send(response, 'application/json', JSON.stringify({ output, failed: false }));
	}
	if (path === '/__reload.js') return send(response, 'text/javascript', RELOAD_SCRIPT);
	if (path === '/__reload') {
		response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
		response.write('retry: 1000\n\n');
		browsers.add(response);
		response.on('close', () => browsers.delete(response));
		return;
	}

	const file = FILES.get(path);
	if (!file) return response.writeHead(404).end();
	const [name, type] = file;
	try {
		let body = await readFile(new URL(name, ROOT), type === 'image/png' ? null : 'utf8');
		if (type === 'text/html') body = body.replace('</body>', '<script src="/__reload.js"></script>\n</body>');
		send(response, type, body);
	} catch (error) {
		response.writeHead(500).end(error.message);
	}
}

// The folder is watched, not the files: many editors save by renaming a new file over the old one
function watchPage() {
	let timer;
	watch(fileURLToPath(ROOT), () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			for (const browser of browsers) browser.write('data: reload\n\n');
		}, 100);
	});
}

const server = createServer(handle);

server.on('error', (error) => {
	const message =
		error.code === 'EADDRINUSE'
			? `Port ${PORT} is already in use. Set another one with the PORT environment variable.`
			: error.message;
	process.stderr.write(`${message}\n`);
	process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
	watchPage();
	process.stdout.write(`Plugin page with sample data: http://${HOST}:${PORT}\n`);
});
