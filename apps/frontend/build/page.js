const REFRESH_MS = 5000;
const RETRY_MS = 30_000;
const FETCH_TIMEOUT_MS = 15_000;
// Some commands wait up to 90 seconds for a vacuum
const COMMAND_TIMEOUT_MS = 120_000;
const LOW_BATTERY = 20;

const byId = (id) => document.getElementById(id);

/** Builds an element. Text only ever goes in through textContent, so data is never read as markup. */
function el(tag, className, ...children) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	// append() turns a string into a text node
	node.append(...children.filter(Boolean));
	return node;
}

function textEl(tag, className, text) {
	const node = el(tag, className);
	node.textContent = text;
	return node;
}

function noticeBox(notice, className) {
	const box = el('div', className, textEl('h2', '', notice.title), textEl('p', '', notice.text));
	if (notice.steps.length > 0) box.append(el('ol', '', ...notice.steps.map((step) => textEl('li', '', step))));
	return box;
}

function batteryRow(battery) {
	const fill = el('i', battery !== null && battery < LOW_BATTERY ? 'low' : '');
	fill.style.width = `${battery ?? 0}%`;
	const value = battery === null ? 'Not known' : `${battery}%`;
	return el('div', 'battery', textEl('span', '', 'Battery'), textEl('strong', '', value), el('div', 'bar', fill));
}

/** Picks the colour of the state pill. An unknown wording stays neutral. */
function stateKind(vacuum) {
	if (vacuum.stateTone === 'bad') return 'bad';
	if (/^(cleaning|mapping|going|returning)/i.test(vacuum.state)) return 'busy';
	if (/^(docked|charging|charged)/i.test(vacuum.state)) return 'ok';
	if (/^paused/i.test(vacuum.state)) return 'warn';
	return 'idle';
}

function card(vacuum) {
	const details = el('dl', '');
	const addDetail = (label, value, className = '') => {
		if (value) details.append(textEl('dt', '', label), textEl('dd', className, value));
	};
	addDetail('Connection', vacuum.connection.label, `dot ${vacuum.connection.tone}`);
	addDetail('Last update', vacuum.lastHeard);
	addDetail('Cleaning mode', vacuum.cleaningMode);
	addDetail('Dock', vacuum.dock);
	addDetail('Firmware', vacuum.firmware);

	return el(
		'article',
		'card',
		el(
			'div',
			'top',
			textEl('h2', '', vacuum.name),
			textEl('div', 'model', vacuum.productName ?? vacuum.model),
			textEl('p', `state ${stateKind(vacuum)}`, vacuum.state),
			textEl('div', 'where', vacuum.detail ?? ''),
		),
		batteryRow(vacuum.battery),
		vacuum.error ? el('div', 'note bad-box', textEl('strong', '', vacuum.error)) : null,
		details,
	);
}

function drawVacuums(data) {
	const content = [];
	if (data.notice) {
		content.push(noticeBox(data.notice, data.state === 'starting' ? 'empty note' : 'empty note warn-box'));
	} else if (data.vacuums.length === 0) {
		content.push(el('div', 'empty note', textEl('p', '', 'No vacuums to show.')));
	} else {
		content.push(el('div', 'cards', ...data.vacuums.map(card)));
	}
	for (const vacuum of data.missing) {
		content.push(el('div', 'note below', textEl('strong', '', vacuum.name), textEl('p', '', vacuum.reason)));
	}
	byId('vacuums').replaceChildren(...content);
}

function floorTable(vacuumName, floor) {
	const head = el('tr', '', textEl('th', '', 'Room'), textEl('th', '', 'Room number'));
	const rows = floor.rooms.map((room) =>
		el('tr', '', textEl('td', '', room.name), textEl('td', '', String(room.number ?? '-'))),
	);
	const owner = floor.current ? `${vacuumName} (current floor)` : vacuumName;
	return el(
		'div',
		'floor',
		el('h2', '', `${floor.name} `, textEl('span', '', owner)),
		el('div', 'table', el('table', '', el('thead', '', head), el('tbody', '', ...rows))),
	);
}

function drawRooms(data) {
	const content = data.rooms.flatMap(({ vacuum, floors }) => {
		if (floors.length === 0) {
			return [el('div', 'note floor', textEl('strong', '', vacuum), textEl('p', '', 'No rooms known yet'))];
		}
		return floors.map((floor) => floorTable(vacuum, floor));
	});
	if (content.length === 0) content.push(el('div', 'empty note', textEl('p', '', 'No rooms to show.')));
	byId('rooms').replaceChildren(...content);
}

function drawReport(report) {
	const pre = byId('text');
	if (pre.textContent === report) return;
	// Replacing the text would drop what the user is about to copy
	const selection = window.getSelection();
	if (selection && !selection.isCollapsed && selection.containsNode(pre, true)) return;
	pre.textContent = report;
}

/** Shows only that the page is turned off, and removes everything it showed before. */
function showTurnedOff(notice) {
	byId('summary').textContent = notice.title;
	byId('version').textContent = 'Plugin';
	byId('off').replaceChildren(noticeBox(notice, 'empty note'));
	byId('off').hidden = false;
	byId('tabs').hidden = true;
	for (const tab of tabs) byId(tab.getAttribute('aria-controls')).hidden = true;
	byId('vacuums').replaceChildren();
	byId('rooms').replaceChildren();
	byId('text').textContent = '';
	clearedCount += 1; // an answer that is still on its way is dropped
	showEmptyLog();
}

function leaveTurnedOff() {
	if (byId('off').hidden) return;
	byId('off').hidden = true;
	byId('tabs').hidden = false;
	openTab(tabs.find((tab) => tab.getAttribute('aria-selected') === 'true'));
}

/** Follows the theme of the Matterbridge page around us; without one the device setting applies. */
function applyTheme() {
	let theme = null;
	try {
		if (window.parent !== window) theme = window.parent.document.body.getAttribute('frontend-theme');
	} catch {
		theme = null; // the surrounding page is from another address
	}
	if (theme === null) {
		delete document.documentElement.dataset.theme;
	} else {
		document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
	}
}

let lastAnswer = '';
let isBusy = false;
let timer;

function showProblem(message) {
	const box = byId('problem');
	box.textContent = message;
	box.hidden = !message;
	if (message && !lastAnswer) byId('summary').textContent = 'No data yet';
}

function describeFailure(status) {
	if (status === 401) return 'Please log in to Matterbridge. Keep its page open in this browser, then come back here.';
	if (status === 503) return 'The plugin is not running. It may be restarting.';
	return 'The plugin could not answer. Look in the Matterbridge log.';
}

/** Returns true when the page got its data, false on a failure or when the page is turned off. */
async function load() {
	let response;
	try {
		response = await fetch('./api/status', { cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
	} catch {
		showProblem('Cannot reach Matterbridge.');
		return false;
	}
	if (!response.ok) {
		showProblem(describeFailure(response.status));
		return false;
	}

	try {
		const answer = await response.text();
		const data = JSON.parse(answer);
		if (answer !== lastAnswer) {
			if (data.disabled) {
				showTurnedOff(data.notice);
			} else {
				leaveTurnedOff();
				byId('summary').textContent = data.summary;
				byId('version').textContent = `Plugin ${data.version}`;
				drawVacuums(data);
				drawRooms(data);
			}
			lastAnswer = answer;
		}
		if (data.disabled) {
			showProblem('');
			return false; // false: ask again only every 30 seconds
		}
		drawReport(data.report);
		showProblem('');
		return true;
	} catch {
		showProblem(describeFailure(response.status));
		return false;
	}
}

async function refresh() {
	if (isBusy) return;
	isBusy = true;
	clearTimeout(timer);
	applyTheme();
	const worked = await load();
	isBusy = false;
	if (!document.hidden) timer = setTimeout(refresh, worked ? REFRESH_MS : RETRY_MS);
}

const tabs = [...document.querySelectorAll('[role=tab]')];

function openTab(tab) {
	for (const other of tabs) {
		const isOpen = other === tab;
		other.setAttribute('aria-selected', String(isOpen));
		other.tabIndex = isOpen ? 0 : -1;
		byId(other.getAttribute('aria-controls')).hidden = !isOpen;
	}
}

for (const [index, tab] of tabs.entries()) {
	tab.addEventListener('click', () => openTab(tab));
	tab.addEventListener('keydown', (event) => {
		const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
		if (!step) return;
		const next = tabs[(index + step + tabs.length) % tabs.length];
		openTab(next);
		next.focus();
	});
}

/** Copies text, with a fallback for plain http:// addresses. The node is what stays selected on the page. */
async function copyText(node, text, done) {
	// navigator.clipboard is missing on a plain http:// address, which is the usual case
	if (navigator.clipboard) {
		try {
			await navigator.clipboard.writeText(text);
			done.textContent = 'Copied';
			return;
		} catch {
			// fall back to copying the selection
		}
	}
	// The selection alone would also copy button labels and lose the "> " signs drawn by the style sheet
	const setText = (event) => {
		event.clipboardData.setData('text/plain', text);
		event.preventDefault();
	};
	window.getSelection().selectAllChildren(node);
	document.addEventListener('copy', setText, { once: true });
	const isCopied = document.execCommand('copy');
	document.removeEventListener('copy', setText);
	done.textContent = isCopied ? 'Copied' : 'Press Ctrl+C or Cmd+C to copy.';
}

byId('copy').addEventListener('click', () => copyText(byId('text'), byId('text').textContent, byId('copied')));

// ---- Terminal tab ----
const log = byId('log');
const input = byId('command');
const typed = [];
let historyAt = 0;
let draft = '';
let clearedCount = 0;

function showEmptyLog() {
	log.replaceChildren(textEl('p', 'hint', 'No answers yet. Type help, or press a button above.'));
	byId('copy-all').disabled = true;
	byId('clear').disabled = true;
}

function clearLog() {
	clearedCount += 1;
	showEmptyLog();
	byId('term-copied').textContent = '';
	input.focus();
}

/** Sends one command to the running plugin. Never rejects. */
async function askPlugin(command) {
	const failed = (output) => ({ output, failed: true });
	let response;
	try {
		response = await fetch('./api/command', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ command }),
			cache: 'no-store',
			signal: AbortSignal.timeout(COMMAND_TIMEOUT_MS),
		});
	} catch (error) {
		return failed(error.name === 'TimeoutError' ? 'The plugin did not answer in time.' : 'Cannot reach Matterbridge.');
	}
	if (!response.ok) return failed(describeFailure(response.status));

	try {
		const { output, failed: isFailed } = await response.json();
		if (typeof output !== 'string') return failed(describeFailure(response.status));
		return { output, failed: isFailed === true };
	} catch {
		return failed(describeFailure(response.status));
	}
}

async function run(line) {
	const command = line.trim();
	if (!command) return;
	if (typed.at(-1) !== command) typed.push(command);
	historyAt = typed.length;
	draft = '';
	input.value = '';
	byId('term-copied').textContent = '';
	if (command.toLowerCase() === 'clear') {
		clearLog();
		return;
	}

	const asked = el('div', 'asked', textEl('span', '', command));
	const output = textEl('pre', '', 'Waiting for the plugin...');
	const entry = el('div', 'entry', asked, output);
	log.querySelector('.hint')?.remove();
	log.append(entry);
	log.scrollTop = entry.offsetTop;
	byId('clear').disabled = false;

	const clearedBefore = clearedCount;
	const answer = await askPlugin(command);
	if (clearedCount !== clearedBefore) return; // the user cleared the screen while waiting

	output.textContent = answer.failed ? `Failed: ${answer.output}` : answer.output;
	if (answer.failed) output.className = 'failed';
	const copy = textEl('button', 'quiet', 'Copy');
	copy.type = 'button';
	copy.setAttribute('aria-label', `Copy the answer of ${command}`);
	copy.addEventListener('click', () => copyText(output, output.textContent, byId('term-copied')));
	asked.append(copy);
	byId('copy-all').disabled = false;
	if (entry === log.lastElementChild) log.scrollTop = entry.offsetTop;
}

function showTyped(step) {
	const next = historyAt + step;
	if (next < 0 || next > typed.length) return;
	if (historyAt === typed.length) draft = input.value;
	historyAt = next;
	input.value = next === typed.length ? draft : typed[next];
	input.setSelectionRange(input.value.length, input.value.length);
}

byId('ask').addEventListener('submit', (event) => {
	event.preventDefault();
	run(input.value);
});
input.addEventListener('keydown', (event) => {
	const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
	if (!step) return;
	event.preventDefault();
	showTyped(step);
});
for (const button of document.querySelectorAll('[data-command]')) {
	button.addEventListener('click', () => run(button.dataset.command));
}
byId('clear').addEventListener('click', clearLog);
byId('copy-all').addEventListener('click', () => {
	const text = [...log.querySelectorAll('.entry')]
		.map((entry) => `> ${entry.querySelector('.asked span').textContent}\n${entry.querySelector('pre').textContent}`)
		.join('\n\n');
	copyText(log, text, byId('term-copied'));
});

document.addEventListener('visibilitychange', () => {
	if (document.hidden) {
		clearTimeout(timer);
	} else {
		refresh();
	}
});
showEmptyLog();
refresh();
